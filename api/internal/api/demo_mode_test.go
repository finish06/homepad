package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/gatus"
	"github.com/finish06/homepad/api/internal/session"
	"github.com/finish06/homepad/api/internal/testsupport"
	"github.com/finish06/homepad/api/internal/widgets"
)

// SPEC-demo-mode — demo mode over HTTP: the boot seed as a visitor sees it
// (AC-008), the guards (AC-013 to AC-015) and what stays open (AC-016).

const (
	demoEmail       = api.DefaultDemoEmail
	demoToken       = "demo-session"
	demoOffBody     = "This is turned off in the demo.\n"
	secondAdminPass = "second-admin-password"
)

// demoWorld is a demo-mode server after a fresh boot, with a session for the
// demo account, a second admin (as a visitor would invite) and a member.
type demoWorld struct {
	env                 *testsupport.Env
	demoID              string
	adminID, adminToken string
	memberID, memberTok string
}

func newDemoWorld(t *testing.T, opts testsupport.Options) demoWorld {
	t.Helper()
	if opts.Demo == nil {
		opts.Demo = &api.Demo{}
	}
	env := testsupport.NewEnvWith(t, opts)
	ctx := context.Background()
	demo, err := env.Store.UserByEmail(ctx, demoEmail)
	require.NoError(t, err)
	require.NoError(t, env.Sessions.Bind(ctx, demoToken, demo.ID, session.AdultLifetime))
	w := demoWorld{env: env, demoID: demo.ID}
	w.adminID, w.adminToken = seedAccount(t, env, "admin2@example.com", "admin")
	w.memberID, w.memberTok = seedAccount(t, env, "member@example.com", "user")
	return w
}

func seedAccount(t *testing.T, env *testsupport.Env, email, role string) (id, token string) {
	t.Helper()
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte(secondAdminPass), bcrypt.MinCost)
	require.NoError(t, err)
	u, err := env.Store.CreateUser(ctx, email, string(hash), role)
	require.NoError(t, err)
	token = "session-" + u.ID
	require.NoError(t, env.Sessions.Bind(ctx, token, u.ID, session.AdultLifetime))
	return u.ID, token
}

func call(t *testing.T, env *testsupport.Env, method, path, token string, body any) (int, string) {
	t.Helper()
	r := doJSON(t, method, env.URL+path, token, body)
	return r.StatusCode, string(readAll(t, r))
}

