package widgets

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// SPEC-status-widgets AC-017, AC-018 — every widget request goes through one
// guarded client. These tests use httptest fakes only: no live calls.

func mustURL(t *testing.T, raw string) *url.URL {
	t.Helper()
	u, err := url.Parse(raw)
	require.NoError(t, err)
	return u
}

// fakeResolver answers fixed IPs per host, so a test can make a hostname
// "rebind" to a metadata address without any DNS.
type fakeResolver map[string][]string

func (f fakeResolver) LookupIPAddr(_ context.Context, host string) ([]net.IPAddr, error) {
	ips, ok := f[host]
	if !ok {
		return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
	}
	out := make([]net.IPAddr, 0, len(ips))
	for _, s := range ips {
		out = append(out, net.IPAddr{IP: net.ParseIP(s)})
	}
	return out, nil
}

// recordingDialer counts every TCP dial the client attempts, so a test can
// prove a refused address never got a connection.
type recordingDialer struct {
	n     atomic.Int32
	addrs []string
}

func (d *recordingDialer) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	d.n.Add(1)
	d.addrs = append(d.addrs, addr)
	var nd net.Dialer
	return nd.DialContext(ctx, network, addr)
}

func TestClient_GetJSON_DecodesAndSendsHeaders(t *testing.T) {
	var gotKey string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.Header.Get("X-Api-Key")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"totalCount": 4}`))
	}))
	defer srv.Close()

	var out struct {
		TotalCount *float64 `json:"totalCount"`
	}
	err := NewClient().GetJSON(context.Background(), mustURL(t, srv.URL+"/api/v3/queue/status"),
		http.Header{"X-Api-Key": {"k-123"}}, false, &out)
	require.NoError(t, err)
	require.NotNil(t, out.TotalCount)
	assert.Equal(t, 4.0, *out.TotalCount)
	assert.Equal(t, "k-123", gotKey)
}

func TestClient_NoRedirectsFollowed(t *testing.T) {
	var targetHits atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		targetHits.Add(1)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer target.Close()
	for _, code := range []int{301, 302, 303, 307, 308} {
		src := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/login", code)
		}))
		var out map[string]any
		err := NewClient().GetJSON(context.Background(), mustURL(t, src.URL), http.Header{"X-Api-Key": {"k"}}, false, &out)
		src.Close()
		assert.ErrorIs(t, err, ErrRedirect, "status %d", code)
	}
	assert.Zero(t, targetHits.Load(), "the redirect target must never be requested")
}

func TestClient_StatusMapping(t *testing.T) {
	cases := map[int]error{
		401: ErrAuth,
		403: ErrAuth,
		404: ErrBadResponse,
		500: ErrBadResponse,
		503: ErrBadResponse,
	}
	for status, want := range cases {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"message":"upstream text that must not leak"}`))
		}))
		var out map[string]any
		err := NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out)
		srv.Close()
		assert.ErrorIs(t, err, want, "status %d", status)
		if err != nil {
			assert.NotContains(t, err.Error(), "upstream text")
		}
	}
}

func TestClient_BadJSONIsBadResponse(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`<html>login</html>`))
	}))
	defer srv.Close()
	var out map[string]any
	err := NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out)
	assert.ErrorIs(t, err, ErrBadResponse)
}

