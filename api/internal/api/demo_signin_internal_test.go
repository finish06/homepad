package api

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// SPEC-demo-mode AC-010, AC-011, §6.3 — the login wrapper in demo mode, on a
// fake clock: the demo login skips the per-client bucket and still spends the
// process ceiling; every other email, and any body it can't read, spends the
// bucket as before; the handler always sees the request's own body.

type loginRig struct {
	h     http.Handler
	calls int
	seen  [][]byte
}

func newLoginRig(t *testing.T, demo Demo, login, ceiling RateLimit) *loginRig {
	t.Helper()
	clock := newClock()
	rig := &loginRig{}
	s := &server{demo: demo}
	s.live.Store(&liveConfig{})
	s.loginLimit = newKeyedLimiter("login", login, clock.now)
	s.ceiling = newTokenBucket(ceiling, clock.now)
	rig.h = s.loginHandler(func(w http.ResponseWriter, r *http.Request) {
		rig.calls++
		b, _ := io.ReadAll(r.Body)
		rig.seen = append(rig.seen, b)
		w.WriteHeader(http.StatusUnauthorized)
	})
	return rig
}

func (rig *loginRig) post(body string) int {
	r := httptest.NewRequest(http.MethodPost, "/api/login", strings.NewReader(body))
	r.RemoteAddr = "198.51.100.20:5000"
	w := httptest.NewRecorder()
	rig.h.ServeHTTP(w, r)
	return w.Code
}

var (
	demoOn      = Demo{On: true, Email: DefaultDemoEmail}
	roomy       = RateLimit{PerMinute: 6000, Burst: 1000}
	demoBody    = `{"email":"homepad@gethomepad.dev","password":"wrong"}`
	otherBody   = `{"email":"visitor@example.com","password":"wrong"}`
	defaultRate = DefaultLimits.Login
)

// AC-010 — 30 demo sign-ins in one minute from one address all reach the
// handler. The match ignores case and spaces.
func TestDemoLogin_SkipsThePerClientBucket(t *testing.T) {
	rig := newLoginRig(t, demoOn, defaultRate, roomy)
	for i := 1; i <= 30; i++ {
		body := demoBody
		if i%2 == 0 {
			body = `{"email":"  HomePad@GetHomepad.DEV ","password":"wrong"}`
		}
		if code := rig.post(body); code == http.StatusTooManyRequests {
			t.Fatalf("demo sign-in %d got a per-client 429", i)
		}
	}
	if rig.calls != 30 {
		t.Errorf("%d of 30 reached the handler", rig.calls)
	}
}

// AC-010, D-6 — the demo login still spends the process ceiling.
func TestDemoLogin_SpendsTheCeiling(t *testing.T) {
	rig := newLoginRig(t, demoOn, defaultRate, RateLimit{PerMinute: 1, Burst: 5})
	for i := 1; i <= 5; i++ {
		if code := rig.post(demoBody); code != http.StatusUnauthorized {
			t.Fatalf("try %d: %d", i, code)
		}
	}
	if code := rig.post(demoBody); code != http.StatusTooManyRequests {
		t.Errorf("past the ceiling: %d, want 429", code)
	}
	if rig.calls != 5 {
		t.Errorf("%d reached the handler, want 5", rig.calls)
	}
}

// AC-011 — every other email keeps the bucket, and demo sign-ins don't
// spend it.
func TestDemoLogin_OtherEmailsKeepTheBucket(t *testing.T) {
	rig := newLoginRig(t, demoOn, defaultRate, roomy)
	for i := 0; i < 15; i++ {
		rig.post(demoBody)
	}
	for i := 1; i <= 10; i++ {
		if code := rig.post(otherBody); code != http.StatusUnauthorized {
			t.Fatalf("other email try %d: %d, want 401 (demo sign-ins spent nothing)", i, code)
		}
	}
	if code := rig.post(otherBody); code != http.StatusTooManyRequests {
		t.Errorf("other email's 11th: %d, want 429", code)
	}
	// The address is out of tokens; the demo login still gets through.
	if code := rig.post(demoBody); code != http.StatusUnauthorized {
		t.Errorf("demo login from a spent address: %d, want 401", code)
	}
}

// A body it can't read spends the bucket as today: too big, not JSON, no
// email.
func TestDemoLogin_UnreadableBodySpendsTheBucket(t *testing.T) {
	big := `{"email":"homepad@gethomepad.dev","password":"` + strings.Repeat("x", 5000) + `"}`
	for name, body := range map[string]string{
		"over 4 KiB":  big,
		"not JSON":    `email=homepad@gethomepad.dev`,
		"no email":    `{"password":"x"}`,
		"email array": `{"email":["homepad@gethomepad.dev"]}`,
		"empty":       ``,
	} {
		t.Run(name, func(t *testing.T) {
			rig := newLoginRig(t, demoOn, RateLimit{PerMinute: 1, Burst: 1}, roomy)
			if code := rig.post(body); code == http.StatusTooManyRequests {
				t.Fatalf("first try: 429")
			}
			if code := rig.post(body); code != http.StatusTooManyRequests {
				t.Errorf("second try: %d, want 429 (it spent the bucket)", code)
			}
		})
	}
}

// AC-011 — the handler sees the same body with demo mode on and off.
func TestDemoLogin_HandlerSeesTheSameBody(t *testing.T) {
	bodies := []string{
		demoBody, otherBody, `not json`, ``,
		`{"email":"homepad@gethomepad.dev","password":"` + strings.Repeat("y", 4096) + `"}`,
		strings.Repeat("z", 4096), strings.Repeat("z", 4097),
		demoBody + ` trailing`,
	}
	for _, demo := range []Demo{{}, demoOn} {
		rig := newLoginRig(t, demo, roomy, roomy)
		for _, b := range bodies {
			rig.post(b)
		}
		if len(rig.seen) != len(bodies) {
			t.Fatalf("%v: %d bodies reached the handler, want %d", demo, len(rig.seen), len(bodies))
		}
		for i, b := range bodies {
			if !bytes.Equal(rig.seen[i], []byte(b)) {
				t.Errorf("%v: body %d (%d bytes) reached the handler as %d bytes", demo, i, len(b), len(rig.seen[i]))
			}
		}
	}
}

// With demo mode off the demo email is an ordinary email: it spends the
// bucket (AC-003).
func TestDemoLogin_OffIsToday(t *testing.T) {
	rig := newLoginRig(t, Demo{}, defaultRate, roomy)
	for i := 1; i <= 10; i++ {
		rig.post(demoBody)
	}
	if code := rig.post(demoBody); code != http.StatusTooManyRequests {
		t.Errorf("demo off: the 11th sign-in for the published email is %d, want 429", code)
	}
}
