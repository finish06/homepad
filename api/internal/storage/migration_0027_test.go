package storage_test

import (
	"os"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/storage"
)

// SPEC-box-layout-fill §5.2 — migration 0027_tiles_across. It adds
// categories.tiles_across (0 = Auto, 1–6) and maps every span once:
// 3 → 2, 4 → 3, 6 → 4, 12 → 0. grid_width is left as it was.

const mig0027 = "0027_tiles_across.up.sql"

// AC-050 — the column, the mapping, and a second run that changes nothing.
func TestMigration0027_MapsSpansOnce(t *testing.T) {
	ctx, conn, store := freshStore(t, "homepad_mig0027_map_test")
	_, err := store.MigrateReport(ctx)
	require.NoError(t, err)
	// Back to what 18.17.0 leaves behind: no column, no record.
	_, err = conn.Exec(ctx, `ALTER TABLE categories DROP CONSTRAINT categories_tiles_across_check;
		ALTER TABLE categories DROP COLUMN tiles_across;
		DELETE FROM schema_migrations WHERE name = '`+mig0027+`'`)
	require.NoError(t, err)
	for i, span := range []int{3, 4, 6, 12} {
		_, err := conn.Exec(ctx, `INSERT INTO categories (name, sort_index, grid_width) VALUES ($1, $2, $3)`,
			[]string{"quarter", "third", "half", "full"}[i], i, span)
		require.NoError(t, err)
	}
	rep, err := store.MigrateReport(ctx)
	require.NoError(t, err)
	assert.Equal(t, []string{mig0027}, rep.Applied)
	assert.Contains(t, embeddedMigrations(t), mig0027)

	assert.Equal(t, []string{"integer|NO|0"}, rowsOf(t, ctx, conn, `SELECT data_type, is_nullable, column_default
		FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'tiles_across'`))
	want := []string{"full|12|0", "half|6|4", "quarter|3|2", "third|4|3"}
	assert.Equal(t, want, rowsOf(t, ctx, conn, `SELECT name, grid_width, tiles_across FROM categories`))

	// A later change, then a forgotten record: the re-run must not remap it.
	_, err = conn.Exec(ctx, `UPDATE categories SET tiles_across = 5, grid_width = 12 WHERE name = 'half'`)
	require.NoError(t, err)
	rerunMigration(t, ctx, store, mig0027)
	assert.Equal(t, []string{"full|12|0", "half|12|5", "quarter|3|2", "third|4|3"},
		rowsOf(t, ctx, conn, `SELECT name, grid_width, tiles_across FROM categories`))

	// The CHECK holds 0–6; grid_width's own CHECK is untouched.
	_, err = conn.Exec(ctx, `INSERT INTO categories (name, sort_index, tiles_across, grid_width) VALUES ('bad', 9, 7, 12)`)
	assert.Error(t, err, "tiles_across 7 must be refused")
	_, err = conn.Exec(ctx, `INSERT INTO categories (name, sort_index, tiles_across, grid_width) VALUES ('bad2', 9, -1, 12)`)
	assert.Error(t, err, "tiles_across -1 must be refused")
	_, err = conn.Exec(ctx, `INSERT INTO categories (name, sort_index, tiles_across, grid_width) VALUES ('bad3', 9, 2, 5)`)
	assert.Error(t, err, "the span CHECK still refuses 5")
}

// AC-050 — the down file drops the column and deletes its own record, so the
// next boot adds the column back (and maps again from the spans).
func TestMigration0027_DownDropsTheColumnAndItsRecord(t *testing.T) {
	ctx, conn, store := freshStore(t, "homepad_mig0027_down_test")
	_, err := store.MigrateReport(ctx)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `INSERT INTO categories (name, sort_index, grid_width, tiles_across) VALUES ('m', 0, 4, 3)`)
	require.NoError(t, err)

	down, err := os.ReadFile("../../migrations/0027_tiles_across.down.sql")
	require.NoError(t, err)
	_, err = conn.Exec(ctx, string(down))
	require.NoError(t, err)
	assert.False(t, columnExists(t, ctx, conn, "categories", "tiles_across"))
	assert.True(t, columnExists(t, ctx, conn, "categories", "grid_width"))
	assert.NotContains(t, recordedMigrations(t, ctx, conn), mig0027, "the down deletes its own record")
	_, err = conn.Exec(ctx, string(down))
	require.NoError(t, err, "IF EXISTS: a second run is harmless")

	rep, err := store.MigrateReport(ctx)
	require.NoError(t, err)
	assert.Equal(t, []string{mig0027}, rep.Applied, "the next boot runs 0027 again")
	assert.Equal(t, []string{"m|4|3"}, rowsOf(t, ctx, conn, `SELECT name, grid_width, tiles_across FROM categories`))
}