func TestClient_BodyCappedAt1MiB(t *testing.T) {
	assert.Equal(t, int64(1<<20), int64(MaxBodyBytes))
	big := strings.Repeat("x", MaxBodyBytes+10)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"a":"` + big + `"}`))
	}))
	defer srv.Close()

	var out map[string]any
	err := NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out)
	assert.ErrorIs(t, err, ErrBadResponse)
	assert.ErrorIs(t, err, ErrTooLarge)

	// A caller that only scans a prefix (the favicon page) may opt in to a
	// truncated read instead.
	resp, err := NewClient().Do(context.Background(), Request{URL: mustURL(t, srv.URL), MaxBody: 1000, AllowTruncate: true})
	require.NoError(t, err)
	assert.Len(t, resp.Body, 1000)
}

func TestClient_Timeout(t *testing.T) {
	assert.Equal(t, 5*time.Second, RequestTimeout)
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer srv.Close()
	defer close(release)

	var out map[string]any
	err := NewClient(WithTimeout(100*time.Millisecond)).GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out)
	assert.ErrorIs(t, err, ErrTimeout)
}

func TestClient_Unreachable(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	addr := srv.URL
	srv.Close() // nothing listens there now

	var out map[string]any
	err := NewClient().GetJSON(context.Background(), mustURL(t, addr), nil, false, &out)
	assert.ErrorIs(t, err, ErrUnreachable)

	err = NewClient(WithResolver(fakeResolver{})).GetJSON(context.Background(), mustURL(t, "http://nowhere.home.arpa:8096/"), nil, false, &out)
	assert.ErrorIs(t, err, ErrUnreachable, "an unknown host is unreachable")
}

func TestClient_TLSVerifiedUnlessInsecure(t *testing.T) {
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	var out map[string]any
	err := NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out)
	assert.ErrorIs(t, err, ErrTLS, "a self-signed certificate is refused by default")

	err = NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, true, &out)
	assert.NoError(t, err, "Allow self-signed certificate accepts it")
}

func TestIsBlockedIP(t *testing.T) {
	blocked := []string{
		"169.254.169.254", "169.254.0.1", "169.254.255.255",
		"fe80::1", "fe80::a9fe:a9fe", "febf::1",
		"fd00:ec2::254",
		"::ffff:169.254.169.254", // IPv4-mapped
		"64:ff9b::a9fe:a9fe",     // NAT64 of 169.254.169.254
		"0.0.0.0", "::",          // unspecified
		"224.0.0.1", "ff02::1", // multicast
	}
	allowed := []string{
		"127.0.0.1", "::1", "10.0.0.5", "172.16.0.1", "192.168.1.20",
		"100.64.0.1", "fd12:3456::1", "fd00:ec2::253", "93.184.216.34", "2001:db8::1",
	}
	for _, s := range blocked {
		assert.True(t, IsBlockedIP(net.ParseIP(s)), "%s must be blocked", s)
	}
	for _, s := range allowed {
		assert.False(t, IsBlockedIP(net.ParseIP(s)), "%s must be allowed (private and loopback are the feature)", s)
	}
}

// #790 — the guard for every install looks inside each IPv6 form that carries
// an IPv4 address, so a link-local IPv4 address (the metadata range) is
// refused however it is written. Private and loopback addresses stay allowed
// in those forms, and so do zero or multicast-looking fields, which reach
// nothing wrapped and would refuse real addresses.
func TestIsBlockedIP_EmbeddedIPv4Forms(t *testing.T) {
	publicOnly := NewClient(WithPublicOnly())
	for _, tc := range []struct {
		form, ip string
		blocked  bool
	}{
		{"IPv4-mapped, metadata", "::ffff:169.254.169.254", true},
		{"IPv4-mapped, private", "::ffff:192.168.1.1", false},
		{"IPv4-compatible, metadata", "::a9fe:a9fe", true},
		{"IPv4-compatible, link-local", "::169.254.0.1", true},
		{"IPv4-compatible, private", "::c0a8:101", false},
		{"IPv4-translated (SIIT), metadata", "::ffff:0:a9fe:a9fe", true},
		{"IPv4-translated (SIIT), private", "::ffff:0:c0a8:101", false},
		{"6to4, metadata", "2002:a9fe:a9fe::", true},
		{"6to4, metadata, with subnet and host", "2002:a9fe:a9fe:1:2:3:4:5", true},
		{"6to4, private", "2002:c0a8:101::1", false},
		{"6to4, public", "2002:5db8:d822::1", false},
		{"6to4 of 0.0.0.0", "2002::1", false},
		{"6to4 of a multicast address", "2002:e000:1::", false},
		{"NAT64 well-known, metadata", "64:ff9b::a9fe:a9fe", true},
		{"NAT64 well-known, private", "64:ff9b::c0a8:101", false},
		{"NAT64 local-use /96, metadata", "64:ff9b:1::a9fe:a9fe", true},
		{"NAT64 local-use /96 with an operator prefix, metadata", "64:ff9b:1:abcd:1:2:a9fe:a9fe", true},
		{"NAT64 local-use /64, metadata", "64:ff9b:1:0:a9:fea9:fe00:0", true},
		{"NAT64 local-use /56, metadata", "64:ff9b:1:a9:fe:a9fe::", true},
		{"NAT64 local-use /48, metadata", "64:ff9b:1:a9fe:a9:fe00::", true},
		{"NAT64 local-use /96 whose prefix reads as 169.254 in the /48 layout, private", "64:ff9b:1:a9fe::c0a8:101", false},
		{"NAT64 local-use /96 whose prefix reads as 169.254 in the /64 layout, private", "64:ff9b:1:0:a9:fe00:c0a8:101", false},
		{"NAT64 local-use /96, private", "64:ff9b:1::c0a8:101", false},
		{"NAT64 local-use /96 with an operator prefix, private", "64:ff9b:1:abcd::c0a8:101", false},
		{"Teredo, client is metadata", "2001:0:4136:e378:8000:63bf:5601:5601", true},
		{"Teredo, documentation client", "2001:0:4136:e378:8000:63bf:3fff:fdd2", false},
		{"Teredo, server field is metadata (not where traffic goes)", "2001:0:a9fe:a9fe:8000:63bf:3fff:fdd2", false},
		{"Teredo, server field is zero", "2001::1", false},
		{"ISATAP, metadata", "2001:db8::5efe:a9fe:a9fe", true},
		{"ISATAP, u bit set, metadata", "2001:db8:1:2:200:5efe:a9fe:a9fe", true},
		{"ISATAP, private", "2001:db8::5efe:c0a8:101", false},
		{"ISATAP-looking interface ID of zeros", "2606:4700::5efe:0:0", false},
		{"ISATAP-looking interface ID, multicast", "2606:4700::5efe:e000:1", false},
		{"ISATAP under 6to4, metadata", "2002:c0a8:101::5efe:a9fe:a9fe", true},
		{"ISATAP under 6to4, u bit set, metadata", "2002:c0a8:101:0:200:5efe:a9fe:a9fe", true},
		{"Teredo whose flags and port look like ISATAP (client 86.1.86.1)", "2001:0:4136:e378:0:5efe:a9fe:a9fe", false},
		{"local-use NAT64 /96 whose prefix looks like ISATAP, metadata", "64:ff9b:1:abcd:0:5efe:a9fe:a9fe", true},
		{"local-use NAT64 /96 whose prefix looks like ISATAP, private", "64:ff9b:1:abcd:0:5efe:c0a8:101", false},
		{"not ISATAP: a9fe in an ordinary interface ID", "2001:db8::1:a9fe:a9fe", false},
		{"loopback", "::1", false},
	} {
		ip := net.ParseIP(tc.ip)
		require.NotNil(t, ip, tc.ip)
		assert.Equal(t, tc.blocked, IsBlockedIP(ip), "%s (%s)", tc.form, tc.ip)
		hookErr := controlCheck("tcp6", net.JoinHostPort(tc.ip, "80"), nil)
		publicHookErr := publicOnly.control("tcp6", net.JoinHostPort(tc.ip, "80"), nil)
		if publicOnly.blocked(ip) {
			assert.ErrorIs(t, publicHookErr, errBlockedDial, "%s: the public-only hook matches its guard", tc.form)
		} else {
			assert.NoError(t, publicHookErr, "%s: the public-only hook matches its guard", tc.form)
		}
		if tc.blocked {
			assert.ErrorIs(t, hookErr, errBlockedDial, "%s: the default hook refuses it", tc.form)
			assert.True(t, publicOnly.blocked(ip), "%s: what every install refuses, demo mode refuses too", tc.form)
		} else {
			assert.NoError(t, hookErr, "%s: the default hook allows it", tc.form)
		}
	}
}

func TestClient_MetadataAddressRefusedBeforeAnyConnection(t *testing.T) {
	for _, raw := range []string{
		"http://169.254.169.254/latest/meta-data/",
		"http://[fe80::1]:8080/",
		"http://[fd00:ec2::254]/",
		"http://[::ffff:169.254.169.254]/",
		"http://[2002:a9fe:a9fe::]/",
		"http://[::a9fe:a9fe]/",
		"http://[64:ff9b:1::a9fe:a9fe]/",
	} {
		d := &recordingDialer{}
		var out map[string]any
		err := NewClient(WithDialer(d.dial)).GetJSON(context.Background(), mustURL(t, raw), nil, false, &out)
		assert.ErrorIs(t, err, ErrBlockedAddress, raw)
		assert.Zero(t, d.n.Load(), "%s: no connection may be attempted", raw)
	}
}

// AC-018 — the check is on the RESOLVED address, so a hostname that resolves
// (or rebinds) to a metadata address is refused too.
func TestClient_RebindingHostnameRefused(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(srv.URL, "http://"))

	res := fakeResolver{
		"rebind.example.com": {"169.254.169.254"},
		"mixed.example.com":  {"127.0.0.1", "169.254.169.254"},
		"sixtofour.example":  {"2002:a9fe:a9fe::1"},
		"app.home.arpa":      {"127.0.0.1"},
	}
	for _, host := range []string{"rebind.example.com", "mixed.example.com", "sixtofour.example"} {
		d := &recordingDialer{}
		var out map[string]any
		err := NewClient(WithResolver(res), WithDialer(d.dial)).GetJSON(context.Background(),
			mustURL(t, "http://"+host+":"+port+"/"), nil, false, &out)
		assert.ErrorIs(t, err, ErrBlockedAddress, host)
		assert.Zero(t, d.n.Load(), "%s: no connection may be attempted", host)
	}

	// A private/loopback answer is allowed, and the dial goes to the checked IP.
	d := &recordingDialer{}
	var out map[string]any
	err := NewClient(WithResolver(res), WithDialer(d.dial)).GetJSON(context.Background(),
		mustURL(t, "http://app.home.arpa:"+port+"/"), nil, false, &out)
	require.NoError(t, err)
	assert.Equal(t, []string{"127.0.0.1:" + port}, d.addrs)
}

// The dialer's Control hook re-checks the address the socket connects to,
// as a second line behind the resolver check.
func TestControlHookRefusesBlockedAddress(t *testing.T) {
	assert.ErrorIs(t, controlCheck("tcp4", "169.254.169.254:80", nil), errBlockedDial)
	assert.ErrorIs(t, controlCheck("tcp6", "[fe80::1]:80", nil), errBlockedDial)
	assert.NoError(t, controlCheck("tcp4", "127.0.0.1:80", nil))
	assert.NoError(t, controlCheck("tcp4", "10.1.2.3:8096", nil))
}

func TestClient_OnlyHTTPAndHTTPS(t *testing.T) {
	for _, raw := range []string{"ftp://example.com/x", "file:///etc/passwd", "gopher://example.com/"} {
		d := &recordingDialer{}
		var out map[string]any
		err := NewClient(WithDialer(d.dial)).GetJSON(context.Background(), mustURL(t, raw), nil, false, &out)
		assert.ErrorIs(t, err, ErrBlockedAddress, raw)
		assert.Zero(t, d.n.Load())
	}
}

// An HTTP(S)_PROXY in the environment must not route widget requests around
// the address guard.
func TestClient_IgnoresProxyEnvironment(t *testing.T) {
	var proxyHits atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		proxyHits.Add(1)
		_, _ = w.Write([]byte(`{}`))
	}))
	defer proxy.Close()
	t.Setenv("HTTP_PROXY", proxy.URL)
	t.Setenv("http_proxy", proxy.URL)
	t.Setenv("NO_PROXY", "")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"direct":true}`))
	}))
	defer srv.Close()
	// A non-loopback name, so Go's own "never proxy localhost" rule isn't
	// what makes the test pass.
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(srv.URL, "http://"))
	var out map[string]any
	err := NewClient(WithResolver(fakeResolver{"app.home.arpa": {"127.0.0.1"}})).GetJSON(context.Background(),
		mustURL(t, "http://app.home.arpa:"+port+"/"), nil, false, &out)
	require.NoError(t, err)
	assert.Equal(t, true, out["direct"])
	assert.Zero(t, proxyHits.Load())
}

