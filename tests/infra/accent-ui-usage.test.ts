import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-accent-ui AC-006, AC-007, AC-009 (#724 Option B, Kare condition 2).
// The chrome follows the accent through --accent-ui, so fixed indigo and the
// not-contrast-safe --accent-3 are gone from rings, pressed fills and primary
// fills. What may still use them is listed here by name, so a new use has to
// be argued for in review rather than slip in.

const root = process.cwd();
const INDIGO = /#(4f46e5|6366f1|818cf8|4338ca|a5b4fc|c7d2fe|eef0fe)\b|rgba\(99,\s*102,\s*241/i;

function files(dir: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, re));
    else if (re.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

// [selector, property] declarations, comments stripped.
function declarations(text: string): { sel: string; prop: string; val: string }[] {
  const out: { sel: string; prop: string; val: string }[] = [];
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    for (const d of m[2].matchAll(/([\w-]+)\s*:\s*([^;]+);?/g)) out.push({ sel, prop: d[1], val: d[2].trim() });
  }
  return out;
}

// §3 "Not in scope": indigo TEXT labels. They need 4.5:1, which --accent-ui only
// promises against the box at 3:1, so they wait for a text token.
const TEXT_LABELS = new Set([
  '.menu-check',
  '.dark .menu-check',
  '.role-pill',
  '.dark .role-pill',
  '.edit-mode-banner',
  '.dark .edit-mode-banner',
  '.edit-mode-banner-exit',
  '.dark .edit-mode-banner-exit',
  '.edit-mode-banner-exit:hover',
  '.dark .edit-mode-banner-exit:hover',
  '.alert-row-visit',
  '.dark .alert-row-visit',
  '.library-manage-link',
  '.settings-save-flag',
  '.dark .settings-save-flag',
  '.accounts-edit',
  '.dark .accounts-edit',
  '.tile-icon-tab.is-active',
  '.dark .tile-icon-tab.is-active',
  '.tile-icon-scope-pill',
  '.dark .tile-icon-scope-pill',
  '.tile-edit-btn-ghost',
  '.dark .tile-edit-btn-ghost',
]);
// Their tint backgrounds go with them, so label and ground change together.
const TEXT_PROPS = new Set(['color', 'border', 'border-color', 'background']);

// AC-009: the decorative accent keeps --accent-3 / --accent-mid. The sign-in
// focus rings used --accent-mid (yellow 1.4:1 in light) and moved too.
const DECORATIVE_ACCENT_3 = [
  /^(\.dark )?\.wordmark\b/,
  /^(\.dark )?\.user-avatar\b/,
  /^(\.dark )?\.launcher-row\[data-selected='true'\]/,
  /^(\.dark )?\.launcher-trigger:hover$/,
  /^\.app-grid-tool:hover$/,
];

describe('SPEC-accent-ui — the chrome reads --accent-ui, not fixed indigo', () => {
  it('AC-006: no indigo- class or indigo hex in src/**/*.tsx (Kare 2)', () => {
    const hits: string[] = [];
    for (const f of files(resolve(root, 'src'), /\.tsx$/)) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/\bindigo-/.test(line) || INDIGO.test(line)) hits.push(`${f.slice(root.length + 1)}:${i + 1}`);
        });
    }
    expect(hits).toEqual([]);
  });

  it('AC-007: indigo in index.css is only on the §3 text labels', () => {
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');
    const bad = declarations(css)
      .filter((d) => INDIGO.test(d.val))
      .filter((d) => !(TEXT_LABELS.has(d.sel) && TEXT_PROPS.has(d.prop)))
      .map((d) => `${d.sel} { ${d.prop}: ${d.val} }`);
    expect(bad).toEqual([]);
  });

  it('AC-007: --accent-3 and --accent-mid are only decorative (wordmark, avatar, launcher bar, hover tints) (#820)', () => {
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');
    const bad = declarations(css)
      .filter((d) => /var\(--accent-(3|mid)\b/.test(d.val))
      .filter((d) => !DECORATIVE_ACCENT_3.some((re) => re.test(d.sel)))
      .map((d) => `${d.sel} { ${d.prop}: ${d.val} }`);
    expect(bad).toEqual([]);
  });

  it('AC-007: the rings and fills #820 names read --accent-ui', () => {
    const css = readFileSync(resolve(root, 'src/index.css'), 'utf8');
    const decl = declarations(css);
    const uses = (sel: string, prop: string) =>
      decl.some((d) => d.sel === sel && d.prop === prop && /var\(--accent-ui\)/.test(d.val));
    expect(uses('.app-grid-tool-wrap.is-located > .app-grid-tool', 'outline')).toBe(true);
    expect(uses('.health-attention-only[aria-pressed=\'true\']', 'background')).toBe(true);
    expect(uses('.app-grid-tool:focus-visible', 'box-shadow')).toBe(true);
    expect(uses('.health-chip:focus-visible', 'box-shadow')).toBe(true);
  });
});
