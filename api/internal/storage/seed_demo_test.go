package storage_test

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/storage"
)

// SPEC-demo-mode AC-004 to AC-006 — the demo boot seed: the shared login and
// the 52-app board, on an empty database only.

const (
	demoEmail = "homepad@gethomepad.dev"
	// demoHash is a bcrypt-shaped hash; the store never sees a password.
	demoHash = "$2a$04$demo.seed.test.hash.not.a.real.password.hash.value.xx"
)

var demoSections = []string{
	"Monitoring", "Dashboards", "Photos", "Media", "Documents", "Files",
	"Home Automation", "Networking", "Identity", "Productivity", "Development", "Backup",
}

// wipeAll empties every table the migrations made, so the test starts from
// a fresh database. It lists the tables as the reset does.
func wipeAll(t *testing.T, ctx context.Context, store *storage.Store) {
	t.Helper()
	rows, err := store.Pool().Query(ctx, `SELECT quote_ident(tablename) FROM pg_tables
		WHERE schemaname = current_schema() AND tablename <> 'schema_migrations'`)
	require.NoError(t, err)
	tables, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	require.NotEmpty(t, tables)
	_, err = store.Pool().Exec(ctx, `TRUNCATE `+strings.Join(tables, ", ")+` RESTART IDENTITY CASCADE`)
	require.NoError(t, err)
}

// emptyStore is a migrated store with every table empty, wiped again after
// the test so no demo row is left for the package's other tests.
func emptyStore(t *testing.T) (*storage.Store, context.Context) {
	t.Helper()
	store, ctx := openStore(t)
	wipeAll(t, ctx, store)
	t.Cleanup(func() { wipeAll(t, context.Background(), store) })
	return store, ctx
}

func countOf(t *testing.T, ctx context.Context, store *storage.Store, sql string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, store.Pool().QueryRow(ctx, sql, args...).Scan(&n))
	return n
}

type boardRow struct {
	Name        string `json:"name"`
	URL         string `json:"url"`
	Icon        string `json:"icon"`
	Description string `json:"description"`
	Category    string `json:"category"`
}

func readBoard(t *testing.T) []boardRow {
	t.Helper()
	b, err := os.ReadFile("seed/homepad_demo_board.json")
	require.NoError(t, err)
	var rows []boardRow
	require.NoError(t, json.Unmarshal(b, &rows))
	return rows
}

// requireDemoBoard checks the catalog is exactly the board: 12 sections in
// order, 52 apps with their fields, slugs and Gatus keys.
func requireDemoBoard(t *testing.T, ctx context.Context, store *storage.Store) {
	t.Helper()
	rows, err := store.Pool().Query(ctx, `SELECT name, sort_index FROM categories ORDER BY sort_index`)
	require.NoError(t, err)
	type cat struct {
		Name string
		Idx  int
	}
	cats, err := pgx.CollectRows(rows, pgx.RowToStructByPos[cat])
	require.NoError(t, err)
	require.Len(t, cats, 12)
	for i, c := range cats {
		assert.Equal(t, demoSections[i], c.Name)
		assert.Equal(t, i, c.Idx, "sort_index of %s", c.Name)
	}

	type app struct {
		Slug, Name, Description, URL, Icon, GatusKey, Category string
	}
	rows, err = store.Pool().Query(ctx, `SELECT s.slug, s.name, s.description, s.url, s.icon, COALESCE(s.gatus_key, ''), COALESCE(c.name, '')
		FROM services s LEFT JOIN categories c ON c.id = s.category_id`)
	require.NoError(t, err)
	apps, err := pgx.CollectRows(rows, pgx.RowToStructByPos[app])
	require.NoError(t, err)
	byName := map[string]app{}
	for _, a := range apps {
		byName[a.Name] = a
	}
	board := readBoard(t)
	require.Len(t, apps, 52)
	require.Len(t, board, 52)
	for _, e := range board {
		a, ok := byName[e.Name]
		if !assert.True(t, ok, "%s is on the board", e.Name) {
			continue
		}
		assert.Equal(t, e.URL, a.URL, e.Name)
		assert.Equal(t, e.Icon, a.Icon, e.Name)
		assert.Equal(t, e.Description, a.Description, e.Name)
		assert.Equal(t, e.Category, a.Category, e.Name)
		assert.Regexp(t, `^[a-z0-9]+(-[a-z0-9]+)*$`, a.Slug, e.Name)
		assert.Equal(t, "demo_"+a.Slug, a.GatusKey, e.Name)
	}
	assert.Equal(t, "file-browser", byName["File Browser"].Slug)
	assert.Equal(t, "uptime-kuma", byName["Uptime Kuma"].Slug)
}

