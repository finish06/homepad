package api_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/finish06/homepad/api/internal/testsupport/reporoot"
)

// docs/api-reference.md lists every route with who may call it (#945). This
// compares it with the real registration, both ways (#947):
//
//   - Rows: every registered route (allRoutes, the list the route-coverage
//     test uses) has exactly one row in a route table, and no row names a
//     route the API does not serve. A route table is any table whose header
//     is routeTableHeader, wherever it sits, so renaming a heading can't turn
//     the sign-in limits table into route rows or hide a route table.
//   - Access: the doc's "How access works" legend names each route class once,
//     as "- **<Access text>** (`<class>`): ...", and every route's Access cell
//     is its class's text from that legend. The legend is read from the doc,
//     not copied here.
//   - Handler: the cell names the function server.go registers for the route
//     (read from its router.handle calls) and the file that declares it.
//   - Demo mode: "Off in demo mode." marks exactly the routes server.go wraps
//     in notInDemo, and "Refused (403) ... in demo mode." exactly the routes
//     whose handler calls refuseDemo. The intro's count of those is right.
//   - The stated total is right.

const routeTableHeader = "| Method and path | Access | Handler | What it does |"

var (
	docRouteCell   = regexp.MustCompile("^`((?:GET|POST|PUT|PATCH|DELETE) /[^`]*)`$")
	docHandlerCell = regexp.MustCompile("^`([A-Za-z0-9_]+\\.go)`: `([A-Za-z0-9_]+)`$")
	docLegendLine  = regexp.MustCompile("^- \\*\\*(.+?)\\*\\* \\(`([a-z-]+)`\\): ")
	docTableRule   = regexp.MustCompile(`^\|(\s*:?-{3,}:?\s*\|)+\s*$`)
	docRefusedNote = regexp.MustCompile(`Refused \(403\) [^.]* in demo mode\.`)
	docRefusedLead = regexp.MustCompile(`(?m)\b([A-Z][a-z]+) account routes stay on but refuse`)
)

const docOffNote = "Off in demo mode."

type docRouteRow struct {
	line                      int
	access, handler, whatItIs string
}

// docCells splits a table row into its cells. A | inside a code span or
// escaped as \| does not split, the same rule the docs site's sync uses.
func docCells(line string) []string {
	inner := strings.TrimSpace(line)
	inner = strings.TrimPrefix(inner, "|")
	inner = strings.TrimSuffix(inner, "|")
	var cells []string
	var cur strings.Builder
	code := false
	for i := 0; i < len(inner); i++ {
		ch := inner[i]
		if ch == '`' {
			code = !code
		}
		if ch == '|' && !code && (i == 0 || inner[i-1] != '\\') {
			cells = append(cells, strings.TrimSpace(cur.String()))
			cur.Reset()
			continue
		}
		cur.WriteByte(ch)
	}
	return append(cells, strings.TrimSpace(cur.String()))
}

// docRouteRows reads every route table in the doc, keyed by "METHOD /path".
func docRouteRows(t *testing.T, doc string) map[string]docRouteRow {
	t.Helper()
	lines := strings.Split(doc, "\n")
	rows := map[string]docRouteRow{}
	tables := 0
	for i := 0; i+1 < len(lines); i++ {
		if !strings.HasPrefix(lines[i], "|") || !docTableRule.MatchString(lines[i+1]) {
			continue
		}
		header := "| " + strings.Join(docCells(lines[i]), " | ") + " |"
		isRoutes := header == routeTableHeader
		if isRoutes {
			tables++
		}
		j := i + 2
		for ; j < len(lines) && strings.HasPrefix(lines[j], "|"); j++ {
			if !isRoutes {
				continue
			}
			cells := docCells(lines[j])
			if !assert.Len(t, cells, 4, "docs/api-reference.md:%d: a route row needs 4 cells", j+1) {
				continue
			}
			m := docRouteCell.FindStringSubmatch(cells[0])
			if !assert.NotNil(t, m, "docs/api-reference.md:%d: %q is not a `METHOD /path` cell", j+1, cells[0]) {
				continue
			}
			assert.NotContains(t, rows, m[1], "docs/api-reference.md lists %q twice", m[1])
			rows[m[1]] = docRouteRow{line: j + 1, access: cells[1], handler: cells[2], whatItIs: cells[3]}
		}
		i = j - 1
	}
	require.NotZero(t, tables, "docs/api-reference.md has no table with the header %q", routeTableHeader)
	return rows
}

