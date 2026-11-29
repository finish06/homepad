package api_test

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/testsupport"
	"github.com/finish06/homepad/api/internal/widgets"
)

// SPEC-demo-mode AC-018 to AC-021 — the 6-hour reset, over HTTP, on an
// injected ticker. The storage side (one transaction, the lock, the
// rollback) is in internal/storage/demo_reset_test.go.

// fakeTicker is the reset loop's clock: the test sends each tick.
type fakeTicker struct {
	mu    sync.Mutex
	asked []time.Duration
	ch    chan time.Time
}

func newFakeTicker() *fakeTicker { return &fakeTicker{ch: make(chan time.Time)} }

func (f *fakeTicker) make(every time.Duration) (<-chan time.Time, func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, every)
	return f.ch, func() {}
}

func (f *fakeTicker) intervals() []time.Duration {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]time.Duration(nil), f.asked...)
}

// tick fires one interval and waits until the loop has taken it.
func (f *fakeTicker) tick(t *testing.T) {
	t.Helper()
	select {
	case f.ch <- time.Now():
	case <-time.After(10 * time.Second):
		t.Fatal("the reset loop isn't running")
	}
}

// waitForLog waits until line has been logged n times.
func waitForLog(t *testing.T, logs interface{ String() string }, line string, n int) {
	t.Helper()
	require.Eventually(t, func() bool { return strings.Count(logs.String(), line) >= n },
		10*time.Second, 10*time.Millisecond, "waiting for %d× %q", n, line)
}

// demoResetEnv is a demo-mode server with the reset loop on the fake ticker.
func demoResetEnv(t *testing.T, ft *fakeTicker, opts testsupport.Options) *testsupport.Env {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	mod := opts.Deps
	opts.Deps = func(d *api.Deps) {
		d.Context = ctx
		d.DemoResetTicker = ft.make
		if mod != nil {
			mod(d)
		}
	}
	if opts.Demo == nil && !opts.Empty {
		opts.Demo = &api.Demo{}
	}
	return testsupport.NewEnvWith(t, opts)
}

const resetLine = "demo: reset the database (12 sections, 52 apps)"

var (
	uuidPattern = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)
	timePattern = regexp.MustCompile(`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)`)
)

// responses is what a signed-in demo visitor reads, with ids and times
// blanked: a fresh boot and a reset get new ids and a new clock.
func responses(t *testing.T, env *testsupport.Env, tok string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, path := range []string{
		"/api/me", "/api/services", "/api/categories", "/api/library", "/api/me/collapsed-categories",
		"/api/auth/config", "/api/system/config", "/api/widgets/info", "/api/status",
		"/api/admin/accounts", "/api/admin/invites", "/api/admin/export",
	} {
		code, body := call(t, env, http.MethodGet, path, tok, nil)
		require.Equal(t, http.StatusOK, code, "%s: %s", path, body)
		body = uuidPattern.ReplaceAllString(body, "<id>")
		out[path] = timePattern.ReplaceAllString(body, "<time>")
	}
	return out
}

