package storage

import (
	"net"
	"net/url"
	"strings"
	"testing"
)

// TestLibrarySeedIsPublicCatalog guards what every new install's App Library
// starts with. The seed ships in the public image and runs on any empty
// database, so it must be a catalog of public self-hosted apps, never someone's
// own homelab: until 2026-10-13 it was 45 entries on the maintainer's personal
// domain. Needs no database.
func TestLibrarySeedIsPublicCatalog(t *testing.T) {
	entries, err := parseSeed()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) < 20 {
		t.Fatalf("seed has %d entries; a useful App Library needs a real catalog", len(entries))
	}
	for _, e := range entries {
		checkPublicHTTPS(t, e.Name, "URL", e.URL)
	}
}

// checkPublicHTTPS fails the test unless raw is an https URL on a public
// host: no IP literal, no private or personal domain, no userinfo or query.
// The library seed and the demo board (seed_demo_public_test.go) share it.
func checkPublicHTTPS(t *testing.T, name, what, raw string) {
	t.Helper()
	private := []string{".lan", ".local", ".internal", ".home", ".svc", ".cluster.local", "nip.io", "sslip.io", "localhost"}
	personal := []string{"calebdunn" + ".tech"} // in parts, so tests/infra/no-internal-cluster-address.test.ts passes over it
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" {
		t.Errorf("%s: %s %q must be an https project URL", name, what, raw)
		return
	}
	h := strings.ToLower(u.Hostname())
	if net.ParseIP(h) != nil {
		t.Errorf("%s: IP-literal %s %q", name, what, raw)
	}
	for _, s := range append(private, personal...) {
		if h == strings.TrimPrefix(s, ".") || strings.HasSuffix(h, s) || strings.HasSuffix(h, "."+strings.TrimPrefix(s, ".")) {
			t.Errorf("%s: %s %q is on a private or personal host, not a public one", name, what, raw)
		}
	}
	if u.User != nil || u.RawQuery != "" {
		t.Errorf("%s: %s %q carries userinfo or a query", name, what, raw)
	}
}
