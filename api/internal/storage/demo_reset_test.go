package storage_test

import (
	"context"
	"encoding/json"
	"regexp"
	"sort"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/session"
	"github.com/finish06/homepad/api/internal/storage"
)

// SPEC-demo-mode AC-018 to AC-020 — the reset: wipe every table and seed
// again, in one transaction, only on a demo database.

// bootDemo is what main does on an empty database in demo mode.
func bootDemo(t *testing.T, ctx context.Context, store *storage.Store) {
	t.Helper()
	_, err := store.SeedLibraryIfEmpty(ctx)
	require.NoError(t, err)
	got, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	require.True(t, got.Board)
}

var (
	uuidRe = regexp.MustCompile(`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`)
	timeRe = regexp.MustCompile(`"\d{4}-\d\d-\d\dT[0-9:.]+(Z|[+-]\d\d:\d\d)"`)
)

// snapshot is every row of every table except schema_migrations, as JSON,
// with ids and timestamps blanked and rows sorted: what a fresh database
// would hold, whatever ids and clock it got.
func snapshot(t *testing.T, ctx context.Context, store *storage.Store) map[string][]string {
	t.Helper()
	rows, err := store.Pool().Query(ctx, `SELECT tablename FROM pg_tables
		WHERE schemaname = current_schema() AND tablename <> 'schema_migrations' ORDER BY 1`)
	require.NoError(t, err)
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	out := map[string][]string{}
	for _, tbl := range tables {
		rows, err := store.Pool().Query(ctx, `SELECT to_jsonb(t)::text FROM `+pgx.Identifier{tbl}.Sanitize()+` t`)
		require.NoError(t, err)
		vals, err := pgx.CollectRows(rows, pgx.RowTo[string])
		require.NoError(t, err)
		for i, v := range vals {
			// Re-encode so key order is stable, then blank ids and times.
			var m map[string]any
			require.NoError(t, json.Unmarshal([]byte(v), &m))
			b, _ := json.Marshal(m)
			s := uuidRe.ReplaceAllString(string(b), "<id>")
			vals[i] = timeRe.ReplaceAllString(s, `"<time>"`)
		}
		sort.Strings(vals)
		out[tbl] = vals
	}
	return out
}

// visit makes the changes a visitor might: an app edited and one added, a
// section renamed, an account invited and made, a kid, a session, a
// household setting, a widget, an icon, a favorite, a saved server setting.
func visit(t *testing.T, ctx context.Context, store *storage.Store) {
	t.Helper()
	demo, err := store.UserByEmail(ctx, demoEmail)
	require.NoError(t, err)
	for _, sql := range []string{
		`UPDATE services SET name = 'Defaced', url = 'https://example.com' WHERE slug = 'grafana'`,
		`INSERT INTO services (slug, name, url) VALUES ('visitor-app', 'Visitor app', 'https://example.org')`,
		`UPDATE categories SET name = 'Renamed' WHERE name = 'Media'`,
		`DELETE FROM library_apps WHERE sort_index = 0`,
		`INSERT INTO system_settings (id, show_uptime_display) VALUES (1, FALSE)`,
		`INSERT INTO server_settings (key, value) VALUES ('GATUS_BASE_URL', 'http://example.net')`,
		`INSERT INTO favorites (user_id, service_id) SELECT u.id, s.id FROM users u, services s WHERE s.slug = 'prometheus'`,
		`INSERT INTO service_widgets (service_id, kind, enabled) SELECT id, 'jellyfin', TRUE FROM services WHERE slug = 'jellyfin'`,
		`INSERT INTO service_icons (service_id, variant, bytes, byte_size, width, height, etag) SELECT id, 'light', '\x89504e47'::bytea, 4, 1, 1, 'e' FROM services WHERE slug = 'immich'`,
		`UPDATE users SET theme_pref = 'dark', hidden_widgets = '{clock}'`,
	} {
		_, err := store.Pool().Exec(ctx, sql)
		require.NoError(t, err, sql)
	}
	_, err = store.CreateUser(ctx, "visitor@example.com", "$2a$04$visitor", "admin")
	require.NoError(t, err)
	_, err = store.CreateKid(ctx, "Maya", "blue")
	require.NoError(t, err)
	_, err = store.CreateInvite(ctx, []byte("0123456789abcdef0123456789abcdef"), "Pat", "user", demo.ID, time.Hour, 0)
	require.NoError(t, err)
	require.NoError(t, session.NewPgStore(store.Pool()).Bind(ctx, "visitor-session", demo.ID, session.AdultLifetime))
}