// docLegend reads the "How access works" legend: class -> Access text.
func docLegend(t *testing.T, doc string) map[string]string {
	t.Helper()
	legend := map[string]string{}
	texts := map[string]string{}
	for _, line := range strings.Split(doc, "\n") {
		m := docLegendLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		text, class := m[1], m[2]
		assert.NotContains(t, legend, class, "the legend in docs/api-reference.md names class %q twice", class)
		if other, dup := texts[text]; dup {
			t.Errorf("the legend in docs/api-reference.md gives %q to both %q and %q", text, other, class)
		}
		legend[class], texts[text] = text, class
	}
	require.NotEmpty(t, legend, "docs/api-reference.md has no legend lines like \"- **None** (`public`): ...\"")
	return legend
}

// sourceRoute is what server.go registers for one route.
type sourceRoute struct {
	handler   string // the function that answers, e.g. handleLogout
	file      string // the file that declares it, e.g. auth.go
	notInDemo bool   // wrapped in notInDemo
}

// sourceRoutes reads package api's source: each router.handle call in
// server.go's routes, the handler it wraps, and the routes refuseDemo names.
func sourceRoutes(t *testing.T) (map[string]sourceRoute, map[string]bool) {
	t.Helper()
	files, err := filepath.Glob("*.go")
	require.NoError(t, err)
	fset := token.NewFileSet()
	parsed := map[string]*ast.File{}
	consts := map[string]string{}
	declaredIn := map[string][]string{}
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		src, err := os.ReadFile(f)
		require.NoError(t, err)
		file, err := parser.ParseFile(fset, f, src, 0)
		require.NoError(t, err)
		parsed[f] = file
		for _, decl := range file.Decls {
			switch d := decl.(type) {
			case *ast.FuncDecl:
				declaredIn[d.Name.Name] = append(declaredIn[d.Name.Name], f)
			case *ast.GenDecl:
				if d.Tok != token.CONST {
					continue
				}
				for _, spec := range d.Specs {
					vs := spec.(*ast.ValueSpec)
					for i, name := range vs.Names {
						if i < len(vs.Values) {
							if lit, ok := vs.Values[i].(*ast.BasicLit); ok && lit.Kind == token.STRING {
								consts[name.Name], _ = strconv.Unquote(lit.Value)
							}
						}
					}
				}
			}
		}
	}
	str := func(e ast.Expr) string {
		switch v := e.(type) {
		case *ast.BasicLit:
			if s, err := strconv.Unquote(v.Value); err == nil {
				return s
			}
		case *ast.Ident:
			if s, ok := consts[v.Name]; ok {
				return s
			}
		}
		t.Fatalf("%s: can't read a route pattern from %s", fset.Position(e.Pos()), exprString(e))
		return ""
	}

	routes := map[string]sourceRoute{}
	refused := map[string]bool{}
	for name, file := range parsed {
		for _, decl := range file.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				call, ok := n.(*ast.CallExpr)
				if !ok {
					return true
				}
				if id, ok := call.Fun.(*ast.Ident); ok && id.Name == "refuseDemo" {
					require.GreaterOrEqual(t, len(call.Args), 2, "%s: refuseDemo call", fset.Position(call.Pos()))
					refused[str(call.Args[1])] = true
					return true
				}
				sel, ok := call.Fun.(*ast.SelectorExpr)
				if !ok || sel.Sel.Name != "handle" || exprString(sel.X) != "rt" || len(call.Args) != 3 {
					return true
				}
				require.Equal(t, "server.go", name, "%s: routes are registered in server.go", fset.Position(call.Pos()))
				pattern := str(call.Args[0])
				var r sourceRoute
				var handlers []string
				ast.Inspect(call.Args[2], func(n ast.Node) bool {
					id, ok := n.(*ast.Ident)
					if !ok {
						return true
					}
					if id.Name == "notInDemo" {
						r.notInDemo = true
					}
					if strings.HasPrefix(id.Name, "handle") && len(declaredIn[id.Name]) > 0 {
						handlers = append(handlers, id.Name)
					}
					return true
				})
				if !assert.Len(t, handlers, 1, "%s: %s should wrap exactly one handle* function", fset.Position(call.Pos()), pattern) {
					return true
				}
				r.handler = handlers[0]
				if assert.Len(t, declaredIn[r.handler], 1, "%s is declared in more than one file", r.handler) {
					r.file = declaredIn[r.handler][0]
				}
				assert.NotContains(t, routes, pattern, "server.go registers %q twice", pattern)
				routes[pattern] = r
				return true
			})
		}
	}
	return routes, refused
}