// AC-008 — a fresh boot: the published login signs in as an admin and sees
// the 52-app board in 12 sections, with no widget hidden.
func TestDemoMode_FreshBoot(t *testing.T) {
	env := testsupport.NewEnvWith(t, testsupport.Options{Demo: &api.Demo{}})
	cfg := authConfig(t, env)
	assert.False(t, cfg.SetupNeeded, "the demo login exists, so nobody is asked to make the admin")

	code, _, body := login(t, env, "", "  HomePad@GetHomepad.dev ", testsupport.DemoPassword)
	require.Equal(t, http.StatusOK, code, body)
	assert.Equal(t, "admin", roleOf(t, []byte(body)))
	var me struct {
		Email         string   `json:"email"`
		Name          string   `json:"name"`
		HiddenWidgets []string `json:"hiddenWidgets"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &me))
	assert.Equal(t, demoEmail, me.Email)
	assert.Equal(t, "homepad", me.Name)
	require.NotNil(t, me.HiddenWidgets)
	assert.Empty(t, me.HiddenWidgets, "the health widget shows")

	tok := sessionFromLogin(t, env, demoEmail, testsupport.DemoPassword)
	svcs := getServicesFull(t, env.URL, tok)
	assert.Len(t, svcs, 52)
	sections := map[string]bool{}
	for _, s := range svcs {
		require.NotNil(t, s.CategoryName, "every app is in a section")
		sections[*s.CategoryName] = true
	}
	assert.Len(t, sections, 12)
	cats := getCategories(t, env.URL, tok)
	require.Len(t, cats, 12)
	assert.Equal(t, "Monitoring", cats[0].Name)
	assert.Equal(t, "Backup", cats[11].Name)
	assert.NotEmpty(t, getLibrary(t, env.URL, tok), "the library seed ran too")
}

// sessionFromLogin signs in and returns the session token.
func sessionFromLogin(t *testing.T, env *testsupport.Env, email, password string) string {
	t.Helper()
	r := postJSON(t, env.URL+"/api/login", map[string]string{"email": email, "password": password})
	readAll(t, r)
	require.Equal(t, http.StatusOK, r.StatusCode)
	for _, c := range r.Cookies() {
		if c.Name == "homepad_session" {
			return c.Value
		}
	}
	t.Fatal("no session cookie")
	return ""
}

func passwordHashOf(t *testing.T, env *testsupport.Env, id string) string {
	t.Helper()
	u, err := env.Store.UserByID(context.Background(), id)
	require.NoError(t, err)
	return u.PasswordHash
}

func roleOfUser(t *testing.T, env *testsupport.Env, id string) string {
	t.Helper()
	u, err := env.Store.UserByID(context.Background(), id)
	require.NoError(t, err)
	return u.Role
}

// AC-013 — the account routes that would let one visitor lock the others
// out answer 403 for the demo account and change nothing. They work for any
// other adult.
func TestDemoMode_AccountGuards(t *testing.T) {
	w := newDemoWorld(t, testsupport.Options{})
	env := w.env
	logs := captureLog(t)
	ctx := context.Background()
	hash := passwordHashOf(t, env, w.demoID)
	sessionsOf := func(id string) int {
		return countRows(t, env, `SELECT count(*) FROM sessions WHERE user_id = $1`, id)
	}
	require.NoError(t, env.Sessions.Bind(ctx, "demo-other-device", w.demoID, session.AdultLifetime))
	demoSessions := sessionsOf(w.demoID)

	// Change your own password, as the demo account.
	code, body := call(t, env, http.MethodPost, "/api/me/password", demoToken,
		map[string]string{"currentPassword": testsupport.DemoPassword, "newPassword": "a new password"})
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, demoOffBody, body)
	assert.Contains(t, logs.String(), "demo: refused POST /api/me/password by "+w.demoID)

	// A reset link for the demo account, made by the second admin.
	code, body = call(t, env, http.MethodPost, "/api/admin/accounts/"+w.demoID+"/reset-link", w.adminToken, nil)
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, demoOffBody, body)
	assert.Contains(t, logs.String(), "demo: refused POST /api/admin/accounts/{id}/reset-link by "+w.adminID)
	assert.Zero(t, countRows(t, env, `SELECT count(*) FROM password_resets WHERE user_id = $1`, w.demoID))

	// A reset link for the demo account made another way (the CLI): accept
	// is refused and the link is left as it was.
	token, link := cliResetLink(t, env, w.demoID)
	code, body = call(t, env, http.MethodPost, "/api/password-resets/accept", "",
		map[string]string{"token": token, "password": "a new password"})
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, demoOffBody, body)
	assert.Contains(t, logs.String(), "demo: refused POST /api/password-resets/accept by reset link "+link)
	assert.Equal(t, 1, countRows(t, env, `SELECT count(*) FROM password_resets WHERE id = $1 AND used_at IS NULL`, link))

	// Demote and remove the demo account, as the second admin.
	code, body = call(t, env, http.MethodPatch, "/api/admin/accounts/"+w.demoID, w.adminToken, map[string]string{"role": "member"})
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, demoOffBody, body)
	code, body = call(t, env, http.MethodDelete, "/api/admin/accounts/"+w.demoID, w.adminToken, nil)
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, demoOffBody, body)
	assert.Contains(t, logs.String(), "demo: refused PATCH /api/admin/accounts/{id} by "+w.adminID)
	assert.Contains(t, logs.String(), "demo: refused DELETE /api/admin/accounts/{id} by "+w.adminID)
	// The demo account on itself is refused the same way.
	code, _ = call(t, env, http.MethodPatch, "/api/admin/accounts/"+w.demoID, demoToken, map[string]string{"role": "member"})
	assert.Equal(t, http.StatusForbidden, code)

	// Nothing changed.
	assert.Equal(t, hash, passwordHashOf(t, env, w.demoID), "the password hash")
	assert.Equal(t, "admin", roleOfUser(t, env, w.demoID), "the role")
	assert.Equal(t, demoSessions, sessionsOf(w.demoID), "the sessions")
	code, _ = call(t, env, http.MethodGet, "/api/me", "demo-other-device", nil)
	assert.Equal(t, http.StatusOK, code, "the other device is still signed in")
	assert.NotContains(t, logs.String(), testsupport.DemoPassword)

	// The same routes work for any other adult.
	code, body = call(t, env, http.MethodPost, "/api/me/password", w.adminToken,
		map[string]string{"currentPassword": secondAdminPass, "newPassword": "a new password"})
	assert.Equal(t, http.StatusNoContent, code, body)
	code, body = call(t, env, http.MethodPost, "/api/admin/accounts/"+w.memberID+"/reset-link", demoToken, nil)
	require.Equal(t, http.StatusCreated, code, body)
	var made struct {
		Token string `json:"token"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &made))
	code, body = call(t, env, http.MethodPost, "/api/password-resets/accept", "",
		map[string]string{"token": made.Token, "password": "another new password"})
	assert.Equal(t, http.StatusOK, code, body)
	code, body = call(t, env, http.MethodPatch, "/api/admin/accounts/"+w.adminID, demoToken, map[string]string{"role": "member"})
	assert.Equal(t, http.StatusOK, code, body)
	code, body = call(t, env, http.MethodDelete, "/api/admin/accounts/"+w.memberID, demoToken, nil)
	assert.Equal(t, http.StatusNoContent, code, body)
}

