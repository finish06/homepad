package storage

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

// SPEC-demo-mode §6.2, §6.6 — the public demo's login and board. Only demo
// mode (HOMEPAD_DEMO) calls anything here.

// demoBoardJSON is the demo's board: 52 public self-hosted apps in 12
// sections. It is the fork's file, copied unchanged (AC-007).
//
//go:embed seed/homepad_demo_board.json
var demoBoardJSON []byte

type demoBoardEntry struct {
	Name        string `json:"name"`
	URL         string `json:"url"`
	Icon        string `json:"icon"`
	Description string `json:"description"`
	Category    string `json:"category"`
}

// demoCategoryOrder is the order of the demo's sections, top to bottom.
var demoCategoryOrder = []string{
	"Monitoring", "Dashboards", "Photos", "Media", "Documents", "Files",
	"Home Automation", "Networking", "Identity", "Productivity", "Development", "Backup",
}

var demoSlugRe = regexp.MustCompile(`[^a-z0-9]+`)

// demoSlug is a board app's slug: its name in lower case, each run of other
// characters turned into "-".
func demoSlug(name string) string {
	return strings.Trim(demoSlugRe.ReplaceAllString(strings.ToLower(name), "-"), "-")
}

// demoGatusKey is the Gatus key of a board app's check: Gatus keys an
// endpoint "<group>_<name>", and deploy/demo/gatus-endpoints.json uses group
// "demo" and name = slug.
func demoGatusKey(slug string) string { return "demo_" + slug }

func parseDemoBoard() ([]demoBoardEntry, error) {
	var entries []demoBoardEntry
	if err := json.Unmarshal(demoBoardJSON, &entries); err != nil {
		return nil, fmt.Errorf("storage: parse demo board: %w", err)
	}
	return entries, nil
}

// errNoDemoHash: with no hash the demo account would have no login.
var errNoDemoHash = errors.New("storage: demo seed: no password hash")

// DemoSeed says what SeedDemoIfNoUsers made. The zero value is "nothing".
type DemoSeed struct {
	// Login: the demo account was made.
	Login bool
	// Board: the board was made too, with Sections sections and Apps apps.
	// It is skipped when the catalog wasn't empty.
	Board          bool
	Sections, Apps int
}

// SeedDemoIfNoUsers makes the demo login and the board on a database with no
// users (§6.2). The account is an admin named "homepad" with email and
// passwordHash, made by insertUser, the insert every adult goes through. The
// board is made only when there are no apps and no sections. It all runs in
// one transaction under the account lock, so two boots at once make one
// account, and a sign-up can't slip in first. Once any user exists it does
// nothing.
func (s *Store) SeedDemoIfNoUsers(ctx context.Context, email, passwordHash string) (DemoSeed, error) {
	if passwordHash == "" {
		return DemoSeed{}, errNoDemoHash
	}
	board, err := parseDemoBoard()
	if err != nil {
		return DemoSeed{}, err
	}
	var got DemoSeed
	err = s.withAccountLock(ctx, func(tx pgx.Tx) error {
		got, err = seedDemo(ctx, tx, board, email, passwordHash)
		return err
	})
	if err != nil {
		return DemoSeed{}, err
	}
	return got, nil
}

