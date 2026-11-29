package api

import (
	"fmt"
	"strings"
	"testing"
)

// SPEC-demo-mode AC-001, AC-002 — the three demo settings.

type fakeEnv map[string]string

// getenv reads the map and records every key asked for.
func (e fakeEnv) getenv(asked *[]string) func(string) string {
	return func(k string) string {
		*asked = append(*asked, k)
		return e[k]
	}
}

func TestDemoFromEnv_Off(t *testing.T) {
	for _, v := range []string{"", "  ", "0", "false", "FALSE", "no", "off", " Off "} {
		var asked []string
		// Junk email and password: with demo mode off they are never read.
		d, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": v, "HOMEPAD_DEMO_EMAIL": "junk", "HOMEPAD_DEMO_PASSWORD": "x"}.getenv(&asked))
		if err != nil {
			t.Errorf("HOMEPAD_DEMO=%q: %v", v, err)
		}
		if d != (Demo{}) {
			t.Errorf("HOMEPAD_DEMO=%q: got %v, want the zero Demo", v, d)
		}
		for _, k := range asked {
			if k != "HOMEPAD_DEMO" {
				t.Errorf("HOMEPAD_DEMO=%q: %s was read with demo mode off", v, k)
			}
		}
	}
	if (Demo{}).On {
		t.Error("the zero Demo must be off")
	}
}

func TestDemoFromEnv_OnWithDefaults(t *testing.T) {
	for _, v := range []string{"1", "true", "TRUE", "yes", "on", " On "} {
		var asked []string
		d, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": v}.getenv(&asked))
		if err != nil {
			t.Fatalf("HOMEPAD_DEMO=%q: %v", v, err)
		}
		if !d.On || d.Email != "homepad@gethomepad.dev" || d.Password != "homepad1" {
			t.Errorf("HOMEPAD_DEMO=%q: got on=%v email=%q, want the published login", v, d.On, d.Email)
		}
	}
}

func TestDemoFromEnv_Junk(t *testing.T) {
	for _, v := range []string{"maybe", "2", "enabled", "tru"} {
		_, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": v}.getenv(new([]string)))
		if err == nil {
			t.Errorf("HOMEPAD_DEMO=%q must stop the API", v)
			continue
		}
		if want := fmt.Sprintf("HOMEPAD_DEMO=%q is not true or false", v); err.Error() != want {
			t.Errorf("error %q, want %q", err, want)
		}
	}
}

func TestDemoFromEnv_Email(t *testing.T) {
	d, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": "true", "HOMEPAD_DEMO_EMAIL": "  demo@example.com "}.getenv(new([]string)))
	if err != nil || d.Email != "demo@example.com" {
		t.Errorf("a good email is trimmed and kept: %q, %v", d.Email, err)
	}
	for _, bad := range []string{"not-an-email", "@example.com", "a b@example.com", "Demo <demo@example.com>", "a@b@c"} {
		_, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": "true", "HOMEPAD_DEMO_EMAIL": bad}.getenv(new([]string)))
		if err == nil {
			t.Errorf("HOMEPAD_DEMO_EMAIL=%q must stop the API", bad)
		} else if !strings.Contains(err.Error(), "HOMEPAD_DEMO_EMAIL") {
			t.Errorf("the error names the variable: %v", err)
		}
	}
}

func TestDemoFromEnv_Password(t *testing.T) {
	ok := []string{"12345678", strings.Repeat("x", 72), strings.Repeat("é", 36)}
	for _, pw := range ok {
		d, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": "on", "HOMEPAD_DEMO_PASSWORD": pw}.getenv(new([]string)))
		if err != nil || d.Password != pw {
			t.Errorf("a %d-byte password is fine: %v", len(pw), err)
		}
	}
	bad := []string{"1234567", strings.Repeat("x", 73), strings.Repeat("é", 37), "abcdeé" /* 7 bytes */}
	for _, pw := range bad {
		_, err := DemoFromEnv(fakeEnv{"HOMEPAD_DEMO": "on", "HOMEPAD_DEMO_PASSWORD": pw}.getenv(new([]string)))
		if err == nil {
			t.Errorf("a %d-byte password must stop the API", len(pw))
			continue
		}
		if !strings.Contains(err.Error(), "HOMEPAD_DEMO_PASSWORD") {
			t.Errorf("the error names the variable: %v", err)
		}
		if strings.Contains(err.Error(), pw) {
			t.Errorf("the error shows the password: %v", err)
		}
	}
}

// The password never shows when a Demo, or Deps holding one, is printed.
func TestDemo_PrintsNoPassword(t *testing.T) {
	d := Demo{On: true, Email: "homepad@gethomepad.dev", Password: "s3cret-pass", PasswordHash: "$2a$10$hashhashhash"}
	for _, out := range []string{
		fmt.Sprint(d), fmt.Sprintf("%v", d), fmt.Sprintf("%+v", d), fmt.Sprintf("%#v", d), fmt.Sprintf("%s", d),
		fmt.Sprintf("%+v", Deps{Demo: d}), fmt.Sprintf("%#v", Deps{Demo: d}),
	} {
		if strings.Contains(out, "s3cret-pass") || strings.Contains(out, "hashhashhash") {
			t.Errorf("printed the password or its hash: %s", out)
		}
	}
	if !strings.Contains(fmt.Sprint(d), "homepad@gethomepad.dev") {
		t.Errorf("the email is fine to print: %s", d)
	}
}

func TestDemo_IsDemoEmail(t *testing.T) {
	d := Demo{On: true, Email: "homepad@gethomepad.dev"}
	for _, e := range []string{"homepad@gethomepad.dev", "  HomePad@GetHomepad.DEV  "} {
		if !d.isDemoEmail(e) {
			t.Errorf("%q is the demo email", e)
		}
	}
	for _, e := range []string{"", "other@gethomepad.dev", "homepad@gethomepad.dev.example.com"} {
		if d.isDemoEmail(e) {
			t.Errorf("%q is not the demo email", e)
		}
	}
	if (Demo{Email: "homepad@gethomepad.dev"}).isDemoEmail("homepad@gethomepad.dev") {
		t.Error("with demo mode off no email is the demo email")
	}
}