var numberWords = map[string]int{"One": 1, "Two": 2, "Three": 3, "Four": 4, "Five": 5, "Six": 6, "Seven": 7, "Eight": 8, "Nine": 9, "Ten": 10}

func TestDocs_APIReferenceMatchesRegisteredRoutes(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join(reporoot.Dir(t), "docs", "api-reference.md"))
	require.NoError(t, err, "docs/api-reference.md is missing from the repo")
	doc := string(raw)

	rows := docRouteRows(t, doc)
	legend := docLegend(t, doc)
	source, refused := sourceRoutes(t)

	registered := allRoutes(t)
	require.NotEmpty(t, registered)
	seen := map[string]bool{}
	classes := map[string]bool{}
	for _, r := range registered {
		seen[r.Pattern] = true
		classes[r.Class] = true
		row, ok := rows[r.Pattern]
		if !assert.True(t, ok, "route %q is registered but has no row in docs/api-reference.md", r.Pattern) {
			continue
		}
		at := "docs/api-reference.md:" + strconv.Itoa(row.line)

		if want, known := legend[r.Class]; assert.True(t, known,
			"route class %q has no legend line in docs/api-reference.md (\"- **<Access text>** (`%s`): ...\")", r.Class, r.Class) {
			assert.Equal(t, want, row.access, "%s: Access for %q (class %q)", at, r.Pattern, r.Class)
		}

		src, ok := source[r.Pattern]
		if !assert.True(t, ok, "route %q is registered but no rt.handle call in server.go names it", r.Pattern) {
			continue
		}
		m := docHandlerCell.FindStringSubmatch(row.handler)
		if assert.NotNil(t, m, "%s: Handler %q is not \"`file.go`: `function`\"", at, row.handler) {
			assert.Equal(t, src.file+": "+src.handler, m[1]+": "+m[2], "%s: Handler for %q", at, r.Pattern)
		}

		assert.Equal(t, src.notInDemo, strings.Contains(row.whatItIs, docOffNote),
			"%s: %q says %q only if server.go wraps it in notInDemo (wrapped: %v)", at, r.Pattern, docOffNote, src.notInDemo)
		assert.Equal(t, refused[r.Pattern], docRefusedNote.MatchString(row.whatItIs),
			"%s: %q says \"Refused (403) ... in demo mode.\" only if its handler calls refuseDemo (calls it: %v)", at, r.Pattern, refused[r.Pattern])
	}
	for p := range rows {
		assert.True(t, seen[p], "docs/api-reference.md has a row for %q, which the API does not register", p)
	}
	for p := range source {
		assert.True(t, seen[p], "server.go's rt.handle names %q, which the registration doesn't list", p)
	}
	for p := range refused {
		assert.True(t, seen[p], "refuseDemo names %q, which the API does not register", p)
	}
	var unused []string
	for class := range legend {
		if !classes[class] {
			unused = append(unused, class)
		}
	}
	sort.Strings(unused)
	assert.Empty(t, unused, "the legend in docs/api-reference.md names classes no route has")

	if m := docRefusedLead.FindStringSubmatch(doc); assert.NotNil(t, m, "docs/api-reference.md: the \"N account routes stay on but refuse\" line") {
		assert.Equal(t, len(refused), numberWords[m[1]], "docs/api-reference.md: %q account routes refuse the demo account; refuseDemo names %d", m[1], len(refused))
	}
	assert.Contains(t, doc, "Total: "+strconv.Itoa(len(registered))+" routes.", "the stated total in docs/api-reference.md")
}
