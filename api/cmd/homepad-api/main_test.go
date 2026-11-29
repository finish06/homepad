package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/session"
	"github.com/finish06/homepad/api/internal/testsupport"
)

// SPEC-password-reset-link AC-016, TC-006 — the lone admin's way back in:
// `homepad-api reset-link <email>` prints a one-time /#reset= path and its
// expiry, and writes the same audit line as the admin route with cli as the
// actor. The token goes to stdout only.

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func captureLog(t *testing.T) *syncBuffer {
	t.Helper()
	buf := &syncBuffer{}
	prev := log.Writer()
	log.SetOutput(buf)
	t.Cleanup(func() { log.SetOutput(prev) })
	return buf
}

var resetPath = regexp.MustCompile(`^/#reset=([A-Za-z0-9_-]{43})$`)

func TestResetLinkCommand_PrintsALinkThatWorks(t *testing.T) {
	logs := captureLog(t)
	env := testsupport.NewEnv(t)
	var stdout, stderr bytes.Buffer
	code := runResetLink(context.Background(), env.DSN, []string{"admin@homepad.test"}, &stdout, &stderr)
	require.Equal(t, 0, code, "stderr: %s", stderr.String())

	lines := strings.Split(strings.TrimSpace(stdout.String()), "\n")
	require.GreaterOrEqual(t, len(lines), 2, stdout.String())
	m := resetPath.FindStringSubmatch(lines[0])
	require.NotNil(t, m, "the first line is the /#reset= path: %q", lines[0])
	token := m[1]

	var id string
	var expires time.Time
	var createdBy *string
	require.NoError(t, env.Store.Pool().QueryRow(t.Context(),
		`SELECT id::text, expires_at, created_by::text FROM password_resets WHERE user_id = $1`, env.AdminID).Scan(&id, &expires, &createdBy))
	assert.Nil(t, createdBy, "the CLI is no account")
	assert.Contains(t, stdout.String(), expires.UTC().Format("2006-01-02 15:04 UTC"), "the expiry is printed")
	assert.WithinDuration(t, time.Now().Add(24*time.Hour), expires, time.Minute)

	assert.NotContains(t, stderr.String(), token, "the token goes to stdout only")
	assert.NotContains(t, logs.String(), token, "and never to the log")
	assert.Contains(t, logs.String(), "reset: admin cli created reset link "+id+" for user "+env.AdminID+" expires=")
	assert.NotContains(t, logs.String(), "admin@homepad.test", "no email in the log")

	// The printed link works like one an admin made (TC-006).
	body, _ := json.Marshal(map[string]string{"token": token})
	r, err := http.Post(env.URL+"/api/password-resets/lookup", "application/json", bytes.NewReader(body))
	require.NoError(t, err)
	defer r.Body.Close()
	require.Equal(t, http.StatusOK, r.StatusCode)
	var v struct {
		Email string `json:"email"`
	}
	require.NoError(t, json.NewDecoder(r.Body).Decode(&v))
	assert.Equal(t, "admin@homepad.test", v.Email)

	// A second run revokes the first link (Q6), as the route does.
	stdout.Reset()
	require.Equal(t, 0, runResetLink(context.Background(), env.DSN, []string{"admin@homepad.test"}, &stdout, &stderr))
	assert.Contains(t, logs.String(), "reset: link "+id+" revoked by a newer link")
}

func TestResetLinkCommand_Refusals(t *testing.T) {
	env := testsupport.NewEnv(t)
	ctx := context.Background()
	env.SeedKid(t, "Maya")
	sso, err := env.Store.CreateUser(ctx, "pat@example.com", "oidc:no-local-password", "user")
	require.NoError(t, err)
	require.NoError(t, env.Sessions.Bind(ctx, "pat-session", sso.ID, session.AdultLifetime))

	for name, c := range map[string]struct {
		args []string
		code int
		says string
	}{
		"unknown email": {[]string{"nobody@example.com"}, 1, "No adult account"},
		"a kid's name":  {[]string{"Maya"}, 1, "No adult account"},
		"SSO only":      {[]string{"pat@example.com"}, 1, "single sign-on"},
		"no email":      {nil, 2, "usage: homepad-api reset-link <email>"},
		"two emails":    {[]string{"a@example.com", "b@example.com"}, 2, "usage: homepad-api reset-link <email>"},
	} {
		var stdout, stderr bytes.Buffer
		code := runResetLink(ctx, env.DSN, c.args, &stdout, &stderr)
		assert.Equal(t, c.code, code, name)
		assert.Empty(t, stdout.String(), "%s: nothing on stdout", name)
		assert.Contains(t, stderr.String(), c.says, name)
	}

	var n int
	require.NoError(t, env.Store.Pool().QueryRow(ctx, `SELECT count(*) FROM password_resets`).Scan(&n))
	assert.Zero(t, n, "no refusal made a link")

	var stdout, stderr bytes.Buffer
	assert.Equal(t, 1, runResetLink(ctx, "", []string{"admin@homepad.test"}, &stdout, &stderr), "no DATABASE_URL")
	assert.Contains(t, stderr.String(), "DATABASE_URL")

	// A usage error is a usage error (exit 2) even without DATABASE_URL.
	for _, args := range [][]string{nil, {"a@example.com", "b@example.com"}, {"  "}} {
		var stdout, stderr bytes.Buffer
		assert.Equal(t, 2, runResetLink(ctx, "", args, &stdout, &stderr), "args %q, no DATABASE_URL", args)
		assert.Contains(t, stderr.String(), "usage: homepad-api reset-link <email>", "args %q", args)
		assert.NotContains(t, stderr.String(), "DATABASE_URL", "args %q", args)
	}
}

