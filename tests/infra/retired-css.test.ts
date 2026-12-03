import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

// SPEC-dashboard-empty-loading AC-014, AC-015, AC-017 (#724) — the retired v7
// and v14 selectors stay deleted. A rule for one of them in src/index.css, or a
// class use of one in src/** or index.html, fails here. The live rules that
// share a prefix with them (the cap3 Recently opened row, .cat-count, the
// spinner) are checked to still be there, so this can't pass by deleting them.
//
// SPEC-favorites-recents AC-018 — the cap3 Recently opened row was removed in
// 18.12.0; its selectors join the list, and its module stays deleted.

const root = process.cwd();
const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');

// Class names whose rules (and every compound/pseudo/.dark variant) are gone.
const RETIRED = [
  'tile',
  'tile-icon',
  'cat-head',
  'dashboard-empty',
  'dashboard-empty-art',
  'dashboard-empty-title',
  'dashboard-empty-sub',
  'dashboard-empty-cta',
  'recently-opened-rail',
  'recently-opened-chips',
  'recently-opened-chip',
  'recently-opened',
  'recently-opened-label',
  'recently-opened-list',
  'recently-opened-item',
  'recently-opened-icon',
  'recently-opened-name',
  'recently-opened-clear',
  'tile-field',
  'category-panel',
  'panel-tiles',
  // SPEC-design-system-v2-migration R3 — the v15 avatar disc; the account
  // button is a registry button holding the local Avatar now.
  'user-avatar',
  'user-avatar-disc',
  // SPEC-design-system-v2-migration R8 — the Accounts rows, the role pill and
  // the kid editor's own parts, now registry components and v2 utilities.
  'role-pill',
  'account-dot',
  'accounts-row',
  'accounts-name',
  'accounts-summary',
  'accounts-edit',
  'kid-swatch',
  'kid-chip',
  'kid-tristate',
  'kid-section-toggle',
  'add-adult-panel',
  'adult-menu',
  // R5 — the group header's count pill, "N down" pill and status bar; the
  // count and the status are registry badges now (U-2).
  'cat-count',
  'app-grid-box-down',
  'app-grid-box-bar',
  'app-grid-box-bar-seg',
  // R11 — the hand-built menus' rows and separator (the registry
  // dropdown-menu since R3/R8), the v27 auth spinner (the registry Spinner,
  // R9), the old danger text and the kid editor's button size (R8).
  'menu-sep',
  'menu-item',
  'menu-item-danger',
  'settings-danger',
  'kid-btn',
  'auth-spin',
];

// `.name` as a whole class token in a selector: not followed by more of a
// class name (so `.tile` does not match `.tile-edit-input`).
const selectorRe = (name: string) => new RegExp(`\\.${name}(?![\\w-])`);

// Selectors only — comments may still name a retired rule in prose.
function selectors(text: string): string[] {
  const noComments = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  for (const m of noComments.matchAll(/([^{}]+)\{/g)) out.push(m[1].trim());
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(tsx?|html)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

// A class use: the name as a whole token inside a className / class string.
function usesClass(text: string, name: string): boolean {
  const re = new RegExp(`class(?:Name)?=[{"'\`][^"'\`]*?(?<![\\w-])${name}(?![\\w-])`);
  return re.test(text);
}

describe('retired CSS stays deleted (AC-015, AC-017)', () => {
  const sels = selectors(css);

  it.each(RETIRED)('no rule in src/index.css targets .%s', (name) => {
    const hits = sels.filter((s) => selectorRe(name).test(s));
    expect(hits).toEqual([]);
  });

  it.each(RETIRED)('nothing in src/** or index.html uses the class %s', (name) => {
    const files = [...sourceFiles(resolve(root, 'src')), resolve(root, 'index.html')];
    const users = files.filter((f) => usesClass(readFileSync(f, 'utf8'), name));
    expect(users).toEqual([]);
  });

  it('the detector would catch one (it is not vacuous)', () => {
    expect(selectors('.dark .tile:hover { color: red }').some((s) => selectorRe('tile').test(s))).toBe(true);
    expect(selectors('.tile-edit-input { color: red }').some((s) => selectorRe('tile').test(s))).toBe(false);
    expect(usesClass('<div className="tile p-2">', 'tile')).toBe(true);
    expect(usesClass('<div className="tile-edit-input">', 'tile')).toBe(false);
  });
});

describe('the live rules that share those prefixes stay (AC-015)', () => {
  const sels = selectors(css);
  // .cat-count left this list in SPEC-design-system-v2-migration R5: the group
  // count is the registry badge now, and the rule joined RETIRED.
  it.each([
    'app-spinner',
  ])('.%s keeps its rule', (name) => {
    expect(sels.some((s) => selectorRe(name).test(s))).toBe(true);
  });
});

// AC-014 — the three empty dashboards share one look. SPEC-design-system-v2-
// migration R10: that look is the registry `empty` with one shared class
// string (DASHBOARD_EMPTY), and the .kid-empty rule is retired.
describe('empty states share one look (AC-014)', () => {
  it('kid-, admin- and member-empty are the registry Empty with the same classes', () => {
    expect(selectors(css).some((s) => selectorRe('kid-empty').test(s))).toBe(false);
    const app = readFileSync(resolve(root, 'src/app/App.tsx'), 'utf8');
    for (const id of ['kid-empty', 'admin-empty', 'member-empty']) {
      expect(app).toMatch(new RegExp(`<Empty data-testid="${id}" className=\\{DASHBOARD_EMPTY\\}>`));
    }
  });
});

describe('the Recently opened row stays removed (SPEC-favorites-recents AC-018)', () => {
  it('src/lib/recentlyOpened.ts is gone and no source imports it', () => {
    // legacyKeys.ts names the old storage KEY (homepad.recentlyOpened) to remove it; that is not an import.
    expect(existsSync(resolve(root, 'src/lib/recentlyOpened.ts'))).toBe(false);
    const users = sourceFiles(resolve(root, 'src')).filter((f) => /from ['"][./]*lib\/recentlyOpened['"]|['"]\.\/recentlyOpened['"]/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
  });

  it('no source draws its test ids', () => {
    const users = sourceFiles(resolve(root, 'src')).filter((f) =>
      /data-testid="(recently-opened|skeleton-recent)/.test(readFileSync(f, 'utf8')),
    );
    expect(users).toEqual([]);
  });
});
