package api_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gopkg.in/yaml.v3"

	"github.com/finish06/homepad/api/internal/api"
	"github.com/finish06/homepad/api/internal/testsupport/reporoot"
)

// docs/configuration.md lists every environment variable Homepad reads. The
// gethomepad.dev docs publish it as their Configuration page. This test keeps
// it true in both directions, for each part of the install:
//
//   - API container: every name the Go code under api/ reads with Getenv,
//     LookupEnv, getenv or envOr (a string literal, or a string constant),
//     plus the server settings read by key (api.ServerSettingKeys), equals the
//     "## API container" section's rows.
//   - Web container: every $VAR the web image's start scripts read equals the
//     "## Web container" section's rows.
//   - Compose file: every $VAR or ${VAR} in compose.yaml and
//     compose.build.yaml that the API doesn't read itself, plus
//     COMPOSE_PROFILES, equals the "## Compose file" section's rows.
//   - Pass-through: each compose file's api service passes every API variable
//     through from .env as `NAME: ${NAME…}`, except notPassedThrough, which
//     the doc says it doesn't.
//
// A read whose name the test can't work out (a variable, not a constant) must
// be listed in dynamicEnvReads with the reason it is covered, and appear
// exactly once, so a new os.Getenv(name) can't slip past. Stale entries fail.

var envReaders = map[string]bool{"Getenv": true, "LookupEnv": true, "getenv": true, "envOr": true}

// dynamicEnvReads are the reads by a variable name, as "file: expression".
// Each one reads only names this test already collects.
var dynamicEnvReads = map[string]string{
	"cmd/homepad-api/main.go: key":         "envOr's own body; its callers pass literals, collected above",
	"internal/api/env_config.go: k":        "the deprecated env-config allowlist, a subset of ServerSettingKeys",
	"internal/api/live_config.go: def.Key": "the server settings, ServerSettingKeys",
}

// os.Getenv handed to another function as a value, as "file: os.Getenv", with
// how many times. Each receiver calls it under a name envReaders covers
// (getenv, Getenv), so its reads are still found. os.Environ is never allowed.
var envFuncValues = map[string]int{
	"cmd/homepad-api/main.go: os.Getenv": 5, // DemoFromEnv, demoBoot, SavedSettingReplacesEnv ×2, Deps.Getenv
	"internal/api/server.go: os.Getenv":  1, // initSettings' fallback for a nil Deps.Getenv, into getenv
}

// API variables the compose files set themselves or leave out on purpose.
// docs/configuration.md says so under "## API container".
var notPassedThrough = map[string]string{
	"PORT":                  "set to 8080: the web container's nginx sends /api/ there",
	"DATABASE_URL":          "built from POSTGRES_USER, POSTGRES_PASSWORD and POSTGRES_DB",
	"HOMEPAD_DEMO":          "the public demo only",
	"HOMEPAD_DEMO_EMAIL":    "the public demo only",
	"HOMEPAD_DEMO_PASSWORD": "the public demo only",
}

// Variables the web start scripts read that are not settings.
var webScriptTestOnly = map[string]string{
	"HOMEPAD_API_PROXY_DIR": "moves the script's output, for scripts/ci/api-upstream.test.sh only",
}

var docEnvRow = regexp.MustCompile("^\\| `([A-Z][A-Z0-9_]*)` \\|")

// envRef is $VAR or ${VAR}, in a shell script or a compose value.
var envRef = regexp.MustCompile(`\$\{?([A-Z][A-Z0-9_]*)`)