// SPEC-demo-mode AC-022 (and the boot side of AC-003, AC-004) — what main
// does in demo mode before the API listens: one boot line, the seed, and
// one seed line.

const demoPassword = "a-demo-password"

func demoOn() api.Demo {
	return api.Demo{On: true, Email: api.DefaultDemoEmail, Password: demoPassword}
}

func envOf(vars map[string]string) func(string) string {
	return func(k string) string { return vars[k] }
}

const bootLine = "demo: on for homepad@gethomepad.dev (no sign-in lock or per-client limit for it; " +
	"password changes, server settings and private outbound addresses are off; the database resets every 6h)"

const proxyWarning = "; HOMEPAD_TRUSTED_PROXIES is unset, so every visitor shares one sign-in limit"

func TestDemoBoot_LogsAndSeeds(t *testing.T) {
	logs := captureLog(t)
	e := testsupport.NewEnvWith(t, testsupport.Options{Empty: true})
	ctx := context.Background()

	d, err := demoBoot(ctx, e.Store, demoOn(), envOf(map[string]string{"HOMEPAD_TRUSTED_PROXIES": "127.0.0.1,169.254.0.0/16"}))
	require.NoError(t, err)
	out := logs.String()
	assert.Equal(t, 1, strings.Count(out, "demo: on for "), out)
	assert.Contains(t, out, bootLine+"\n", "the line, without the proxy warning")
	assert.NotContains(t, out, "HOMEPAD_TRUSTED_PROXIES is unset")
	assert.Equal(t, 1, strings.Count(out, "demo: seeded the demo login and the board (12 sections, 52 apps)"), out)
	assert.NotContains(t, out, demoPassword)

	// The store got a hash of the password, never the password.
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(d.PasswordHash), []byte(demoPassword)))
	assert.Empty(t, d.Password, "main keeps only the hash")
	u, err := e.Store.UserByEmail(ctx, api.DefaultDemoEmail)
	require.NoError(t, err)
	assert.Equal(t, d.PasswordHash, u.PasswordHash)
	assert.Equal(t, "admin", u.Role)

	// The next boot over the same database: the line again, no seed.
	logs2 := captureLog(t)
	_, err = demoBoot(ctx, e.Store, demoOn(), envOf(nil))
	require.NoError(t, err)
	out = logs2.String()
	assert.Contains(t, out, bootLine+proxyWarning+"\n", "unset, the line ends with the warning")
	assert.Equal(t, 1, strings.Count(out, "demo: "), "one line only: %s", out)
}

func TestDemoBoot_CatalogNotEmpty(t *testing.T) {
	logs := captureLog(t)
	e := testsupport.NewEnvWith(t, testsupport.Options{Empty: true})
	e.SeedService(t, "mine", "Mine", "")
	_, err := demoBoot(context.Background(), e.Store, demoOn(), envOf(nil))
	require.NoError(t, err)
	assert.Equal(t, 1, strings.Count(logs.String(), "demo: seeded the demo login; the catalog wasn't empty, so the board was skipped"), logs.String())
}

// AC-003 — off: nothing is seeded and no demo: line is logged.
func TestDemoBoot_OffDoesNothing(t *testing.T) {
	logs := captureLog(t)
	e := testsupport.NewEnvWith(t, testsupport.Options{Empty: true})
	d, err := demoBoot(context.Background(), e.Store, api.Demo{}, envOf(nil))
	require.NoError(t, err)
	assert.Equal(t, api.Demo{}, d)
	assert.NotContains(t, logs.String(), "demo:")
	n, err := e.Store.CountUsers(context.Background())
	require.NoError(t, err)
	assert.Zero(t, n, "an empty database stays empty")
}

// §6.5 — in demo mode, the one guarded client main builds is public-only.
func TestNewOutbound(t *testing.T) {
	assert.True(t, newOutbound(demoOn()).PublicOnly())
	assert.False(t, newOutbound(api.Demo{}).PublicOnly(), "a household's client allows private and loopback addresses")
}
