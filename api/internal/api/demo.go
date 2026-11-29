package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/finish06/homepad/api/internal/storage"
)

// SPEC-demo-mode — HOMEPAD_DEMO, for the public demo only. A household
// never sets it. With it off (the zero Demo) nothing here changes anything.

// Demo is the demo-mode settings (§6.1), read by DemoFromEnv. The zero value
// is off.
type Demo struct {
	On bool
	// Email is the shared demo login, trimmed. The demo account is the adult
	// with this email, matched as the sign-in lock matches emails.
	Email string
	// Password is HOMEPAD_DEMO_PASSWORD. main hashes it for the seed and
	// the reset and keeps only PasswordHash in Deps.
	Password     string
	PasswordHash string
}

// The published demo login (README.md, gethomepad.dev).
const (
	DefaultDemoEmail    = "homepad@gethomepad.dev"
	DefaultDemoPassword = "homepad1"
)

// String prints the settings without the password or its hash, so a Demo
// (or Deps) in a log line can't leak them.
func (d Demo) String() string {
	if !d.On {
		return "demo off"
	}
	return "demo on for " + d.Email
}

// GoString is String, for %#v.
func (d Demo) GoString() string { return d.String() }

// DemoFromEnv reads HOMEPAD_DEMO, and with it on, HOMEPAD_DEMO_EMAIL and
// HOMEPAD_DEMO_PASSWORD. HOMEPAD_DEMO takes the truthyFlag words; anything
// else is an error, as a junk HOMEPAD_MAX_ACCOUNTS is: read as off, a typo
// would make a stock install whose first visitor becomes its admin. A bad
// email or a password outside 8 to 72 bytes is an error too. No error holds
// the password.
func DemoFromEnv(getenv func(string) string) (Demo, error) {
	raw := getenv("HOMEPAD_DEMO")
	on, ok := truthyFlag(raw)
	if !ok {
		return Demo{}, fmt.Errorf("HOMEPAD_DEMO=%q is not true or false", raw)
	}
	if !on {
		return Demo{}, nil
	}
	d := Demo{On: true, Email: strings.TrimSpace(getenv("HOMEPAD_DEMO_EMAIL")), Password: getenv("HOMEPAD_DEMO_PASSWORD")}
	if d.Email == "" {
		d.Email = DefaultDemoEmail
	}
	if d.Password == "" {
		d.Password = DefaultDemoPassword
	}
	// The sign-in email check, and a bare address: the account's email is
	// what visitors type.
	if a, err := mail.ParseAddress(d.Email); err != nil || a.Address != d.Email {
		return Demo{}, fmt.Errorf("HOMEPAD_DEMO_EMAIL=%q is not an email address", d.Email)
	}
	if len(d.Password) < minPasswordLen || passwordTooLong(d.Password) {
		return Demo{}, errors.New("HOMEPAD_DEMO_PASSWORD must be 8 to 72 bytes")
	}
	return d, nil
}

// isDemoEmail reports whether email is the demo login: trimmed and folded
// to lower case, as loginFailKey does. Always false with demo mode off.
func (d Demo) isDemoEmail(email string) bool {
	return d.On && strings.ToLower(strings.TrimSpace(email)) == strings.ToLower(d.Email)
}

// demoLoginPeek is how much of a login body demoLoginLimited reads to find
// the email (§6.3). A sign-in body is far smaller.
const demoLoginPeek = 4 << 10

// loginHandler wraps POST /api/login with its sign-in limits: the
// per-client bucket and then the process ceiling. With demo mode on, the
// per-client step is demoLoginLimited.
func (s *server) loginHandler(h http.HandlerFunc) http.HandlerFunc {
	const route = "POST /api/login"
	if !s.demo.On {
		return s.limited(route, s.loginLimit, h)
	}
	return s.demoLoginLimited(route, s.loginLimit, withCeiling(route, "the process ceiling", s.ceiling, h))
}

// demoLoginLimited is perClient for the login route in demo mode. It reads
// up to demoLoginPeek bytes of the body and puts them back, so h reads the
// same body. When the email is the demo login it skips the per-client
// bucket: the login is shared by every visitor, and one visitor must not
// spend it for the rest. Any other email, and a body it can't read, spends
// the bucket as perClient does.
func (s *server) demoLoginLimited(route string, kl *keyedLimiter, h http.HandlerFunc) http.HandlerFunc {
	perClient := s.perClient(route, kl, h)
	return func(w http.ResponseWriter, r *http.Request) {
		head, err := io.ReadAll(io.LimitReader(r.Body, demoLoginPeek+1))
		r.Body = struct {
			io.Reader
			io.Closer
		}{io.MultiReader(bytes.NewReader(head), r.Body), r.Body}
		if err == nil && len(head) <= demoLoginPeek {
			var in struct {
				Email string `json:"email"`
			}
			if json.Unmarshal(head, &in) == nil && s.demo.isDemoEmail(in.Email) {
				h(w, r)
				return
			}
		}
		perClient(w, r)
	}
}