// AC-019 — an error never carries the URL, a header or upstream text, so a
// log line or an admin response built from it can't leak them.
func TestClient_ErrorsCarryNoURLOrHeader(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/sso/login?next=secret-path", http.StatusFound)
	}))
	defer srv.Close()
	host := strings.TrimPrefix(srv.URL, "http://")

	var out map[string]any
	errs := []error{
		NewClient().GetJSON(context.Background(), mustURL(t, srv.URL+"/secret-path"), http.Header{"X-Api-Key": {"sk-live-abc"}}, false, &out),
		NewClient().GetJSON(context.Background(), mustURL(t, "http://169.254.169.254/secret-path"), http.Header{"X-Api-Key": {"sk-live-abc"}}, false, &out),
		NewClient(WithResolver(fakeResolver{})).GetJSON(context.Background(), mustURL(t, "http://missing.home.arpa/secret-path"), nil, false, &out),
	}
	for _, err := range errs {
		require.Error(t, err)
		msg := err.Error()
		for _, leak := range []string{host, "secret-path", "sk-live-abc", "169.254", "missing.home.arpa"} {
			assert.NotContains(t, msg, leak)
		}
		var we *Error
		assert.True(t, errors.As(err, &we), "every client error is a typed widget error")
	}
}

// SPEC-demo-mode AC-015, §6.5 — the public-only option. On a public demo
// every visitor is an admin, so the server must not fetch private, loopback,
// carrier-grade NAT or unique-local addresses for them. Today's client is
// unchanged: those stay allowed without the option (AC-003).