func TestDocs_ConfigurationListsEveryEnvVar(t *testing.T) {
	repo := reporoot.Dir(t)
	raw, err := os.ReadFile(filepath.Join(repo, "docs", "configuration.md"))
	require.NoError(t, err)
	doc := string(raw)

	apiDoc := docSectionRows(t, doc, "## API container")
	introAt := strings.Index(doc, "\n## API container\n")
	require.GreaterOrEqual(t, introAt, 0)
	apiIntro := doc[introAt:]
	introEnd := strings.Index(apiIntro, "\n### ")
	require.GreaterOrEqual(t, introEnd, 0, "docs/configuration.md \"## API container\" needs its intro, then ### groups")
	apiIntro = apiIntro[:introEnd]
	webDoc := docSectionRows(t, doc, "## Web container")
	composeDoc := docSectionRows(t, doc, "## Compose file")

	// --- API container -----------------------------------------------------
	apiReads, unresolved, values := goEnvReads(t, filepath.Join(repo, "api"))
	seenValues := map[string]int{}
	for _, v := range values {
		seenValues[v]++
	}
	for v, n := range seenValues {
		assert.Equal(t, envFuncValues[v], n, "%q: os.Getenv/LookupEnv passed as a value, or os.Environ; check that the receiver's reads are found, then update envFuncValues", v)
	}
	for v := range envFuncValues {
		assert.Contains(t, seenValues, v, "envFuncValues lists %q, which no longer happens; remove it", v)
	}
	for _, k := range api.ServerSettingKeys() {
		apiReads[k] = true
	}
	// dynamicEnvReads exempts env_config.go's os.Getenv(k) as a subset of the
	// server settings; check that it is.
	for _, k := range api.AllowlistedEnvVars {
		assert.Contains(t, api.ServerSettingKeys(), k, "the env-config allowlist reads %s, which isn't a server setting; document it and update dynamicEnvReads", k)
	}
	seenDynamic := map[string]int{}
	for _, u := range unresolved {
		seenDynamic[u]++
		_, ok := dynamicEnvReads[u]
		assert.True(t, ok, "env read by a variable at %q: name what it reads in dynamicEnvReads, or read a constant", u)
	}
	for u := range dynamicEnvReads {
		assert.Equal(t, 1, seenDynamic[u], "dynamicEnvReads %q: expected exactly one such read; update the list", u)
	}
	assertSameSet(t, "API container", apiReads, apiDoc)

	// --- Web container -----------------------------------------------------
	webReads := map[string]bool{}
	scripts, err := filepath.Glob(filepath.Join(repo, "docker-entrypoint.d", "*.sh"))
	require.NoError(t, err)
	require.NotEmpty(t, scripts, "no web start scripts found in docker-entrypoint.d")
	seenTestOnly := map[string]bool{}
	for _, s := range scripts {
		b, err := os.ReadFile(s)
		require.NoError(t, err)
		for _, m := range envRef.FindAllStringSubmatch(stripShellComments(string(b)), -1) {
			if _, testOnly := webScriptTestOnly[m[1]]; testOnly {
				seenTestOnly[m[1]] = true
			} else {
				webReads[m[1]] = true
			}
		}
	}
	for v := range webScriptTestOnly {
		assert.True(t, seenTestOnly[v], "webScriptTestOnly lists %s, which no start script reads; remove it", v)
	}
	assertSameSet(t, "Web container", webReads, webDoc)

	// --- Compose file ------------------------------------------------------
	composeReads := map[string]bool{"COMPOSE_PROFILES": true} // read by Docker Compose itself
	for _, f := range []string{"compose.yaml", "compose.build.yaml"} {
		b, err := os.ReadFile(filepath.Join(repo, f))
		require.NoError(t, err)
		var root yaml.Node
		require.NoError(t, yaml.Unmarshal(b, &root), "%s doesn't parse", f)
		// Compose interpolates values, block scalars included, and never
		// comments; `$$` is its escape for a literal `$`.
		for _, v := range composeValues(&root) {
			for _, m := range envRef.FindAllStringSubmatch(strings.ReplaceAll(v, "$$", ""), -1) {
				if !apiReads[m[1]] {
					composeReads[m[1]] = true
				}
			}
		}

		// --- Pass-through: the api service hands each API variable to the API.
		passed := composeAPIPassThrough(t, f, &root)
		for k := range apiReads {
			if _, skip := notPassedThrough[k]; skip {
				assert.False(t, passed[k], "%s passes %s through from .env, but notPassedThrough says it doesn't", f, k)
				continue
			}
			assert.True(t, passed[k], "%s's api service doesn't pass %s through (want `%s: ${%s…}`), so setting it in .env does nothing", f, k, k, k)
		}
	}
	for k := range notPassedThrough {
		assert.True(t, apiReads[k], "notPassedThrough lists %s, which the API doesn't read; remove it", k)
		assert.Contains(t, apiIntro, "`"+k+"`", "the doc's API container intro must name %s as not passed through by compose", k)
	}
	assertSameSet(t, "Compose file", composeReads, composeDoc)
}