func TestResetDemo_LeavesAFreshBoot(t *testing.T) {
	store, ctx := emptyStore(t)
	bootDemo(t, ctx, store)
	fresh := snapshot(t, ctx, store)
	migrations := countOf(t, ctx, store, `SELECT count(*) FROM schema_migrations`)

	visit(t, ctx, store)
	require.NotEqual(t, fresh, snapshot(t, ctx, store), "the visit changed something")

	got, err := store.ResetDemo(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.False(t, got.Skipped)
	assert.Equal(t, storage.DemoSeed{Login: true, Board: true, Sections: 12, Apps: 52}, got.Seed)
	assert.Positive(t, got.Library)

	assert.Equal(t, fresh, snapshot(t, ctx, store), "after a reset the database is as a fresh boot left it")
	assert.Equal(t, migrations, countOf(t, ctx, store, `SELECT count(*) FROM schema_migrations`), "the migrations record is kept")
	assert.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users`))
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM sessions`), "everyone is signed out")
	requireDemoBoard(t, ctx, store)
}

// §10 — a table a later migration adds is wiped too: the reset lists the
// tables from the database.
func TestResetDemo_WipesEveryTable(t *testing.T) {
	store, ctx := emptyStore(t)
	bootDemo(t, ctx, store)
	_, err := store.Pool().Exec(ctx, `CREATE TABLE demo_reset_probe (x int); INSERT INTO demo_reset_probe VALUES (1)`)
	require.NoError(t, err)
	t.Cleanup(func() { _, _ = store.Pool().Exec(context.Background(), `DROP TABLE IF EXISTS demo_reset_probe`) })

	_, err = store.ResetDemo(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM demo_reset_probe`))
}

// AC-020 — a database whose first account isn't the demo account is a real
// household that set HOMEPAD_DEMO by mistake: nothing changes.
func TestResetDemo_SkipsANonDemoDatabase(t *testing.T) {
	for name, setup := range map[string]func(t *testing.T, ctx context.Context, store *storage.Store){
		"own first admin": func(t *testing.T, ctx context.Context, store *storage.Store) {
			_, err := store.CreateUser(ctx, "owner@example.com", "x", "admin")
			require.NoError(t, err)
			time.Sleep(5 * time.Millisecond) // a later created_at for the demo account
			_, err = store.CreateUser(ctx, demoEmail, demoHash, "admin")
			require.NoError(t, err)
		},
		"no demo account": func(t *testing.T, ctx context.Context, store *storage.Store) {
			_, err := store.CreateUser(ctx, "owner@example.com", "x", "admin")
			require.NoError(t, err)
		},
		"no account at all": func(t *testing.T, ctx context.Context, store *storage.Store) {
			_, err := store.Pool().Exec(ctx, `INSERT INTO services (slug, name, url) VALUES ('mine', 'Mine', 'https://example.com')`)
			require.NoError(t, err)
		},
	} {
		t.Run(name, func(t *testing.T) {
			store, ctx := emptyStore(t)
			setup(t, ctx, store)
			before := snapshot(t, ctx, store)
			got, err := store.ResetDemo(ctx, demoEmail, demoHash)
			require.NoError(t, err)
			assert.Equal(t, storage.DemoReset{Skipped: true}, got)
			assert.Equal(t, before, snapshot(t, ctx, store), "nothing changed")
		})
	}
}

// The demo email matches as sign-in does: case and spaces don't matter.
func TestResetDemo_EmailMatchIgnoresCase(t *testing.T) {
	store, ctx := emptyStore(t)
	bootDemo(t, ctx, store)
	got, err := store.ResetDemo(ctx, "  HomePad@GetHomepad.dev ", demoHash)
	require.NoError(t, err)
	assert.False(t, got.Skipped)
}

// AC-019 — a reset that fails part way changes nothing.
func TestResetDemo_FailureRollsBack(t *testing.T) {
	store, ctx := emptyStore(t)
	bootDemo(t, ctx, store)
	visit(t, ctx, store)
	before := snapshot(t, ctx, store)

	_, err := store.Pool().Exec(ctx, `
		CREATE FUNCTION demo_reset_fail() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'forced failure'; END $$;
		CREATE TRIGGER demo_reset_fail BEFORE INSERT ON categories FOR EACH ROW EXECUTE FUNCTION demo_reset_fail();`)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = store.Pool().Exec(context.Background(), `DROP TRIGGER IF EXISTS demo_reset_fail ON categories; DROP FUNCTION IF EXISTS demo_reset_fail()`)
	})

	_, err = store.ResetDemo(ctx, demoEmail, demoHash)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "forced failure")
	assert.Equal(t, before, snapshot(t, ctx, store), "the wipe was rolled back with the failed seed")
}