var nonPublic = []string{
	"10.0.0.5", "10.255.255.255",
	"172.16.0.1", "172.31.255.254",
	"192.168.0.1", "192.168.255.255",
	"127.0.0.1", "127.8.9.10", "::1",
	"100.64.0.1", "100.127.255.254",
	"fc00::1", "fd12:3456::1",
	"::ffff:10.0.0.5", "::ffff:127.0.0.1", // IPv4-mapped
	"64:ff9b::a00:5", "64:ff9b::7f00:1", // NAT64 of 10.0.0.5 and 127.0.0.1
	// Code review on #787 — the other ranges that aren't the internet.
	"0.1.2.3", "0.255.255.255", // 0.0.0.0/8, "this network"
	"192.0.0.8", "192.0.0.255", // 192.0.0.0/24, IETF protocol assignments
	"198.18.0.1", "198.19.255.254", // 198.18.0.0/15, benchmarking
	"240.0.0.1", "250.1.2.3", "255.255.255.255", // 240.0.0.0/4, reserved and broadcast
	"::a00:5", "::7f00:1", "::c0a8:1", // IPv4-compatible ::10.0.0.5, ::127.0.0.1, ::192.168.0.1
	"2002:a00:5::1", "2002:7f00:1::", "2002:c0a8:1::", "2002:6440:1::", // 6to4 of non-public addresses
	"fec0::1", "feff::1", // fec0::/10, site-local
	// Code review on #788 — what today's guard blocks, wrapped: link-local
	// (the metadata address), multicast and unspecified inside 6to4 and
	// IPv4-compatible forms.
	"2002:a9fe:a9fe::", "::a9fe:a9fe", "2002:e000:1::", "::e000:1", "2002::",
	// Documentation, the old 6to4 relay, and Teredo.
	"192.0.2.1", "198.51.100.7", "203.0.113.7", "192.88.99.1",
	"2001:db8::1", "2001:db8:ffff::1",
	"2001::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2",
	// #790 — more forms that wrap an IPv4 address (SIIT, ISATAP), and the
	// IANA special-purpose IPv6 ranges that aren't globally reachable:
	// local-use NAT64, discard-only, the dummy prefix, benchmarking, ORCHID,
	// documentation and SRv6 SIDs.
	"::ffff:0:a00:5", "::ffff:0:7f00:1", // SIIT of 10.0.0.5 and 127.0.0.1
	"2606:4700::5efe:a00:5", "2606:4700::200:5efe:c0a8:1", // ISATAP of 10.0.0.5 and 192.168.0.1
	"64:ff9b:1::5db8:d822", "64:ff9b:1:ffff:ffff:ffff:ffff:ffff", // 64:ff9b:1::/48, even wrapping a public address
	"100::1", "100::ffff:ffff:ffff:ffff", "100:0:0:1::1", // 100::/64, 100:0:0:1::/64
	"2001:2::1", "2001:2:0:ffff::1", // 2001:2::/48
	"2001:10::1", "2001:1::4", "2001:5::1", "2001:100::1", "2001:1ff:ffff::1", // the rest of 2001::/23
	"3fff::1", "3fff:fff:ffff::1", // 3fff::/20
	"5f00::1", "5f00:ffff::1", // 5f00::/16
}