// cliResetLink makes a reset link as `homepad-api reset-link` does.
func cliResetLink(t *testing.T, env *testsupport.Env, userID string) (token, id string) {
	t.Helper()
	u, err := env.Store.UserByID(context.Background(), userID)
	require.NoError(t, err)
	var out, errOut strings.Builder
	require.Equal(t, 0, api.ResetLinkCommand(context.Background(), env.Store, []string{u.Email}, &out, &errOut), errOut.String())
	line := strings.SplitN(out.String(), "\n", 2)[0]
	token = strings.TrimPrefix(line, "/#reset=")
	require.NoError(t, env.Store.Pool().QueryRow(context.Background(),
		`SELECT id::text FROM password_resets WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`, userID).Scan(&id))
	return token, id
}

// recorder is an httptest server that counts requests, for "no outbound
// request was made".
func recorder(t *testing.T) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(srv.Close)
	return srv, &hits
}

// AC-014 — every server-settings route and env-config answer 403 demo, save
// nothing, fetch nothing and show no env value.
func TestDemoMode_ServerSettingsAndEnvConfigAreOff(t *testing.T) {
	t.Setenv("GATUS_BASE_URL", "https://gethomepad-status.web.app")
	t.Setenv("HOMEPAD_TRUSTED_PROXIES", "127.0.0.1,169.254.0.0/16")
	w := newDemoWorld(t, testsupport.Options{})
	env := w.env
	logs := captureLog(t)
	idp, hits := recorder(t)

	routes := []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, "/api/admin/server-settings", nil},
		{http.MethodPatch, "/api/admin/server-settings", map[string]any{"set": map[string]any{"GATUS_BASE_URL": idp.URL, "HOMEPAD_REGISTRATION": "open", "HOMEPAD_MAX_ACCOUNTS": 0}}},
		{http.MethodDelete, "/api/admin/server-settings/GATUS_BASE_URL", nil},
		{http.MethodPost, "/api/admin/server-settings/oidc/test", map[string]any{"set": map[string]any{"OIDC_ISSUER": idp.URL, "OIDC_ENABLED": true}}},
		{http.MethodGet, "/api/admin/server-settings/oidc/test/some-id", nil},
		{http.MethodGet, "/api/admin/env-config", nil},
	}
	for _, tok := range []string{demoToken, w.adminToken} {
		for _, r := range routes {
			code, body := call(t, env, r.method, r.path, tok, r.body)
			assert.Equal(t, http.StatusForbidden, code, "%s %s", r.method, r.path)
			var e map[string]string
			require.NoError(t, json.Unmarshal([]byte(body), &e), "%s %s: %s", r.method, r.path, body)
			assert.Equal(t, map[string]string{"error": "demo", "message": "This is turned off in the demo."}, e, "%s %s", r.method, r.path)
			assert.NotContains(t, body, "gethomepad-status", "%s %s", r.method, r.path)
			assert.NotContains(t, body, "169.254", "%s %s", r.method, r.path)
		}
	}
	assert.Zero(t, countRows(t, env, `SELECT count(*) FROM server_settings`), "no row saved")
	time.Sleep(50 * time.Millisecond)
	assert.Zero(t, hits.Load(), "no outbound request")
	assert.Contains(t, logs.String(), "demo: refused GET /api/admin/env-config by "+w.demoID)
	assert.Contains(t, logs.String(), "demo: refused PATCH /api/admin/server-settings by "+w.adminID)

	// Who isn't an admin still gets today's answer, not the demo one.
	code, _ := call(t, env, http.MethodGet, "/api/admin/server-settings", "", nil)
	assert.Equal(t, http.StatusUnauthorized, code)
	code, body := call(t, env, http.MethodGet, "/api/admin/env-config", w.memberTok, nil)
	assert.Equal(t, http.StatusForbidden, code)
	assert.Equal(t, "admin role required\n", body)
}

