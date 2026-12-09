package api_test

import (
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/testsupport"
)

// SPEC-box-layout-fill §5.3, §5.4 — a box's width setting is tiles across:
// 0 (Auto) or 1–6. grid_width (the span) is kept in step for 18.17.0.

type taCat struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	GridWidth   int    `json:"gridWidth"`
	TilesAcross *int   `json:"tilesAcross"`
}

func getTACats(t *testing.T, baseURL string) map[string]taCat {
	t.Helper()
	resp := doJSON(t, http.MethodGet, baseURL+"/api/categories", "admin-session", nil)
	defer resp.Body.Close()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	var payload struct {
		Categories []taCat `json:"categories"`
	}
	require.NoError(t, json.NewDecoder(resp.Body).Decode(&payload))
	out := map[string]taCat{}
	for _, c := range payload.Categories {
		out[c.ID] = c
	}
	return out
}

func patchCat(t *testing.T, baseURL, id string, body any) (int, string) {
	t.Helper()
	resp := doJSON(t, http.MethodPatch, baseURL+"/api/categories/"+id, "admin-session", body)
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

// AC-046, AC-049 — GET has both fields; a new box is Auto with span 12.
func TestTilesAcross_NewBoxIsAuto(t *testing.T) {
	s := testsupport.NewServer(t)
	defer s.Close()
	c := createCategory(t, s.URL, "admin-session", "Media")
	got := getTACats(t, s.URL)[c.ID]
	require.NotNil(t, got.TilesAcross, "tilesAcross must be on the wire")
	assert.Equal(t, 0, *got.TilesAcross)
	assert.Equal(t, 12, got.GridWidth)
}

// AC-047 — each value 0–6 is taken and writes the matching span.
func TestTilesAcross_PatchEachValueSetsBoth(t *testing.T) {
	s := testsupport.NewServer(t)
	defer s.Close()
	c := createCategory(t, s.URL, "admin-session", "Media")
	span := map[int]int{0: 12, 1: 3, 2: 3, 3: 4, 4: 6, 5: 12, 6: 12}
	for n := 0; n <= 6; n++ {
		code, body := patchCat(t, s.URL, c.ID, map[string]any{"tilesAcross": n})
		require.Equal(t, http.StatusOK, code, body)
		var view taCat
		require.NoError(t, json.Unmarshal([]byte(body), &view))
		require.NotNil(t, view.TilesAcross)
		assert.Equal(t, n, *view.TilesAcross, "PATCH reply for %d", n)
		got := getTACats(t, s.URL)[c.ID]
		assert.Equal(t, n, *got.TilesAcross, "tilesAcross %d persists", n)
		assert.Equal(t, span[n], got.GridWidth, "tilesAcross %d writes span %d", n, span[n])
	}
}

// AC-047 — anything that isn't an integer 0–6 is a 400 and changes nothing.
func TestTilesAcross_RejectsJunk(t *testing.T) {
	s := testsupport.NewServer(t)
	defer s.Close()
	c := createCategory(t, s.URL, "admin-session", "Media")
	code, _ := patchCat(t, s.URL, c.ID, map[string]any{"tilesAcross": 3})
	require.Equal(t, http.StatusOK, code)
	for _, bad := range []any{-1, 7, 12, 2.5, "3", true, nil} {
		code, body := patchCat(t, s.URL, c.ID, map[string]any{"tilesAcross": bad})
		if bad == nil {
			// {"tilesAcross": null} is the field left out: nothing to change.
			assert.Equal(t, http.StatusBadRequest, code, "null alone is no field: %s", body)
			continue
		}
		assert.Equal(t, http.StatusBadRequest, code, "%v must be refused", bad)
		assert.Contains(t, body, "tilesAcross must be 0 (Auto) or 1 to 6", "%v", bad)
	}
	got := getTACats(t, s.URL)[c.ID]
	assert.Equal(t, 3, *got.TilesAcross, "a refused value leaves the stored one")
	assert.Equal(t, 4, got.GridWidth)
}

// AC-048 — an 18.17.0 client sends only gridWidth: still a span, and the
// matching tiles_across is written. With both, tilesAcross wins.
func TestTilesAcross_GridWidthOnlyAndBoth(t *testing.T) {
	s := testsupport.NewServer(t)
	defer s.Close()
	c := createCategory(t, s.URL, "admin-session", "Media")
	for span, across := range map[int]int{3: 2, 4: 3, 6: 4, 12: 0} {
		code, body := patchCat(t, s.URL, c.ID, map[string]any{"gridWidth": span})
		require.Equal(t, http.StatusOK, code, body)
		got := getTACats(t, s.URL)[c.ID]
		assert.Equal(t, span, got.GridWidth)
		assert.Equal(t, across, *got.TilesAcross, "span %d reads as %d", span, across)
	}
	code, body := patchCat(t, s.URL, c.ID, map[string]any{"gridWidth": 4, "tilesAcross": 5})
	require.Equal(t, http.StatusOK, code, body)
	got := getTACats(t, s.URL)[c.ID]
	assert.Equal(t, 5, *got.TilesAcross, "tilesAcross wins")
	assert.Equal(t, 12, got.GridWidth, "and writes its own span")

	code, _ = patchCat(t, s.URL, c.ID, map[string]any{"gridWidth": 5, "tilesAcross": 2})
	assert.Equal(t, http.StatusBadRequest, code, "a gridWidth in the same body is still checked as a span")

	code, body = patchCat(t, s.URL, c.ID, map[string]any{"name": "Movies", "tilesAcross": 1})
	require.Equal(t, http.StatusOK, code, body)
	got = getTACats(t, s.URL)[c.ID]
	assert.Equal(t, "Movies", got.Name)
	assert.Equal(t, 1, *got.TilesAcross)
}

// §5.3 — an empty PATCH names what's required.
func TestTilesAcross_EmptyPatch(t *testing.T) {
	s := testsupport.NewServer(t)
	defer s.Close()
	c := createCategory(t, s.URL, "admin-session", "Media")
	code, body := patchCat(t, s.URL, c.ID, map[string]any{})
	assert.Equal(t, http.StatusBadRequest, code)
	assert.Contains(t, body, "name, gridWidth or tilesAcross is required")
}