var public = []string{
	"93.184.216.34", "100.63.255.255", "100.128.0.1", "172.32.0.1", "2606:4700::1111",
	"2001:4860:4860::8888", "2001:1::1", "2001:db9::1", "192.0.3.1", "203.0.114.1",
	"1.0.0.1", "192.0.1.1", "198.17.255.255", "198.20.0.1", "223.255.255.255",
	"2002:5db8:d822::1", // 6to4 of the public 93.184.216.34
	"fe00::1",           // below fec0::/10
	// #790 — next to the new ranges, and the IANA exceptions inside 2001::/23
	// that are globally reachable.
	"2606:4700::5efe:5db8:d822",                           // ISATAP of a public address
	"64:ff9b:2::1", "101::1", "100:0:0:2::1", "2001:3::1", // beside 64:ff9b:1::/48, 100::/64, 100:0:0:1::/64, and AMT
	"2001:4:112::1", "2001:30::1", "3fff:1000::1", "5f01::1", "2001:1::2", "2001:1::3",
	"2001:20::1", "2001:2f:ffff::1", "2001:200::1", "192.0.0.9", "192.0.0.10", // ORCHIDv2, just past 2001::/23, PCP and TURN anycast
	// Interface IDs that look like ISATAP but can't be (a zero, multicast or
	// broadcast IPv4 address), and wrapped forms of public addresses.
	"2606:4700::5efe:0:0", "2002:5db8:d822::5efe:0:0", "2606:4700::5efe:e000:1", "2606:4700::200:5efe:ffff:ffff",
	"2002:5db8:d822::5efe:5db8:d822", "64:ff9b::5db8:d822",
}

