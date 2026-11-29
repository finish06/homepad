package storage

import (
	"crypto/sha256"
	"encoding/hex"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// SPEC-demo-mode AC-007 — the demo board is the fork's file, unchanged, and
// holds only public sites. It ships in the standard image, so the same rules
// as the library seed apply. Needs no database.

// demoBoardSHA256 is the fork's homepad_demo_board.json at 51211c3.
const demoBoardSHA256 = "4bc904708fd0dc5e8c7ff534738cbfe412ffdb147b5689e18ee1aaed3f8cf2ba"

func TestDemoBoardIsTheForksFile(t *testing.T) {
	onDisk, err := os.ReadFile("seed/homepad_demo_board.json")
	if err != nil {
		t.Fatal(err)
	}
	for what, b := range map[string][]byte{"the file": onDisk, "the embedded copy": demoBoardJSON} {
		sum := sha256.Sum256(b)
		if got := hex.EncodeToString(sum[:]); got != demoBoardSHA256 {
			t.Errorf("%s has sha256 %s, want the fork's %s", what, got, demoBoardSHA256)
		}
	}
}

func TestDemoBoardIsPublic(t *testing.T) {
	entries, err := parseDemoBoard()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 52 {
		t.Errorf("the board has %d apps, want 52", len(entries))
	}
	if len(demoCategoryOrder) != 12 {
		t.Errorf("demoCategoryOrder has %d sections, want 12", len(demoCategoryOrder))
	}
	used := map[string]int{}
	slugs := map[string]string{}
	for _, e := range entries {
		if !slices.Contains(demoCategoryOrder, e.Category) {
			t.Errorf("%s: section %q is not in demoCategoryOrder", e.Name, e.Category)
		}
		used[e.Category]++
		s := demoSlug(e.Name)
		if s == "" {
			t.Errorf("%s: empty slug", e.Name)
		}
		if other, dup := slugs[s]; dup {
			t.Errorf("%s and %s share the slug %q", e.Name, other, s)
		}
		slugs[s] = e.Name
		if e.Description == "" {
			t.Errorf("%s: no description", e.Name)
		}
		checkPublicHTTPS(t, e.Name, "URL", e.URL)
		checkPublicHTTPS(t, e.Name, "icon", e.Icon)
	}
	for _, c := range demoCategoryOrder {
		if used[c] == 0 {
			t.Errorf("section %q has no apps", c)
		}
	}
}

func TestDemoSlug(t *testing.T) {
	for in, want := range map[string]string{
		"Grafana":          "grafana",
		"Uptime Kuma":      "uptime-kuma",
		"File Browser":     "file-browser",
		"  AdGuard  Home ": "adguard-home",
		"Paperless-ngx":    "paperless-ngx",
		"code-server!":     "code-server",
	} {
		if got := demoSlug(in); got != want {
			t.Errorf("demoSlug(%q) = %q, want %q", in, got, want)
		}
	}
}

// The fork's seed wrote its own INSERT INTO users, which broke the demo when
// migration 0016 added a NOT NULL column. Here the seed goes through
// insertUser, and this holds the tree to one adult insert and one kid
// insert, so a new column only has to be handled once. Needs no database.
func TestDemoSeedUsesTheOneAdultInsert(t *testing.T) {
	insert := regexp.MustCompile(`(?i)INSERT\s+INTO\s+users\b`)
	var found []string
	root := filepath.Join("..", "..")
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return err
		}
		if strings.Contains(filepath.ToSlash(p), "/testsupport/") {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if insert.Match(b) {
			rel, _ := filepath.Rel(root, p)
			found = append(found, filepath.ToSlash(rel))
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(found)
	want := []string{"internal/storage/accounts.go", "internal/storage/kids.go"}
	if !slices.Equal(found, want) {
		t.Errorf("INSERT INTO users is in %v, want only %v: adults go through insertUser", found, want)
	}
	src, err := os.ReadFile("seed_demo.go")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(src), "insertUser(ctx, tx,") {
		t.Error("the demo seed must make its account with insertUser")
	}
}
