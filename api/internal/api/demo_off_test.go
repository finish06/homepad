package api_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/testsupport"
)

// SPEC-demo-mode AC-003 — with HOMEPAD_DEMO unset (the zero Deps.Demo),
// nothing changes. Each test here runs what demo mode changes, with it off,
// and gets 18.8.0's answer. The boot side (no seed, no demo: line) is in
// cmd/homepad-api/main_test.go; no reset loop is TestDemoReset_OffStartsNoLoop.

// An empty database stays empty: the first person to register is asked to.
func TestDemoOff_EmptyDatabaseNeedsSetup(t *testing.T) {
	env := testsupport.NewEnvWith(t, testsupport.Options{Empty: true})
	assert.True(t, authConfig(t, env).SetupNeeded)
	assert.Zero(t, countUsers(t, env))
	assert.Zero(t, countRows(t, env, `SELECT count(*) FROM services`))
}

// The published email is an ordinary email: locked after 10 failures, and
// it spends the per-client bucket.
func TestDemoOff_PublishedEmailKeepsBothLimits(t *testing.T) {
	env := testsupport.NewEnvWith(t, testsupport.Options{Empty: true, Limits: api.Limits{Login: roomyClient, Ceiling: roomyClient}})
	seedAccount(t, env, demoEmail, "admin")
	for i := 1; i <= 10; i++ {
		code, _, _ := login(t, env, "", demoEmail, "wrong password")
		require.Equal(t, http.StatusUnauthorized, code)
	}
	code, h, body := login(t, env, "", demoEmail, secondAdminPass)
	requireTooMany(t, code, h, body)

	env = testsupport.NewEnvWith(t, testsupport.Options{Empty: true, Limits: api.Limits{Ceiling: roomyClient}})
	for i := 1; i <= 10; i++ {
		code, _, _ := login(t, env, "", demoEmail, "wrong password")
		require.Equal(t, http.StatusUnauthorized, code)
	}
	code, h, body = login(t, env, "", demoEmail, "wrong password")
	requireTooMany(t, code, h, body)
}

// Every §6.4 route works for the account with the published email.
func TestDemoOff_AccountRoutesAsBefore(t *testing.T) {
	env := testsupport.NewEnvWith(t, testsupport.Options{Empty: true})
	pubID, pubTok := seedAccount(t, env, demoEmail, "admin")
	_, adminTok := seedAccount(t, env, "admin2@example.com", "admin")

	code, body := call(t, env, http.MethodPost, "/api/me/password", pubTok,
		map[string]string{"currentPassword": secondAdminPass, "newPassword": "a new password"})
	assert.Equal(t, http.StatusNoContent, code, body)

	code, body = call(t, env, http.MethodPost, "/api/admin/accounts/"+pubID+"/reset-link", adminTok, nil)
	require.Equal(t, http.StatusCreated, code, body)
	var made struct {
		Token string `json:"token"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &made))
	code, body = call(t, env, http.MethodPost, "/api/password-resets/accept", "",
		map[string]string{"token": made.Token, "password": "another new password"})
	assert.Equal(t, http.StatusOK, code, body)

	code, body = call(t, env, http.MethodPatch, "/api/admin/accounts/"+pubID, adminTok, map[string]string{"role": "member"})
	assert.Equal(t, http.StatusOK, code, body)
	code, body = call(t, env, http.MethodDelete, "/api/admin/accounts/"+pubID, adminTok, nil)
	assert.Equal(t, http.StatusNoContent, code, body)
}

// Server settings and env-config answer as before.
func TestDemoOff_ServerSettingsAndEnvConfigWork(t *testing.T) {
	t.Setenv("GATUS_BASE_URL", "https://gethomepad-status.web.app")
	env := testsupport.NewEnv(t)
	code, body := call(t, env, http.MethodGet, "/api/admin/server-settings", "admin-session", nil)
	assert.Equal(t, http.StatusOK, code, body)
	code, body = call(t, env, http.MethodGet, "/api/admin/env-config", "admin-session", nil)
	assert.Equal(t, http.StatusOK, code, body)
	assert.Contains(t, body, "gethomepad-status.web.app")
	code, body = call(t, env, http.MethodPatch, "/api/admin/server-settings", "admin-session",
		map[string]any{"set": map[string]any{"HOMEPAD_MAX_ACCOUNTS": 20}})
	assert.Equal(t, http.StatusOK, code, body)
}

// The server's own guarded client allows private and loopback addresses,
// as homelab apps live there.
func TestDemoOff_LoopbackIsAllowed(t *testing.T) {
	target, hits := recorder(t)
	env := testsupport.NewEnvWith(t, testsupport.Options{Deps: func(d *api.Deps) { d.Outbound = nil }})
	id := createServiceForFetch(t, env.URL, "admin-session", target.URL)
	call(t, env, http.MethodPost, "/api/services/"+id+"/fetch-icon", "admin-session", nil)
	assert.Positive(t, hits.Load(), "fetch-icon reached the loopback server")

	before := hits.Load()
	code, body := call(t, env, http.MethodPost, "/api/services/"+id+"/widget/test", "admin-session", widgetBody(target.URL, map[string]any{"secret": "x"}))
	require.Equal(t, http.StatusOK, code, body)
	assert.NotEqual(t, "blocked_address", decodeMap(t, []byte(body))["error"])
	assert.Greater(t, hits.Load(), before, "the widget test reached the loopback server")
}
