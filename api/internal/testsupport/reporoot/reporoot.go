// Package reporoot finds the homepad repository root for tests that read
// files outside the api Go module (docs/, compose files, deploy/).
//
// A checkout that holds only api/ (the API image's build context, say) has no
// such files, and such a test skips with a message saying why. In the full
// repo it never skips: a file it needs that is missing there fails the test,
// so deleting a checked doc can't turn its check off (#947).
package reporoot

import (
	"os"
	"path/filepath"
	"testing"
)

// Dir returns the repo root: the directory that holds this module as api/
// beside the web app's package.json. Outside the full repo it skips t.
func Dir(t testing.TB) string {
	t.Helper()
	mod, ok := moduleDir()
	if !ok {
		t.Fatalf("reporoot: no go.mod above the test's directory")
	}
	root := filepath.Dir(mod)
	if !isFullRepo(root, mod) {
		t.Skipf("skipped: this checkout holds only the api module (no package.json and api/ in %s), "+
			"and this test reads files outside it. Run it from the full homepad repo.", root)
	}
	return root
}

// moduleDir walks up from the working directory (a test runs in its
// package's directory) to the directory holding go.mod.
func moduleDir() (string, bool) {
	dir, err := os.Getwd()
	if err != nil {
		return "", false
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir, true
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", false
		}
		dir = parent
	}
}

func isFullRepo(root, mod string) bool {
	if _, err := os.Stat(filepath.Join(root, "package.json")); err != nil {
		return false
	}
	here, err := os.Stat(mod)
	if err != nil {
		return false
	}
	there, err := os.Stat(filepath.Join(root, "api"))
	return err == nil && os.SameFile(here, there)
}
