package api_test

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// docs/api-reference.md lists every route with who may call it (#945). This
// compares its route tables with the real registration (allRoutes, the same
// list the route-coverage test uses): every route has exactly one row, no row
// names a route the API does not serve, the Access column matches the route's
// class, and the stated total is right.

// The Access column text for each route class, as the doc's legend defines it.
var accessForClass = map[string]string{
	"public":        "None",
	"catalog-free":  "Session, any role (kids too)",
	"kid-filtered":  "Session; a kid sees only allow-listed apps",
	"kid-forbidden": "Session, adults only (kid gets 403)",
	"admin-only":    "Admin",
	"catalog-write": "Admin (writes the shared catalog)",
}

// Routes whose handler does not apply its class's session rule, so the doc
// states what the handler really does. POST /api/logout is registered
// catalog-free (no kid filter) but never reads the session user: it answers
// 204 and clears the cookie whether or not anyone is signed in.
var accessOverride = map[string]string{
	"POST /api/logout": "None",
}

var docRouteRow = regexp.MustCompile("^\\| `((?:GET|POST|PUT|PATCH|DELETE) /[^`]*)` \\| ([^|]+) \\|")

func TestDocs_APIReferenceMatchesRegisteredRoutes(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "docs", "api-reference.md"))
	require.NoError(t, err)
	doc := string(raw)

	// Only the route tables count. Later sections (sign-in limits) also name
	// routes, and a row there must not stand in for a missing route row.
	tables := doc
	if i := strings.Index(doc, "\n## Sign-in limits"); i >= 0 {
		tables = doc[:i]
	}
	rows := map[string]string{}
	for _, line := range strings.Split(tables, "\n") {
		m := docRouteRow.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		assert.NotContains(t, rows, m[1], "docs/api-reference.md lists %q twice", m[1])
		rows[m[1]] = strings.TrimSpace(m[2])
	}

	registered := allRoutes(t)
	require.NotEmpty(t, registered)
	seen := map[string]bool{}
	for _, r := range registered {
		seen[r.Pattern] = true
		access, ok := rows[r.Pattern]
		if !assert.True(t, ok, "route %q is registered but has no row in docs/api-reference.md", r.Pattern) {
			continue
		}
		if want, ok := accessOverride[r.Pattern]; ok {
			assert.Equal(t, want, access, "docs/api-reference.md Access for %q (override)", r.Pattern)
			continue
		}
		want, known := accessForClass[r.Class]
		if assert.True(t, known, "route class %q has no Access text in this test; add it and to the doc's legend", r.Class) {
			assert.Equal(t, want, access, "docs/api-reference.md Access for %q (class %q)", r.Pattern, r.Class)
		}
	}
	for p := range rows {
		assert.True(t, seen[p], "docs/api-reference.md has a row for %q, which the API does not register", p)
	}
	assert.Contains(t, doc, "Total: "+strconv.Itoa(len(registered))+" routes.", "the stated total in docs/api-reference.md")
}