// Today's guard (no option) is unchanged by the public-only ranges: it still
// allows every one of them that it allowed before, so a household's widgets
// on those addresses keep working. (Wrapped forms of what it blocks itself are
// refused since #790; TestIsBlockedIP_EmbeddedIPv4Forms covers them.)
func TestIsBlockedIP_UnchangedByThePublicOnlyRanges(t *testing.T) {
	for _, s := range []string{
		"0.1.2.3", "192.0.0.8", "198.18.0.1", "240.0.0.1", "255.255.255.255",
		"::a00:5", "::c0a8:1", "2002:a00:5::1", "fec0::1",
		"::ffff:0:a00:5", "2606:4700::5efe:a00:5", "64:ff9b:1::c0a8:1", "100::1", "2001:2::1", "2001:100::1", "3fff::1", "5f00::1",
		"192.0.2.1", "198.51.100.7", "203.0.113.7", "192.88.99.1", "2001:db8::1", "2001:0:4136:e378:8000:63bf:3fff:fdd2",
		"10.0.0.5", "127.0.0.1", "::1", "100.64.0.1", "fd12:3456::1",
	} {
		assert.False(t, IsBlockedIP(net.ParseIP(s)), "%s: today's guard allows it", s)
		assert.NoError(t, controlCheck("tcp", net.JoinHostPort(s, "80"), nil), "%s: the default hook allows it", s)
	}
}

func TestIsNonPublicIP(t *testing.T) {
	for _, s := range nonPublic {
		assert.True(t, IsNonPublicIP(net.ParseIP(s)), "%s is not public", s)
	}
	c := NewClient(WithPublicOnly())
	for _, s := range public {
		assert.False(t, IsNonPublicIP(net.ParseIP(s)), "%s is public", s)
		assert.NoError(t, c.control("tcp", net.JoinHostPort(s, "443"), nil), "%s: the public-only hook allows it", s)
	}
	assert.True(t, IsNonPublicIP(nil))
}

