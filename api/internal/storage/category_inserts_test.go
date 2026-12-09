package storage_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// SPEC-box-layout-fill AC-066 — the two width columns have defaults that are
// out of step on purpose (tiles_across 0, grid_width 6: read back as 4, so a
// box 18.17.0 makes after a rollback stays Half). So every insert the API
// makes names both columns. This finds each INSERT INTO categories in the
// API's Go code (tests aside) and checks it, so a new insert path can't rely
// on the defaults without failing here.
func TestEveryCategoryInsertNamesBothWidthColumns(t *testing.T) {
	insert := regexp.MustCompile(`(?is)INSERT\s+INTO\s+categories\s*\(([^)]*)\)`)
	found := 0
	err := filepath.WalkDir("../..", func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, m := range insert.FindAllStringSubmatch(string(b), -1) {
			found++
			cols := m[1]
			assert.Contains(t, cols, "tiles_across", "%s: %q names no tiles_across", path, m[0])
			assert.Contains(t, cols, "grid_width", "%s: %q names no grid_width", path, m[0])
		}
		return nil
	})
	require.NoError(t, err)
	assert.GreaterOrEqual(t, found, 3, "CreateCategory, the demo seed and the transfer import at least")
}

// AC-066 — the demo board's boxes read back as Auto.
func TestSeedDemo_BoxesAreAuto(t *testing.T) {
	store, ctx := emptyStore(t)
	_, err := store.SeedDemoIfNoUsers(ctx, demoEmail, demoHash)
	require.NoError(t, err)
	cats, err := store.ListCategories(ctx)
	require.NoError(t, err)
	require.NotEmpty(t, cats)
	for _, c := range cats {
		assert.Equal(t, 0, c.TilesAcross, "%s must be Auto", c.Name)
		assert.Equal(t, 12, c.GridWidth, "%s must hold Auto's span", c.Name)
	}
}