// composeValues returns every scalar value in a compose file (not keys, not
// comments).
func composeValues(root *yaml.Node) []string {
	var out []string
	var walk func(n *yaml.Node)
	walk = func(n *yaml.Node) {
		switch n.Kind {
		case yaml.ScalarNode:
			out = append(out, n.Value)
		case yaml.MappingNode:
			for i := 1; i < len(n.Content); i += 2 {
				walk(n.Content[i])
			}
		default:
			for _, c := range n.Content {
				walk(c)
			}
		}
	}
	walk(root)
	return out
}

// composeAPIPassThrough returns the variables the api service's environment
// passes through from .env: `NAME: ${NAME…}`, a bare `NAME:` (null), or in
// list form `NAME=${NAME…}` or a bare `NAME`.
func composeAPIPassThrough(t *testing.T, file string, root *yaml.Node) map[string]bool {
	t.Helper()
	var c struct {
		Services map[string]struct {
			Environment yaml.Node `yaml:"environment"`
		} `yaml:"services"`
	}
	require.NoError(t, root.Decode(&c), "%s doesn't decode", file)
	svc, ok := c.Services["api"]
	require.True(t, ok, "%s has no api service", file)
	env := svc.Environment
	pairs := map[string]string{}
	bare := map[string]bool{} // passed through from the environment as-is
	switch env.Kind {
	case yaml.MappingNode:
		for i := 0; i+1 < len(env.Content); i += 2 {
			if v := env.Content[i+1]; v.Tag == "!!null" {
				bare[env.Content[i].Value] = true
			} else {
				pairs[env.Content[i].Value] = v.Value
			}
		}
	case yaml.SequenceNode:
		for _, item := range env.Content {
			if k, v, ok := strings.Cut(item.Value, "="); ok {
				pairs[k] = v
			} else {
				bare[item.Value] = true
			}
		}
	default:
		require.Fail(t, file+": the api service's environment is neither a map nor a list")
	}
	passed := map[string]bool{}
	for k := range bare {
		passed[k] = true
	}
	for k, v := range pairs {
		// The whole value is the variable: $NAME, ${NAME}, or ${NAME} with a
		// default or required message (:-x, -x, :?x, ?x). Not ${NAME}/x.
		whole := regexp.MustCompile(`^(?:\$` + k + `|\$\{` + k + `(?::?[-?][^}]*)?\})$`)
		if whole.MatchString(v) {
			passed[k] = true
		}
	}
	return passed
}

// docSectionRows returns the variables in the table rows of one "## " section.
func docSectionRows(t *testing.T, doc, heading string) map[string]bool {
	t.Helper()
	i := strings.Index(doc, "\n"+heading+"\n")
	require.GreaterOrEqual(t, i, 0, "docs/configuration.md has no %q section", heading)
	section := doc[i+len(heading)+2:]
	if j := strings.Index(section, "\n## "); j >= 0 {
		section = section[:j]
	}
	rows := map[string]bool{}
	for _, line := range strings.Split(section, "\n") {
		if m := docEnvRow.FindStringSubmatch(line); m != nil {
			assert.False(t, rows[m[1]], "docs/configuration.md lists %s twice under %q", m[1], heading)
			rows[m[1]] = true
		}
	}
	require.NotEmpty(t, rows, "docs/configuration.md %q has no rows", heading)
	return rows
}