// AC-018 — after a visitor's changes, a reset leaves the API answering as a
// fresh boot does: one demo admin, the board, the library seed, no other
// account or session, and nothing the API kept from before.
func TestDemoReset_AnswersAsAFreshBoot(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	// A roomy per-client limit: this test is about the per-email lock.
	env := demoResetEnv(t, ft, testsupport.Options{Limits: api.Limits{Login: roomyClient, Ceiling: roomyClient}})
	tok := sessionFromLogin(t, env, demoEmail, testsupport.DemoPassword)
	fresh := responses(t, env, tok)

	// The visitor's changes.
	code, inv, b := createInvite(t, env, tok, map[string]any{"name": "Pat", "role": "admin"})
	require.Equal(t, http.StatusCreated, code, string(b))
	r, b := acceptInvite(t, env, acceptBody(inv.Token, "pat@example.com"))
	require.Equal(t, http.StatusCreated, r.StatusCode, string(b))
	_, _, _ = createInvite(t, env, tok, map[string]any{"name": "Sam", "role": "member"})
	svcs := getServicesFull(t, env.URL, tok)
	first := svcs[0].ID
	for _, c := range []struct {
		method, path string
		body         any
		want         int
	}{
		{http.MethodPatch, "/api/services/" + first, map[string]any{"name": "Defaced", "url": "https://example.com"}, http.StatusOK},
		{http.MethodPost, "/api/services", map[string]any{"slug": "visitor", "name": "Visitor", "url": "https://example.org"}, http.StatusCreated},
		{http.MethodDelete, "/api/services/" + svcs[1].ID, nil, http.StatusNoContent},
		{http.MethodPut, "/api/services/" + svcs[2].ID + "/widget", widgetBody("https://example.net", map[string]any{"secret": "k"}), http.StatusOK},
		{http.MethodPost, "/api/favorites/" + svcs[3].ID, nil, http.StatusNoContent},
		{http.MethodPost, "/api/admin/kids", map[string]any{"name": "Maya", "avatarColor": "blue"}, http.StatusCreated},
		{http.MethodPatch, "/api/admin/settings", map[string]any{
			"showUptimeDisplay": false, "statusDegradedMs": 250,
			"weatherEnabled": true, "weatherPlace": "Rotterdam, Netherlands", "weatherLat": 51.9225, "weatherLon": 4.47917, "weatherUnits": "c",
		}, http.StatusOK},
		{http.MethodPatch, "/api/me", map[string]any{"themePref": "dark", "hiddenWidgets": []string{"clock"}}, http.StatusOK},
		{http.MethodPost, "/api/library", map[string]any{"name": "Offer", "url": "https://example.org"}, http.StatusCreated},
	} {
		code, body := call(t, env, c.method, c.path, tok, c.body)
		require.Equal(t, c.want, code, "%s %s: %s", c.method, c.path, body)
	}
	_, ok := env.Widgets.View(svcs[2].ID)
	require.True(t, ok, "the widget manager holds the visitor's widget")
	require.True(t, env.Weather.Settings().Enabled, "the weather fetcher holds the visitor's place")
	// A visitor's account locked by wrong passwords.
	for i := 0; i < 10; i++ {
		login(t, env, "", "pat@example.com", "wrong password")
	}
	code, _, _ = login(t, env, "", "pat@example.com", "a long enough password")
	require.Equal(t, http.StatusTooManyRequests, code)
	require.NotEqual(t, fresh, responses(t, env, tok))

	ft.tick(t)
	waitForLog(t, logs, resetLine, 1)

	code, _ = call(t, env, http.MethodGet, "/api/me", tok, nil)
	assert.Equal(t, http.StatusUnauthorized, code, "everyone is signed out")
	assert.Equal(t, 1, countRows(t, env, `SELECT count(*) FROM users`))
	assert.Zero(t, countRows(t, env, `SELECT count(*) FROM sessions`))
	_, ok = env.Widgets.View(svcs[2].ID)
	assert.False(t, ok, "the widget cache was dropped")
	assert.False(t, env.Weather.Settings().Enabled, "the weather settings were dropped")
	code, _, _ = login(t, env, "", "pat@example.com", "a long enough password")
	assert.Equal(t, http.StatusUnauthorized, code, "the account is gone, and so is its lock")

	after := responses(t, env, sessionFromLogin(t, env, demoEmail, testsupport.DemoPassword))
	for path, want := range fresh {
		assert.Equal(t, want, after[path], "%s after the reset", path)
	}
}

// AC-019 — a failed reset changes nothing and the API keeps serving.
func TestDemoReset_FailureKeepsServing(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	env := demoResetEnv(t, ft, testsupport.Options{})
	tok := sessionFromLogin(t, env, demoEmail, testsupport.DemoPassword)
	code, body := call(t, env, http.MethodPost, "/api/services", tok, map[string]any{"slug": "visitor", "name": "Visitor", "url": "https://example.org"})
	require.Equal(t, http.StatusCreated, code, body)

	_, err := env.Store.Pool().Exec(context.Background(), `
		CREATE FUNCTION demo_reset_fail() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'forced failure'; END $$;
		CREATE TRIGGER demo_reset_fail BEFORE INSERT ON categories FOR EACH ROW EXECUTE FUNCTION demo_reset_fail();`)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = env.Store.Pool().Exec(context.Background(), `DROP TRIGGER IF EXISTS demo_reset_fail ON categories; DROP FUNCTION IF EXISTS demo_reset_fail()`)
	})

	ft.tick(t)
	waitForLog(t, logs, "demo: reset failed, nothing changed; trying again in 6h0m0s", 1)
	assert.NotContains(t, logs.String(), resetLine)

	code, _ = call(t, env, http.MethodGet, "/api/me", tok, nil)
	assert.Equal(t, http.StatusOK, code, "still signed in")
	assert.Len(t, getServicesFull(t, env.URL, tok), 53, "the visitor's app is still there")

	// The next interval tries again, and works.
	_, err = env.Store.Pool().Exec(context.Background(), `DROP TRIGGER demo_reset_fail ON categories`)
	require.NoError(t, err)
	ft.tick(t)
	waitForLog(t, logs, resetLine, 1)
}

// AC-020 — the reset refuses a database whose first account isn't the demo
// account: a household that set HOMEPAD_DEMO by mistake keeps its data.
func TestDemoReset_SkipsARealHousehold(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	env := demoResetEnv(t, ft, testsupport.Options{Empty: true,
		Widgets: testsupport.WidgetOptions{Outbound: widgets.NewClient(widgets.WithPublicOnly())},
		Deps: func(d *api.Deps) {
			d.Demo = api.Demo{On: true, Email: demoEmail, PasswordHash: "$2a$04$unused.hash.for.this.test.xxxxxxxxxxxxxxxxxxxxxxxxx"}
		}})
	_, ownerTok := seedAccount(t, env, "owner@example.com", "admin")
	time.Sleep(5 * time.Millisecond)
	seedAccount(t, env, demoEmail, "admin")
	env.SeedService(t, "mine", "Mine", "")

	ft.tick(t)
	waitForLog(t, logs, "demo: reset skipped: the first account isn't the demo account", 1)
	assert.Equal(t, 2, countRows(t, env, `SELECT count(*) FROM users`))
	assert.Equal(t, 1, countRows(t, env, `SELECT count(*) FROM services`))
	code, _ := call(t, env, http.MethodGet, "/api/me", ownerTok, nil)
	assert.Equal(t, http.StatusOK, code, "the owner is still signed in")
}

