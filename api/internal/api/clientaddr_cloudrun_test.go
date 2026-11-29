package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// SPEC-demo-mode AC-012, §6.3 — Cloud Run's X-Forwarded-For chain. A request
// reaches the API as
//
//	visitor → Google's front end (adds the visitor's address, last)
//	        → nginx in the web container (adds its peer, Cloud Run's proxy, a
//	          link-local address)
//	        → the API, from 127.0.0.1
//
// so the API sees "[visitor's own entries,] <visitor>, <proxy>" from peer
// 127.0.0.1. With the recommended HOMEPAD_TRUSTED_PROXIES the walk skips the
// peer and the proxy and stops at the visitor. No code changed for this; the
// test pins it.

const cloudRunTrusted = "127.0.0.1,169.254.0.0/16"

// cloudRunHop is the address Cloud Run's proxy shows nginx (link-local; the
// exact one is undocumented, §6.3).
const cloudRunHop = "169.254.8.1"

const cloudRunPeer = "127.0.0.1:41234"

func TestCloudRunChain_KeysOnTheVisitor(t *testing.T) {
	tp, err := ParseTrustedProxies(cloudRunTrusted)
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name string
		xff  []string
		want string
	}{
		{"visitor, proxy", []string{"203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
		{"as two header lines", []string{"203.0.113.7", cloudRunHop}, "203.0.113.7"},
		{"IPv6 visitor", []string{"2001:db8:4:5::9, " + cloudRunHop}, "2001:db8:4:5::/64"},
		{"spoofed public entry", []string{"198.51.100.250, 203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
		{"spoofed link-local entry", []string{"169.254.9.9, 203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
		{"spoofed loopback entry", []string{"127.0.0.1, 203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
		{"spoofed junk entry", []string{"not-an-address, 203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
		{"several spoofed entries", []string{"10.0.0.1, 169.254.1.1", "198.51.100.1, 203.0.113.7, " + cloudRunHop}, "203.0.113.7"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := clientOf(t, tp, cloudRunPeer, c.xff...); got != c.want {
				t.Errorf("client = %q, want %q", got, c.want)
			}
		})
	}
}

// With the setting unset, nothing is trusted: every visitor is the peer,
// 127.0.0.1, and they share one bucket (fails closed).
func TestCloudRunChain_UnsetSharesTheLoopbackBucket(t *testing.T) {
	tp, err := ParseTrustedProxies("")
	if err != nil {
		t.Fatal(err)
	}
	for _, xff := range []string{"203.0.113.7, " + cloudRunHop, "198.51.100.8, " + cloudRunHop} {
		if got := clientOf(t, tp, cloudRunPeer, xff); got != "127.0.0.1" {
			t.Errorf("X-Forwarded-For %q: client = %q, want 127.0.0.1", xff, got)
		}
	}
}

// cloudRunLogin is one sign-in through the server's login wrapper, as it
// reaches the API on Cloud Run.
func cloudRunLogin(t *testing.T, h http.Handler, xff, email string) int {
	t.Helper()
	b, _ := json.Marshal(map[string]string{"email": email, "password": "wrong password"})
	r := httptest.NewRequest(http.MethodPost, "/api/login", bytes.NewReader(b))
	r.RemoteAddr = cloudRunPeer
	if xff != "" {
		r.Header.Set("X-Forwarded-For", xff)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w.Code
}

// limitedLoginServer is a server with only the sign-in limits wired, on a
// fake clock, the trusted proxies as given, and a login handler that always
// answers 401.
func limitedLoginServer(t *testing.T, trusted string, demo Demo) http.Handler {
	t.Helper()
	tp, err := ParseTrustedProxies(trusted)
	if err != nil {
		t.Fatal(err)
	}
	clock := newClock()
	s := &server{demo: demo}
	s.live.Store(&liveConfig{trusted: tp})
	s.loginLimit = newKeyedLimiter("login", DefaultLimits.Login, clock.now)
	s.ceiling = newTokenBucket(RateLimit{PerMinute: 6000, Burst: 1000}, clock.now)
	return s.loginHandler(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "invalid email or password", http.StatusUnauthorized)
	})
}

// Two visitors get two buckets: visitor A's 11th failed sign-in is a 429,
// and visitor B's next one isn't. With the setting unset they share one.
// The same holds with demo mode on, for any email but the demo login.
func TestCloudRunChain_TwoVisitorsTwoBuckets(t *testing.T) {
	a := "203.0.113.7, " + cloudRunHop
	b := "198.51.100.8, " + cloudRunHop
	for name, demo := range map[string]Demo{"demo off": {}, "demo on": {On: true, Email: DefaultDemoEmail}} {
		t.Run(name, func(t *testing.T) {
			h := limitedLoginServer(t, cloudRunTrusted, demo)
			for i := 1; i <= 10; i++ {
				if code := cloudRunLogin(t, h, a, "visitor@example.com"); code != http.StatusUnauthorized {
					t.Fatalf("visitor A try %d: %d, want 401", i, code)
				}
			}
			if code := cloudRunLogin(t, h, a, "visitor@example.com"); code != http.StatusTooManyRequests {
				t.Errorf("visitor A's 11th: %d, want 429", code)
			}
			// A spoofed entry doesn't buy A a fresh bucket.
			if code := cloudRunLogin(t, h, "192.0.2.1, "+a, "visitor@example.com"); code != http.StatusTooManyRequests {
				t.Errorf("visitor A with a spoofed entry: %d, want 429", code)
			}
			if code := cloudRunLogin(t, h, b, "visitor@example.com"); code != http.StatusUnauthorized {
				t.Errorf("visitor B: %d, want 401 (its own bucket)", code)
			}

			shared := limitedLoginServer(t, "", demo)
			for i := 1; i <= 10; i++ {
				cloudRunLogin(t, shared, a, "visitor@example.com")
			}
			if code := cloudRunLogin(t, shared, b, "visitor@example.com"); code != http.StatusTooManyRequests {
				t.Errorf("unset: visitor B: %d, want 429 (one shared 127.0.0.1 bucket)", code)
			}
		})
	}
}