func TestClient_PublicOnlyRefusesByLiteral(t *testing.T) {
	assert.True(t, NewClient(WithPublicOnly()).PublicOnly())
	assert.False(t, NewClient().PublicOnly(), "off unless asked for")
	for _, ip := range append(nonPublic, "169.254.169.254", "0.0.0.0") {
		host := ip
		if strings.Contains(ip, ":") {
			host = "[" + ip + "]"
		}
		d := &recordingDialer{}
		var out map[string]any
		err := NewClient(WithPublicOnly(), WithDialer(d.dial)).GetJSON(context.Background(),
			mustURL(t, "http://"+host+":8080/"), nil, false, &out)
		assert.ErrorIs(t, err, ErrBlockedAddress, ip)
		assert.Zero(t, d.n.Load(), "%s: no connection may be attempted", ip)
	}
}

func TestClient_PublicOnlyRefusesByResolvedName(t *testing.T) {
	res := fakeResolver{}
	for i, ip := range nonPublic {
		res["host"+strconv.Itoa(i)+".example.com"] = []string{ip}
	}
	res["mixed.example.com"] = []string{"93.184.216.34", "10.0.0.5"}
	for host := range res {
		d := &recordingDialer{}
		var out map[string]any
		err := NewClient(WithPublicOnly(), WithResolver(res), WithDialer(d.dial)).GetJSON(context.Background(),
			mustURL(t, "http://"+host+"/"), nil, false, &out)
		assert.ErrorIs(t, err, ErrBlockedAddress, host)
		assert.Zero(t, d.n.Load(), "%s: no connection may be attempted", host)
	}
}

// A public address still works: the guard passes it and the dial goes to it.
// The dialer sends the connection to a local test server, so nothing leaves
// the machine.
func TestClient_PublicOnlyAllowsAPublicAddress(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()
	local := strings.TrimPrefix(srv.URL, "http://")
	var dialed []string
	toLocal := func(ctx context.Context, network, addr string) (net.Conn, error) {
		dialed = append(dialed, addr)
		var nd net.Dialer
		return nd.DialContext(ctx, network, local)
	}
	res := fakeResolver{"app.example.com": {"93.184.216.34"}}
	var out map[string]any
	err := NewClient(WithPublicOnly(), WithResolver(res), WithDialer(toLocal)).GetJSON(context.Background(),
		mustURL(t, "http://app.example.com:8443/"), nil, false, &out)
	require.NoError(t, err)
	assert.Equal(t, true, out["ok"])
	assert.Equal(t, []string{"93.184.216.34:8443"}, dialed)
}

// Today's client is unchanged: loopback and private answers are allowed.
func TestClient_DefaultAllowsPrivateAndLoopback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()
	var out map[string]any
	require.NoError(t, NewClient().GetJSON(context.Background(), mustURL(t, srv.URL), nil, false, &out))
	resp, err := NewClient().HTTPClient().Get(srv.URL)
	require.NoError(t, err)
	resp.Body.Close()
}

// The plain *http.Client (Gatus, OIDC) has the same guard.
func TestClient_PublicOnlyHTTPClient(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer srv.Close()
	_, err := NewClient(WithPublicOnly()).HTTPClient().Get(srv.URL)
	require.Error(t, err)
	assert.ErrorIs(t, err, errBlockedDial)
}

// The Control hook is the last check, on the socket's own address.
func TestPublicControlHookRefusesNonPublic(t *testing.T) {
	c := NewClient(WithPublicOnly())
	assert.ErrorIs(t, c.control("tcp4", "127.0.0.1:80", nil), errBlockedDial)
	assert.ErrorIs(t, c.control("tcp4", "10.1.2.3:8096", nil), errBlockedDial)
	assert.ErrorIs(t, c.control("tcp6", "[fd00::1]:80", nil), errBlockedDial)
	assert.ErrorIs(t, c.control("tcp4", "169.254.169.254:80", nil), errBlockedDial)
	assert.NoError(t, c.control("tcp4", "93.184.216.34:443", nil))
	assert.NoError(t, NewClient().control("tcp4", "127.0.0.1:80", nil), "the default hook allows loopback")
}