// demoOffMessage is every demo refusal's text (§6.4).
const demoOffMessage = "This is turned off in the demo."

// refuseDemo answers a refused account route: 403 with demoOffMessage as
// text, and one log line with the route and who asked.
func refuseDemo(w http.ResponseWriter, route, actor string) {
	log.Printf("demo: refused %s by %s", route, actor)
	http.Error(w, demoOffMessage, http.StatusForbidden)
}

// isDemoAccount reports whether id is the demo account: an adult whose email
// is the demo login. It is found by email, not by id, so it holds after a
// reset. Always false with demo mode off; an id that names no adult is not
// the demo account (the handler answers as it would).
func (s *server) isDemoAccount(r *http.Request, id string) bool {
	if !s.demo.On {
		return false
	}
	u, err := s.store.UserByID(r.Context(), id)
	return err == nil && storage.IsAdultRole(u.Role) && s.demo.isDemoEmail(u.Email)
}

// notInDemo turns off a server-settings or env-config route in demo mode:
// an admin gets 403 with the settings error body {"error":"demo"}, before
// anything is read, saved or fetched. Anyone else gets requireAdmin's usual
// answer. With demo mode off it returns h unchanged.
func (s *server) notInDemo(route string, h http.HandlerFunc) http.HandlerFunc {
	if !s.demo.On {
		return h
	}
	return func(w http.ResponseWriter, r *http.Request) {
		admin, ok := s.requireAdmin(w, r)
		if !ok {
			return
		}
		log.Printf("demo: refused %s by %s", route, admin.ID)
		writeSettingsError(w, http.StatusForbidden, settingsError{Error: "demo", Message: demoOffMessage})
	}
}

// DemoResetEvery is how often demo mode wipes the database and seeds it
// again (§6.6). It is fixed, not a setting.
const DemoResetEvery = 6 * time.Hour

// checkDemo is the boot check of the demo wiring: the reset needs the
// password hash, and every fetch must go through a public-only client.
func (s *server) checkDemo() error {
	if !s.demo.On {
		return nil
	}
	if s.demo.PasswordHash == "" {
		return errors.New("demo: no password hash for the demo login")
	}
	if s.outbound == nil || !s.outbound.PublicOnly() {
		return errors.New("demo: the outbound client must be public-only (widgets.WithPublicOnly)")
	}
	return nil
}

// runDemoReset resets the database every DemoResetEvery until ctx ends.
// newTicker makes the ticker; nil is time.NewTicker.
func (s *server) runDemoReset(ctx context.Context, newTicker func(time.Duration) (<-chan time.Time, func())) {
	if newTicker == nil {
		newTicker = func(d time.Duration) (<-chan time.Time, func()) {
			t := time.NewTicker(d)
			return t.C, t.Stop
		}
	}
	tick, stop := newTicker(DemoResetEvery)
	defer stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick:
			s.demoReset(ctx)
		}
	}
}

// demoReset is one reset (§6.6). A failed reset changed nothing: it logs one
// line and the API keeps serving. After a reset, everything the API holds
// from the old database is dropped, so it answers as after a fresh boot.
func (s *server) demoReset(ctx context.Context) {
	got, err := s.store.ResetDemo(ctx, s.demo.Email, s.demo.PasswordHash)
	switch {
	case err != nil:
		if ctx.Err() == nil {
			log.Printf("demo: reset failed, nothing changed; trying again in %s: %v", DemoResetEvery, err)
		}
		return
	case got.Skipped:
		log.Printf("demo: reset skipped: the first account isn't the demo account")
		return
	}
	s.dropDemoCaches(ctx)
	log.Printf("demo: reset the database (%d sections, %d apps)", got.Seed.Sections, got.Seed.Apps)
}

// dropDemoCaches drops what the API keeps from the database, after a reset:
//
//   - the live server settings (server_settings and the saved "Slow"
//     threshold are gone), which also re-points the Gatus poller;
//   - the widget manager's widgets, keyed by service id;
//   - the weather settings and reading (household settings);
//   - the sign-in and change-password failure counts, and the widget-test
//     limit, keyed by accounts that are gone.
//
// The per-client sign-in buckets are kept: they are about addresses, not
// the database.
func (s *server) dropDemoCaches(ctx context.Context) {
	if err := s.reload(ctx, true); err != nil {
		log.Printf("demo: reset: reload server settings: %v", err)
	}
	if err := s.widgets.Reset(ctx); err != nil {
		log.Printf("demo: reset: reload widgets: %v", err)
	}
	if ws, err := LoadWeatherSettings(ctx, s.store); err != nil {
		log.Printf("demo: reset: reload weather settings: %v", err)
	} else {
		s.weather.Configure(ws)
	}
	s.loginFails.reset()
	s.passwordFails.reset()
	s.tests.reset()
}
