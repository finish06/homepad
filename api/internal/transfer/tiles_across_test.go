package transfer_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/storage"
	"github.com/finish06/homepad/api/internal/testsupport/schemacheck"
	"github.com/finish06/homepad/api/internal/transfer"
)

// SPEC-box-layout-fill §5.7, AC-054 — a section carries tilesAcross beside
// gridWidth. schemaVersion stays 2: the field is optional in a v2 file.

func ip(n int) *transfer.Across { return &transfer.Across{N: n} }

func stateWithSections(secs ...storage.TransferSection) *storage.TransferState {
	st := freshState()
	st.Sections = secs
	return st
}

// Export writes both, in step, and still matches the v2 schema.
func TestTilesAcross_ExportWritesBoth(t *testing.T) {
	st := stateWithSections(
		storage.TransferSection{ID: "a", Name: "Media", SortIndex: 0, GridWidth: 3, TilesAcross: 2},
		storage.TransferSection{ID: "b", Name: "Tools", SortIndex: 1, GridWidth: 12, TilesAcross: 5},
	)
	f := transfer.BuildFile(st, false, "18.18.0", time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC))
	assert.Equal(t, []transfer.Section{
		{Name: "Media", GridWidth: 3, TilesAcross: ip(2)},
		{Name: "Tools", GridWidth: 12, TilesAcross: ip(5)},
	}, f.Sections)
	out := transfer.Encode(f)
	assert.Contains(t, string(out), `"tilesAcross": 5`)
	assert.Empty(t, schemacheck.Validate(schemaBytes(t), out))
	d, derr := transfer.DecodeBackup(out)
	require.Nil(t, derr)
	assert.Equal(t, 0, d.UnknownFields, "tilesAcross is a known key")
}

// An 18.18.0 file: tilesAcross is used and gridWidth derived from it; the
// preview names tilesAcross; an invalid value skips the section.
func TestTilesAcross_RestoreNewFile(t *testing.T) {
	st := stateWithSections(storage.TransferSection{ID: "m", Name: "Media", SortIndex: 0, GridWidth: 3, TilesAcross: 2})
	f := transfer.BuildFile(freshState(), false, "18.18.0", time.Now())
	f.Sections = []transfer.Section{
		{Name: "Media", GridWidth: 3, TilesAcross: ip(5)},
		{Name: "New", GridWidth: 6, TilesAcross: ip(1)},
		{Name: "Bad", GridWidth: 6, TilesAcross: ip(9)},
	}
	p := restorePlan(t, st, decodeFile(t, f), transfer.ModeMerge)
	media := item(t, p, transfer.KindSection, "Media")
	assert.Equal(t, transfer.ActionUpdate, media.Action)
	assert.Equal(t, []string{"tilesAcross"}, media.Fields)
	assert.Equal(t, transfer.ActionSkip, item(t, p, transfer.KindSection, "Bad").Action)
	assert.Equal(t, transfer.ReasonInvalidItem, item(t, p, transfer.KindSection, "Bad").Reason)

	after := apply(t, newMem(st), p)
	got := map[string][2]int{}
	for _, s := range after.Sections {
		got[s.Name] = [2]int{s.TilesAcross, s.GridWidth}
	}
	assert.Equal(t, map[string][2]int{"Media": {5, 12}, "New": {1, 3}}, got)
}

// An 18.17.0 file (gridWidth only): spans map to tiles across; a matched
// section whose span maps to its value is unchanged.
func TestTilesAcross_RestoreOldFile(t *testing.T) {
	st := stateWithSections(storage.TransferSection{ID: "m", Name: "Media", SortIndex: 0, GridWidth: 3, TilesAcross: 2})
	raw := `{"format":"homepad-backup","schemaVersion":2,"exportedAt":"2026-12-01T00:00:00Z","homepadVersion":"18.17.0",
	  "includesPeople":false,"settings":{"showUptimeDisplay":true,"statusDegradedMs":null},
	  "sections":[{"name":"Media","gridWidth":3},{"name":"Half","gridWidth":6},{"name":"Full","gridWidth":12},{"name":"Bad","gridWidth":5}],
	  "apps":[],"library":[]}`
	d, derr := transfer.DecodeBackup([]byte(raw))
	require.Nil(t, derr)
	p := restorePlan(t, st, d, transfer.ModeMerge)
	assert.Equal(t, transfer.ActionUnchanged, item(t, p, transfer.KindSection, "Media").Action)
	assert.Equal(t, transfer.ReasonInvalidItem, item(t, p, transfer.KindSection, "Bad").Reason)
	after := apply(t, newMem(st), p)
	got := map[string][2]int{}
	for _, s := range after.Sections {
		got[s.Name] = [2]int{s.TilesAcross, s.GridWidth}
	}
	assert.Equal(t, map[string][2]int{"Media": {2, 3}, "Half": {4, 6}, "Full": {0, 12}}, got)
}

// Homepage import creates Auto sections.
func TestTilesAcross_HomepageImportIsAuto(t *testing.T) {
	p := importPlan(t, freshState(), svc("- Media:\n    - A:\n        href: https://a.example.com\n"), nil)
	after := apply(t, newMem(freshState()), p)
	require.Len(t, after.Sections, 1)
	assert.Equal(t, 0, after.Sections[0].TilesAcross)
	assert.Equal(t, 12, after.Sections[0].GridWidth)
}

// The section shape on the wire: name, gridWidth, tilesAcross.
func TestTilesAcross_SectionJSONOrder(t *testing.T) {
	b, err := json.Marshal(transfer.Section{Name: "M", GridWidth: 4, TilesAcross: ip(3)})
	require.NoError(t, err)
	assert.Equal(t, `{"name":"M","gridWidth":4,"tilesAcross":3}`, string(b))
}

// A tilesAcross that isn't an integer (2.5, "3") skips that section alone;
// the rest of the file still restores (§5.7).
func TestTilesAcross_NonIntegerSkipsOnlyThatSection(t *testing.T) {
	raw := `{"format":"homepad-backup","schemaVersion":2,"exportedAt":"2026-12-08T00:00:00Z","homepadVersion":"18.18.0",
	  "includesPeople":false,"settings":{"showUptimeDisplay":true,"statusDegradedMs":null},
	  "sections":[{"name":"Frac","gridWidth":6,"tilesAcross":2.5},{"name":"Str","gridWidth":6,"tilesAcross":"3"},{"name":"Ok","gridWidth":6,"tilesAcross":3}],
	  "apps":[],"library":[]}`
	d, derr := transfer.DecodeBackup([]byte(raw))
	require.Nil(t, derr)
	p := restorePlan(t, freshState(), d, transfer.ModeMerge)
	assert.Equal(t, transfer.ReasonInvalidItem, item(t, p, transfer.KindSection, "Frac").Reason)
	assert.Equal(t, transfer.ReasonInvalidItem, item(t, p, transfer.KindSection, "Str").Reason)
	assert.Equal(t, transfer.ActionCreate, item(t, p, transfer.KindSection, "Ok").Action)
}