// AC-051, §5.6 — 18.17.0 runs on a migrated database. Its three category
// statements (copied from 18.17.0's storage/categories.go) work, its
// constraints hold, and the new code then reads what it wrote: grid_width
// wins when the two columns disagree.
func TestMigration0027_OldStatementsThenForwardAgain(t *testing.T) {
	ctx, conn, store := freshStore(t, "homepad_mig0027_rollback_test")
	_, err := store.MigrateReport(ctx)
	require.NoError(t, err)

	created, err := store.CreateCategory(ctx, "New") // 18.18.0: Auto
	require.NoError(t, err)
	require.Equal(t, 0, created.TilesAcross)
	quarter, err := store.CreateCategory(ctx, "Quarter")
	require.NoError(t, err)
	_, err = store.SetCategoryTilesAcross(ctx, quarter.ID, 2)
	require.NoError(t, err)

	// 18.17.0's statements, verbatim.
	var oldID string
	var oldWidth int
	require.NoError(t, conn.QueryRow(ctx, `INSERT INTO categories (name, sort_index)
		 VALUES ($1, COALESCE((SELECT max(sort_index) + 1 FROM categories), 0))
		 RETURNING id, grid_width`, "Made by 18.17.0").Scan(&oldID, &oldWidth))
	assert.Equal(t, 6, oldWidth, "18.17.0 still gets its half-width default")
	_, err = conn.Exec(ctx, `UPDATE categories SET grid_width = $2 WHERE id = $1
		 RETURNING id, name, sort_index, grid_width`, created.ID, 6)
	require.NoError(t, err)
	rows, err := conn.Query(ctx, `SELECT id, name, sort_index, grid_width FROM categories ORDER BY sort_index, name`)
	require.NoError(t, err)
	rows.Close()
	require.NoError(t, rows.Err())

	// Forward again: every box 18.17.0 created or changed reads from grid_width.
	cats, err := store.ListCategories(ctx)
	require.NoError(t, err)
	got := map[string]int{}
	for _, c := range cats {
		got[c.Name] = c.TilesAcross
	}
	assert.Equal(t, map[string]int{"New": 4, "Quarter": 2, "Made by 18.17.0": 4}, got)
}

// §5.4 — the two maps. Each span maps to a value that maps back to it.
func TestWidthMaps(t *testing.T) {
	for span, across := range map[int]int{3: 2, 4: 3, 6: 4, 12: 0} {
		assert.Equal(t, across, storage.AcrossOfSpan(span), "span %d", span)
		assert.Equal(t, span, storage.SpanOf(across), "round trip %d", span)
	}
	for across, span := range map[int]int{0: 12, 1: 3, 2: 3, 3: 4, 4: 6, 5: 12, 6: 12} {
		assert.Equal(t, span, storage.SpanOf(across), "across %d", across)
	}
	assert.Equal(t, 0, storage.AcrossOfSpan(5), "an unknown span reads as Auto")
	// The in-step rule.
	assert.Equal(t, 5, storage.EffectiveAcross(5, 12), "in step: tiles_across")
	assert.Equal(t, 1, storage.EffectiveAcross(1, 3), "in step: tiles_across")
	assert.Equal(t, 4, storage.EffectiveAcross(0, 6), "out of step: grid_width wins")
	assert.Equal(t, 2, storage.EffectiveAcross(4, 3), "out of step: grid_width wins")
}