func TestSeedDemo_EmptyDatabase(t *testing.T) {
	store, ctx := emptyStore(t)
	got, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.Equal(t, storage.DemoSeed{Login: true, Board: true, Sections: 12, Apps: 52}, got)

	require.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users`))
	u, err := store.UserByEmail(ctx, demoEmail)
	require.NoError(t, err)
	assert.Equal(t, "admin", u.Role)
	assert.Equal(t, "homepad", u.DisplayName)
	assert.Equal(t, demoHash, u.PasswordHash, "the store gets the hash as is")
	assert.Empty(t, storage.NormalizeHiddenWidgets(u.HiddenWidgets), "no widget hidden, so the health widget shows")
	assert.True(t, u.ShowUptimeDisplay, "the new-account default, as insertUser sets it")
	requireDemoBoard(t, ctx, store)
}

// AC-006 — once any user exists, the seed writes nothing.
func TestSeedDemo_IdempotentAndNeverOverUsers(t *testing.T) {
	store, ctx := emptyStore(t)
	_, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	again, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.Equal(t, storage.DemoSeed{}, again)
	assert.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users`))
	assert.Equal(t, 52, countOf(t, ctx, store, `SELECT count(*) FROM services`))

	// A household with its own first account: nothing is added.
	wipeAll(t, ctx, store)
	_, err = store.CreateUser(ctx, "owner@example.com", "x", "admin")
	require.NoError(t, err)
	got, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.Equal(t, storage.DemoSeed{}, got)
	assert.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users`))
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM users WHERE email = $1`, demoEmail))
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM services`))
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM categories`))

	// A kid is a user too.
	wipeAll(t, ctx, store)
	_, err = store.CreateKid(ctx, "Maya", "blue")
	require.NoError(t, err)
	got, err = store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.Equal(t, storage.DemoSeed{}, got)
}

// AC-005, D-3 — no users but a catalog: the login is made, the board isn't.
func TestSeedDemo_CatalogNotEmpty(t *testing.T) {
	for name, setup := range map[string]string{
		"a section": `INSERT INTO categories (name, sort_index) VALUES ('Mine', 0)`,
		"an app":    `INSERT INTO services (slug, name, url) VALUES ('mine', 'Mine', 'https://example.com')`,
	} {
		t.Run(name, func(t *testing.T) {
			store, ctx := emptyStore(t)
			_, err := store.Pool().Exec(ctx, setup)
			require.NoError(t, err)
			before := countOf(t, ctx, store, `SELECT (SELECT count(*) FROM services) + (SELECT count(*) FROM categories)`)

			got, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
			require.NoError(t, err)
			assert.Equal(t, storage.DemoSeed{Login: true}, got)
			assert.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users WHERE email = $1 AND role = 'admin'`, demoEmail))
			assert.Equal(t, before, countOf(t, ctx, store, `SELECT (SELECT count(*) FROM services) + (SELECT count(*) FROM categories)`),
				"the catalog is left as it was")
		})
	}
}

// AC-006 — two boots at once on an empty database: one account, one board.
func TestSeedDemo_TwoAtOnce(t *testing.T) {
	store, ctx := emptyStore(t)
	const n = 4
	results := make([]storage.DemoSeed, n)
	errs := make([]error, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			results[i], errs[i] = store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
		}(i)
	}
	close(start)
	wg.Wait()
	made := 0
	for i := 0; i < n; i++ {
		require.NoError(t, errs[i])
		if results[i].Login {
			made++
		}
	}
	assert.Equal(t, 1, made, "exactly one seed made the login")
	assert.Equal(t, 1, countOf(t, ctx, store, `SELECT count(*) FROM users`))
	requireDemoBoard(t, ctx, store)
}

// AC-004 — the seed runs after the library seed, as main runs them, and
// they don't touch each other's rows.
func TestSeedDemo_AfterLibrarySeed(t *testing.T) {
	store, ctx := emptyStore(t)
	lib, err := store.SeedLibraryIfEmpty(ctx)
	require.NoError(t, err)
	require.Positive(t, lib)
	got, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	assert.True(t, got.Board)
	assert.Equal(t, lib, countOf(t, ctx, store, `SELECT count(*) FROM library_apps`))
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM services WHERE source_library_id IS NOT NULL`))
}

// Code review on #787 — with no hash there is no login: the seed and the
// reset refuse rather than make an account nobody can sign in to.
func TestSeedDemo_RefusesAnEmptyHash(t *testing.T) {
	store, ctx := emptyStore(t)
	_, err := store.SeedDemoIfNoUsers(ctx, demoEmail, "")
	require.Error(t, err)
	assert.Zero(t, countOf(t, ctx, store, `SELECT count(*) FROM users`))

	_, err = store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	_, err = store.ResetDemo(ctx, demoEmail, "")
	require.Error(t, err)
	u, err := store.UserByEmail(ctx, demoEmail)
	require.NoError(t, err)
	assert.Equal(t, demoHash, u.PasswordHash, "nothing changed")
}