// AC-021 — the reset runs once per 6-hour interval, only in demo mode.
func TestDemoReset_OncePerInterval(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	env := demoResetEnv(t, ft, testsupport.Options{})
	for i := 1; i <= 3; i++ {
		ft.tick(t)
		waitForLog(t, logs, resetLine, i)
	}
	time.Sleep(50 * time.Millisecond)
	assert.Equal(t, 3, strings.Count(logs.String(), resetLine), "one reset per tick")
	assert.Equal(t, []time.Duration{6 * time.Hour}, ft.intervals(), "the loop asks for 6 hours")
	assert.Equal(t, 6*time.Hour, api.DemoResetEvery)
	code, _ := call(t, env, http.MethodGet, "/health", "", nil)
	assert.Equal(t, http.StatusOK, code)
}

// AC-003, AC-021 — with demo mode off, no reset loop starts, even with a
// lifetime context.
func TestDemoReset_OffStartsNoLoop(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	env := demoResetEnv(t, ft, testsupport.Options{Empty: true})
	seedAccount(t, env, demoEmail, "admin")
	select {
	case ft.ch <- time.Now():
		t.Fatal("a reset loop took a tick with demo mode off")
	case <-time.After(200 * time.Millisecond):
	}
	assert.Empty(t, ft.intervals(), "no ticker was made")
	assert.NotContains(t, logs.String(), "demo:")
	assert.Equal(t, 1, countRows(t, env, `SELECT count(*) FROM users`))
}

// Code review on #787 and #788 — the reset loop starts only when the demo
// checks pass, whether the server is built with New() or NewChecked. Each
// case below fails exactly one check: with no password hash, or with a
// client that isn't public-only, no loop starts.
func TestDemoReset_NoLoopUnlessTheChecksPass(t *testing.T) {
	const hash = "$2a$04$unused.hash.for.this.test.xxxxxxxxxxxxxxxxxxxxxxxxx"
	publicOnly := widgets.NewClient(widgets.WithPublicOnly())
	for name, c := range map[string]struct {
		opts    testsupport.Options
		demo    api.Demo
		client  *widgets.Client
		failure string
	}{
		"no password hash": {
			opts: testsupport.Options{Empty: true, Widgets: testsupport.WidgetOptions{Outbound: publicOnly},
				Deps: func(d *api.Deps) { d.Demo = api.Demo{On: true, Email: demoEmail} }},
			demo: api.Demo{On: true, Email: demoEmail}, client: publicOnly, failure: "password hash",
		},
		"client not public-only": {
			opts: testsupport.Options{Demo: &api.Demo{}, Widgets: testsupport.WidgetOptions{Outbound: widgets.NewClient()}},
			demo: api.Demo{On: true, Email: demoEmail, PasswordHash: hash}, client: widgets.NewClient(), failure: "public-only",
		},
	} {
		t.Run(name, func(t *testing.T) {
			ft := newFakeTicker()
			env := demoResetEnv(t, ft, c.opts) // built with New()

			// NewChecked over the same store says why, and starts no loop either.
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			_, err := api.NewChecked(api.Deps{Store: env.Store, Sessions: env.Sessions, Context: ctx,
				Demo: c.demo, Outbound: c.client, DemoResetTicker: ft.make})
			require.Error(t, err)
			assert.Contains(t, err.Error(), c.failure)

			select {
			case ft.ch <- time.Now():
				t.Fatal("a reset loop started")
			case <-time.After(200 * time.Millisecond):
			}
			assert.Empty(t, ft.intervals(), "no ticker was made")
		})
	}
}

// Code review on #788 — a saved-settings error at boot has nothing to do
// with the demo: New() logs it and keeps serving, and the reset still runs.
func TestDemoReset_RunsDespiteASavedSettingsError(t *testing.T) {
	logs := captureLog(t)
	ft := newFakeTicker()
	env := demoResetEnv(t, ft, testsupport.Options{Deps: func(d *api.Deps) {
		_, err := d.Store.Pool().Exec(context.Background(),
			`INSERT INTO server_settings (key, value) VALUES ('HOMEPAD_MAX_ACCOUNTS', 'junk')`)
		require.NoError(t, err)
	}})
	require.Contains(t, logs.String(), "the account limit saved in Admin Panel", "New() logged the saved-settings error")
	ft.tick(t)
	waitForLog(t, logs, resetLine, 1)
	assert.Zero(t, countRows(t, env, `SELECT count(*) FROM server_settings`))
}