// seedDemo is SeedDemoIfNoUsers inside a transaction that holds the account
// lock.
func seedDemo(ctx context.Context, tx pgx.Tx, board []demoBoardEntry, email, passwordHash string) (DemoSeed, error) {
	var users int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&users); err != nil {
		return DemoSeed{}, fmt.Errorf("storage: demo seed: count users: %w", err)
	}
	if users > 0 {
		return DemoSeed{}, nil
	}
	if _, err := insertUser(ctx, tx, strings.TrimSpace(email), passwordHash, "admin", "homepad"); err != nil {
		return DemoSeed{}, fmt.Errorf("storage: demo seed: account: %w", err)
	}
	got := DemoSeed{Login: true}

	var catalog int
	if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM services) + (SELECT count(*) FROM categories)`).Scan(&catalog); err != nil {
		return DemoSeed{}, fmt.Errorf("storage: demo seed: count catalog: %w", err)
	}
	if catalog > 0 {
		return got, nil
	}
	section := make(map[string]string, len(demoCategoryOrder))
	for i, name := range demoCategoryOrder {
		var id string
		if err := tx.QueryRow(ctx, `INSERT INTO categories (name, sort_index, tiles_across, grid_width) VALUES ($1, $2, 0, 12) RETURNING id`,
			name, i).Scan(&id); err != nil {
			return DemoSeed{}, fmt.Errorf("storage: demo seed: section %q: %w", name, err)
		}
		section[name] = id
	}
	for _, e := range board {
		var cat any
		if id, ok := section[e.Category]; ok {
			cat = id
		}
		slug := demoSlug(e.Name)
		if _, err := tx.Exec(ctx,
			`INSERT INTO services (slug, name, description, url, icon, category_id, gatus_key)
			 VALUES ($1, $2, $3, $4, $5, $6::uuid, $7)`,
			slug, e.Name, e.Description, e.URL, e.Icon, cat, demoGatusKey(slug)); err != nil {
			return DemoSeed{}, fmt.Errorf("storage: demo seed: app %q: %w", e.Name, err)
		}
	}
	got.Board, got.Sections, got.Apps = true, len(demoCategoryOrder), len(board)
	return got, nil
}

// DemoReset says what ResetDemo did.
type DemoReset struct {
	// Skipped: the first account isn't the demo account, so nothing changed.
	Skipped bool
	// Library is how many App Library offers the library seed made.
	Library int
	Seed    DemoSeed
}

// ResetDemo wipes the demo database and seeds it again (§6.6), in one
// transaction:
//
//  1. The oldest account must be the demo account (email matched as sign-in
//     matches it). If not, it is a real household that set HOMEPAD_DEMO by
//     mistake, and nothing changes (Skipped).
//  2. Every table in the schema except schema_migrations is truncated. The
//     list comes from the database, so a table a later migration adds is
//     wiped too.
//  3. The library seed and the demo seed run.
//
// It holds the migrate, import and account locks, in that order, from the
// start to the commit. No request sees the empty tables, a restore can't
// interleave, and a sign-up waits until the demo account is back, so it can't
// become the first admin. Any error rolls everything back.
func (s *Store) ResetDemo(ctx context.Context, email, passwordHash string) (DemoReset, error) {
	if passwordHash == "" {
		return DemoReset{}, errNoDemoHash
	}
	board, err := parseDemoBoard()
	if err != nil {
		return DemoReset{}, err
	}
	lib, err := parseSeed()
	if err != nil {
		return DemoReset{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return DemoReset{}, err
	}
	defer tx.Rollback(ctx)
	for _, key := range []int64{migrateLockKey, importLockKey, accountsLockKey} {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, key); err != nil {
			return DemoReset{}, fmt.Errorf("storage: demo reset: lock: %w", err)
		}
	}

	var first string
	err = tx.QueryRow(ctx, `SELECT COALESCE(email, '') FROM users ORDER BY created_at, id LIMIT 1`).Scan(&first)
	if errors.Is(err, pgx.ErrNoRows) {
		return DemoReset{Skipped: true}, nil
	}
	if err != nil {
		return DemoReset{}, fmt.Errorf("storage: demo reset: first account: %w", err)
	}
	if !strings.EqualFold(strings.TrimSpace(first), strings.TrimSpace(email)) {
		return DemoReset{Skipped: true}, nil
	}

	tables, err := demoTables(ctx, tx)
	if err != nil {
		return DemoReset{}, err
	}
	if _, err := tx.Exec(ctx, `TRUNCATE `+tables+` RESTART IDENTITY CASCADE`); err != nil {
		return DemoReset{}, fmt.Errorf("storage: demo reset: wipe: %w", err)
	}
	var got DemoReset
	if got.Library, err = seedLibrary(ctx, tx, lib); err != nil {
		return DemoReset{}, err
	}
	if got.Seed, err = seedDemo(ctx, tx, board, email, passwordHash); err != nil {
		return DemoReset{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return DemoReset{}, err
	}
	return got, nil
}

// demoTables is every table in the current schema except schema_migrations,
// quoted and comma-separated, for TRUNCATE.
func demoTables(ctx context.Context, q interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}) (string, error) {
	rows, err := q.Query(ctx, `SELECT quote_ident(tablename) FROM pg_tables
		WHERE schemaname = current_schema() AND tablename <> 'schema_migrations' ORDER BY tablename`)
	if err != nil {
		return "", fmt.Errorf("storage: demo reset: list tables: %w", err)
	}
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return "", fmt.Errorf("storage: demo reset: list tables: %w", err)
	}
	if len(names) == 0 {
		return "", errors.New("storage: demo reset: no tables to wipe")
	}
	return strings.Join(names, ", "), nil
}