// AC-015 — the guarded client is public-only in demo mode: fetch-icon,
// widget test, geocode and the Gatus client can't reach loopback.
func TestDemoMode_OutboundIsPublicOnly(t *testing.T) {
	target, hits := recorder(t)
	w := newDemoWorld(t, testsupport.Options{Widgets: testsupport.WidgetOptions{GeocodeURL: target.URL + "/v1/search"}})
	env := w.env

	// fetch-icon for an app on loopback.
	id := createServiceForFetch(t, env.URL, demoToken, target.URL)
	code, _ := call(t, env, http.MethodPost, "/api/services/"+id+"/fetch-icon", demoToken, nil)
	assert.Equal(t, http.StatusUnprocessableEntity, code)

	// widget test to loopback, by literal and by a name for it.
	for _, addr := range []string{target.URL, strings.Replace(target.URL, "127.0.0.1", "localhost", 1)} {
		code, body := call(t, env, http.MethodPost, "/api/services/"+id+"/widget/test", demoToken, widgetBody(addr, map[string]any{"secret": "x"}))
		require.Equal(t, http.StatusOK, code, body)
		assert.Equal(t, "blocked_address", decodeMap(t, []byte(body))["error"], addr)
		time.Sleep(2100 * time.Millisecond) // the per-admin test limit
	}

	// geocode (the weather setting's place search).
	code, _ = call(t, env, http.MethodGet, "/api/admin/geocode?q=Rotterdam", demoToken, nil)
	assert.NotEqual(t, http.StatusOK, code)

	// The Gatus client main builds in demo mode.
	poller := gatus.NewPoller(gatus.NewClientWith(target.URL, widgets.NewClient(widgets.WithPublicOnly()).HTTPClient()), time.Hour)
	_, err := poller.PollNow(context.Background())
	assert.Error(t, err)

	assert.Zero(t, hits.Load(), "nothing reached the loopback server")
}

// Demo mode with a client that isn't public-only is a wiring mistake: the
// server says so.
func TestDemoMode_RefusesAClientThatIsntPublicOnly(t *testing.T) {
	_, err := api.NewChecked(api.Deps{Demo: api.Demo{On: true, Email: demoEmail, PasswordHash: "$2a$04$x"}, Outbound: widgets.NewClient()})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "public-only")
	_, err = api.NewChecked(api.Deps{Demo: api.Demo{On: true, Email: demoEmail}, Outbound: widgets.NewClient(widgets.WithPublicOnly())})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "password hash")
	_, err = api.NewChecked(api.Deps{Demo: api.Demo{On: true, Email: demoEmail, PasswordHash: "$2a$04$x"}})
	assert.NoError(t, err, "with no client given, demo mode builds a public-only one")
}

