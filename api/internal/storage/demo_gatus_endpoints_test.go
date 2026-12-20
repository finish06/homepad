package storage

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/finish06/homepad/api/internal/testsupport/reporoot"
)

// SPEC-demo-mode AC-025, §6.10 — deploy/demo/gatus-endpoints.json is the
// demo's Gatus checks: one per board app, in board order. The homelab Gatus
// copies it, and the demo's snapshot is made from those checks, so a tile
// with no check reads UNKNOWN on the demo. Needs no database.

// demoGatusEndpointsFile is outside the api module, under the repo root.
const demoGatusEndpointsFile = "deploy/demo/gatus-endpoints.json"

// demoGatusEndpoint is the check the list must hold for one board app.
func demoGatusEndpoint(e demoBoardEntry) map[string]any {
	return map[string]any{
		"name":       demoSlug(e.Name),
		"group":      "demo",
		"url":        e.URL,
		"interval":   "5m",
		"client":     map[string]any{"timeout": "10s"},
		"conditions": []any{"[CONNECTED] == true", "[STATUS] < 500"},
	}
}

// entryJSON prints an expected check ready to paste, with < left as is.
func entryJSON(w map[string]any) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("  ", "  ")
	_ = enc.Encode(w)
	return "  " + b.String()
}

func TestDemoGatusEndpointsMatchTheBoard(t *testing.T) {
	board, err := parseDemoBoard()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(reporoot.Dir(t), demoGatusEndpointsFile))
	if err != nil {
		t.Fatalf("read the endpoint list: %v", err)
	}
	var got []map[string]any
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("the endpoint list isn't a JSON array of objects: %v", err)
	}

	byName := map[string]map[string]any{}
	for _, ep := range got {
		name, _ := ep["name"].(string)
		byName[name] = ep
	}
	want := make([]map[string]any, 0, len(board))
	for _, e := range board {
		w := demoGatusEndpoint(e)
		want = append(want, w)
		g, ok := byName[w["name"].(string)]
		switch {
		case !ok:
			t.Errorf("%s has no check. Add this entry:\n%s", e.Name, entryJSON(w))
		case !reflect.DeepEqual(g, w):
			t.Errorf("%s: the check differs from the board. It should be:\n%s", e.Name, entryJSON(w))
		}
	}
	names := map[string]bool{}
	for _, w := range want {
		names[w["name"].(string)] = true
	}
	for _, ep := range got {
		if name, _ := ep["name"].(string); !names[name] {
			t.Errorf("the check %q has no board app", name)
		}
	}
	if !t.Failed() && !reflect.DeepEqual(got, want) {
		t.Errorf("the list has %d checks and the board %d apps, or they are in another order; keep them in board order", len(got), len(want))
	}
}

// The test above must catch a missing check, an extra one and a changed URL.
func TestDemoGatusEndpointsCheckCatchesDrift(t *testing.T) {
	board, err := parseDemoBoard()
	if err != nil {
		t.Fatal(err)
	}
	e := board[0]
	w := demoGatusEndpoint(e)
	if w["name"] != demoSlug(e.Name) || demoGatusKey(demoSlug(e.Name)) != "demo_"+w["name"].(string) {
		t.Fatalf("the check's group_name must be the tile's gatus_key: %v", w)
	}
	changed := demoGatusEndpoint(demoBoardEntry{Name: e.Name, URL: e.URL + "x"})
	if reflect.DeepEqual(w, changed) {
		t.Error("a changed URL must change the expected check")
	}
}