// goEnvReads parses every non-test Go file under root and returns the env
// names it reads, the reads it could not name ("file: expression"), and each
// place os.Getenv or os.LookupEnv is used as a value or os.Environ is used
// ("file: os.Getenv").
func goEnvReads(t *testing.T, root string) (map[string]bool, []string, []string) {
	t.Helper()
	fset := token.NewFileSet()
	var files []*ast.File
	var paths []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(fset, path, nil, 0)
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(root, path)
		files = append(files, f)
		paths = append(paths, filepath.ToSlash(rel))
		return nil
	})
	require.NoError(t, err)
	require.NotEmpty(t, files)

	// The module path, so each file's package has its full import path.
	gomod, err := os.ReadFile(filepath.Join(root, "go.mod"))
	require.NoError(t, err)
	module := regexp.MustCompile(`(?m)^module (\S+)`).FindSubmatch(gomod)
	require.NotNil(t, module, "go.mod has no module line")
	pkgPath := func(i int) string {
		dir := path.Dir(paths[i])
		if dir == "." {
			return string(module[1])
		}
		return string(module[1]) + "/" + dir
	}

	// Every string constant, by import path and name, so same-named
	// constants in two packages (even two package mains) can't be mixed up.
	consts := map[string]string{}
	for fi, f := range files {
		pkg := pkgPath(fi)
		for _, decl := range f.Decls {
			gd, ok := decl.(*ast.GenDecl)
			if !ok || gd.Tok != token.CONST {
				continue
			}
			for _, spec := range gd.Specs {
				vs := spec.(*ast.ValueSpec)
				for i, name := range vs.Names {
					if i < len(vs.Values) {
						if lit, ok := vs.Values[i].(*ast.BasicLit); ok && lit.Kind == token.STRING {
							if v, err := strconv.Unquote(lit.Value); err == nil {
								consts[pkg+"."+name.Name] = v
							}
						}
					}
				}
			}
		}
	}

	reads := map[string]bool{}
	var unresolved, values []string
	for i, f := range files {
		// Import paths in this file, by what the code calls them: an alias,
		// or the path's last element.
		imports := map[string]string{}
		for _, im := range f.Imports {
			p, _ := strconv.Unquote(im.Path.Value)
			alias := p[strings.LastIndex(p, "/")+1:]
			if im.Name != nil {
				alias = im.Name.Name
			}
			imports[alias] = p
		}
		pkgOf := func(x string) string {
			if p, ok := imports[x]; ok {
				return p
			}
			return x
		}
		// os.Getenv as a value (not called), and os.Environ.
		called := map[ast.Expr]bool{}
		ast.Inspect(f, func(n ast.Node) bool {
			if c, ok := n.(*ast.CallExpr); ok {
				called[c.Fun] = true
			}
			return true
		})
		ast.Inspect(f, func(n ast.Node) bool {
			sel, ok := n.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			x, ok := sel.X.(*ast.Ident)
			if !ok || pkgOf(x.Name) != "os" {
				return true
			}
			switch sel.Sel.Name {
			case "Environ":
				values = append(values, paths[i]+": os.Environ")
			case "Getenv", "LookupEnv":
				if !called[sel] {
					values = append(values, paths[i]+": os."+sel.Sel.Name)
				}
			}
			return true
		})
		ast.Inspect(f, func(n ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok || len(call.Args) == 0 {
				return true
			}
			var fn string
			switch x := call.Fun.(type) {
			case *ast.Ident:
				fn = x.Name
			case *ast.SelectorExpr:
				fn = x.Sel.Name
			}
			if !envReaders[fn] {
				return true
			}
			switch a := call.Args[0].(type) {
			case *ast.BasicLit:
				if v, err := strconv.Unquote(a.Value); err == nil {
					reads[v] = true
					return true
				}
			case *ast.Ident:
				if v, ok := consts[pkgPath(i)+"."+a.Name]; ok {
					reads[v] = true
					return true
				}
			case *ast.SelectorExpr:
				// pkg.Name, where pkg is the imported package's name.
				if x, ok := a.X.(*ast.Ident); ok {
					if v, ok := consts[pkgOf(x.Name)+"."+a.Sel.Name]; ok {
						reads[v] = true
						return true
					}
				}
			}
			unresolved = append(unresolved, paths[i]+": "+envExprString(call.Args[0]))
			return true
		})
	}
	return reads, unresolved, values
}

func envExprString(e ast.Expr) string {
	switch x := e.(type) {
	case *ast.Ident:
		return x.Name
	case *ast.SelectorExpr:
		return envExprString(x.X) + "." + x.Sel.Name
	}
	return "?"
}

// stripShellComments drops comment lines and trailing ` # …` comments.
func stripShellComments(s string) string {
	var out []string
	for _, line := range strings.Split(s, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "#") {
			continue
		}
		out = append(out, trailingComment.ReplaceAllString(line, ""))
	}
	return strings.Join(out, "\n")
}

// A `#` after whitespace starts a shell comment (`${#x}` and `a#b` don't).
var trailingComment = regexp.MustCompile(`[ \t]#.*$`)

func assertSameSet(t *testing.T, section string, code, doc map[string]bool) {
	t.Helper()
	var missing, extra []string
	for k := range code {
		if !doc[k] {
			missing = append(missing, k)
		}
	}
	for k := range doc {
		if !code[k] {
			extra = append(extra, k)
		}
	}
	sort.Strings(missing)
	sort.Strings(extra)
	assert.Empty(t, missing, "read by the %s but not listed in docs/configuration.md %q", section, "## "+section)
	assert.Empty(t, extra, "listed in docs/configuration.md %q but not read by the %s", "## "+section, section)
}