// AC-016 — everything else stays an ordinary admin, for the demo account and
// for a second admin made by invite.
func TestDemoMode_AdminStillWorks(t *testing.T) {
	w := newDemoWorld(t, testsupport.Options{MaxAccounts: 12})
	env := w.env

	// A second admin made by invite, within the cap.
	code, inv, b := createInvite(t, env, demoToken, map[string]any{"name": "Pat", "role": "admin"})
	require.Equal(t, http.StatusCreated, code, string(b))
	r, b := acceptInvite(t, env, acceptBody(inv.Token, "pat@example.com"))
	require.Equal(t, http.StatusCreated, r.StatusCode, string(b))
	pat := sessionFromLogin(t, env, "pat@example.com", "a long enough password")

	emailOf := map[string]string{"demo": demoEmail, "invited admin": "pat@example.com"}
	passwordOf := map[string]string{"demo": testsupport.DemoPassword, "invited admin": "a long enough password"}
	for name, tok := range map[string]string{"demo": demoToken, "invited admin": pat} {
		t.Run(name, func(t *testing.T) {
			// The catalog and the App Library.
			code, body := call(t, env, http.MethodPost, "/api/services", tok, map[string]any{"slug": "app-" + name[:4], "name": "App " + name, "url": "https://example.com"})
			require.Equal(t, http.StatusCreated, code, body)
			sid := decodeMap(t, []byte(body))["id"].(string)
			code, body = call(t, env, http.MethodPatch, "/api/services/"+sid, tok, map[string]any{"name": "Renamed " + name})
			assert.Equal(t, http.StatusOK, code, body)
			code, body = call(t, env, http.MethodPost, "/api/categories", tok, map[string]any{"name": "Section " + name})
			assert.Equal(t, http.StatusCreated, code, body)
			code, body = call(t, env, http.MethodPost, "/api/library", tok, map[string]any{"name": "Offer " + name, "url": "https://example.org"})
			assert.Equal(t, http.StatusCreated, code, body)
			code, _ = call(t, env, http.MethodDelete, "/api/services/"+sid, tok, nil)
			assert.Equal(t, http.StatusNoContent, code)

			// A kid, signed in on this device.
			code, body = call(t, env, http.MethodPost, "/api/admin/kids", tok, map[string]any{"name": "Kid " + name[:4], "avatarColor": "blue"})
			require.Equal(t, http.StatusCreated, code, body)
			kid := decodeMap(t, []byte(body))["id"].(string)
			// Signing a kid in here ends this device's own session, so it
			// uses a second one.
			device := sessionFromLogin(t, env, emailOf[name], passwordOf[name])
			code, body = call(t, env, http.MethodPost, "/api/admin/kids/"+kid+"/sign-in-here", device, nil)
			assert.Equal(t, http.StatusNoContent, code, body)

			// Backup, restore and import.
			resp, file := getExport(t, env.URL, tok, "")
			require.Equal(t, http.StatusOK, resp.StatusCode, string(file))
			plan := previewRestore(t, env.URL, tok, "merge", file)
			code, b := applyRestore(t, env.URL, tok, "merge", plan.PlanHash, file)
			assert.Equal(t, http.StatusOK, code, string(b))
			imp := previewImport(t, env.URL, tok, homepageBody(t, "- Media:\n    - Thing:\n        href: https://thing.example.com\n", "", ""))
			code, b = applyImport(t, env.URL, tok, imp.PlanHash, homepageBody(t, "- Media:\n    - Thing:\n        href: https://thing.example.com\n", "", ""))
			assert.Equal(t, http.StatusOK, code, string(b))

			// Household and own settings.
			code, body = call(t, env, http.MethodPatch, "/api/admin/settings", tok, map[string]any{"showUptimeDisplay": false})
			assert.Equal(t, http.StatusOK, code, body)
			code, body = call(t, env, http.MethodPatch, "/api/me", tok, map[string]any{"themePref": "dark"})
			assert.Equal(t, http.StatusOK, code, body)
			code, body = call(t, env, http.MethodGet, "/api/admin/accounts", tok, nil)
			assert.Equal(t, http.StatusOK, code, body)
		})
	}

	// The invite cap still holds: 12 accounts and invites, then no more.
	n := countRows(t, env, `SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > now())`)
	for i := n; i < 12; i++ {
		code, _, b := createInvite(t, env, demoToken, map[string]any{"name": "Fill", "role": "member"})
		require.Equal(t, http.StatusCreated, code, string(b))
	}
	code, _, _ = createInvite(t, env, demoToken, map[string]any{"name": "One too many", "role": "member"})
	assert.Equal(t, http.StatusConflict, code)
}
