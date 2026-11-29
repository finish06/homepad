package api_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/testsupport"
)

// SPEC-demo-mode AC-009 to AC-011 — sign-in in demo mode, over HTTP. The
// limiter's own counts on a fake clock are in demo_signin_internal_test.go.

func demoSigninEnv(t *testing.T, limits api.Limits) *testsupport.Env {
	t.Helper()
	return testsupport.NewEnvWith(t, testsupport.Options{Demo: &api.Demo{}, Limits: limits})
}

// AC-009 — 20 wrong passwords for the demo login, then the right one: it
// signs in. No lock is ever logged for it.
func TestDemoSignin_NoLockForTheDemoLogin(t *testing.T) {
	env := demoSigninEnv(t, api.Limits{Ceiling: roomyClient})
	logs := captureLog(t)
	for i := 1; i <= 20; i++ {
		email := demoEmail
		if i%3 == 0 {
			email = "  HOMEPAD@gethomepad.DEV "
		}
		code, _, body := login(t, env, "", email, "wrong password")
		require.Equal(t, http.StatusUnauthorized, code, "try %d: %s", i, body)
	}
	code, _, body := login(t, env, "", demoEmail, testsupport.DemoPassword)
	assert.Equal(t, http.StatusOK, code, body)
	assert.NotContains(t, logs.String(), "login locked")
}

// AC-010 — 30 sign-ins in a minute from one address with the demo login all
// reach the handler. They still spend the process ceiling.
func TestDemoSignin_NoPerClientLimitForTheDemoLogin(t *testing.T) {
	env := demoSigninEnv(t, api.Limits{Ceiling: roomyClient})
	for i := 1; i <= 30; i++ {
		pw := "wrong password"
		if i%5 == 0 {
			pw = testsupport.DemoPassword
		}
		code, _, body := login(t, env, "", demoEmail, pw)
		require.NotEqual(t, http.StatusTooManyRequests, code, "try %d: %s", i, body)
	}

	tight := demoSigninEnv(t, api.Limits{Ceiling: api.RateLimit{PerMinute: 1, Burst: 3}})
	logs := captureLog(t)
	for i := 1; i <= 3; i++ {
		code, _, _ := login(t, tight, "", demoEmail, "wrong password")
		require.Equal(t, http.StatusUnauthorized, code)
	}
	code, h, body := login(t, tight, "", demoEmail, testsupport.DemoPassword)
	requireTooMany(t, code, h, body)
	assert.Contains(t, logs.String(), "ratelimit: POST /api/login limited by the process ceiling")
}

// AC-011 — other accounts keep both limits, and demo sign-ins don't spend
// the address's bucket.
func TestDemoSignin_OtherAccountsKeepBothLimits(t *testing.T) {
	// The per-email lock, for an account a visitor made.
	env := demoSigninEnv(t, api.Limits{Login: roomyClient, Ceiling: roomyClient})
	seedAccount(t, env, "visitor@example.com", "user")
	for i := 1; i <= 10; i++ {
		code, _, _ := login(t, env, "", "visitor@example.com", "wrong password")
		require.Equal(t, http.StatusUnauthorized, code, "try %d", i)
	}
	code, h, body := login(t, env, "", "visitor@example.com", secondAdminPass)
	requireTooMany(t, code, h, body)

	// The per-client bucket: demo sign-ins spend none of it.
	env = demoSigninEnv(t, api.Limits{Ceiling: roomyClient})
	for i := 0; i < 15; i++ {
		code, _, _ := login(t, env, "", demoEmail, "wrong password")
		require.NotEqual(t, http.StatusTooManyRequests, code)
	}
	for i := 1; i <= 10; i++ {
		code, _, body := login(t, env, "", fmt.Sprintf("nobody%d@example.com", i), "wrong password")
		require.Equal(t, http.StatusUnauthorized, code, "other email try %d: %s", i, body)
	}
	code, h, body = login(t, env, "", "nobody11@example.com", "wrong password")
	requireTooMany(t, code, h, body)
}

// AC-011 — register, invite and reset limits are as without demo mode.
func TestDemoSignin_OtherLimitsUnchanged(t *testing.T) {
	env := demoSigninEnv(t, api.Limits{Ceiling: roomyClient})
	for i := 1; i <= 5; i++ {
		code, _, body := postFrom(t, env.URL+"/api/register", "", map[string]string{"email": fmt.Sprintf("r%d@example.com", i), "password": "long enough password"})
		require.NotEqual(t, http.StatusTooManyRequests, code, "register %d: %s", i, body)
	}
	code, h, body := postFrom(t, env.URL+"/api/register", "", map[string]string{"email": demoEmail, "password": "long enough password"})
	requireTooMany(t, code, h, body)

	for _, path := range []string{"/api/invites/lookup", "/api/password-resets/lookup"} {
		for i := 1; i <= 10; i++ {
			code, _, body := postFrom(t, env.URL+path, "", map[string]string{"token": "x"})
			require.Equal(t, http.StatusNotFound, code, "%s %d: %s", path, i, body)
		}
	}
	// Each lookup has its own bucket, and each is spent.
	code, h, body = postFrom(t, env.URL+"/api/invites/lookup", "", map[string]string{"token": "x"})
	requireTooMany(t, code, h, body)
	code, h, body = postFrom(t, env.URL+"/api/password-resets/lookup", "", map[string]string{"token": "x"})
	requireTooMany(t, code, h, body)
}
