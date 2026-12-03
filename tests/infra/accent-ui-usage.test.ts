import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// SPEC-accent-ui AC-006, AC-007, AC-009 (#724 Option B, Kare condition 2).
// The chrome follows the accent through --accent-ui, so fixed indigo and the
// not-contrast-safe --accent-3 are gone from rings, pressed fills and primary
// fills. What may still use them is listed here by name, so a new use has to
// be argued for in review rather than slip in.

const root = process.cwd();
// Tailwind indigo-50…900 as hex, and the rgba() forms of 400/500/600.
// rgb()/rgba(), comma or space separated, for indigo-400/500/600.
const INDIGO =
  /#(eef2ff|e0e7ff|c7d2fe|a5b4fc|818cf8|6366f1|4f46e5|4338ca|3730a3|312e81|eef0fe)\b|rgba?\(\s*(99[\s,]+102[\s,]+241|129[\s,]+140[\s,]+248|79[\s,]+70[\s,]+229)\b/i;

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
  // .role-pill and .accounts-edit went with the Accounts rows' move to v2
  // tokens (SPEC-design-system-v2-migration R8).
  // backup-import.css (spec §3).
  '.bi-plan-row--update .bi-mark',
  '.dark .bi-plan-row--update .bi-mark',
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

  it('AC-007: indigo in src/**/*.css is only on the §3 text labels', () => {
    const bad = files(resolve(root, 'src'), /\.css$/).flatMap((f) =>
      declarations(readFileSync(f, 'utf8'))
        .filter((d) => INDIGO.test(d.val))
        .filter((d) => !(TEXT_LABELS.has(d.sel) && TEXT_PROPS.has(d.prop)))
        .map((d) => `${f.slice(root.length + 1)}: ${d.sel} { ${d.prop}: ${d.val} }`),
    );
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
    // R5: the tile's focus ring is theme-base's --ring outline (the same indigo).
    const v2tile = decl.some((d) => d.sel === '.app-grid-tool:focus-visible' && d.prop === 'outline' && d.val === '2px solid var(--ring)');
    expect(v2tile).toBe(true);
    // SPEC-design-system-v2-migration R4: the health widget reads the design
    // system's own names for the same indigo: the pressed fill is --primary and
    // the rings are --ring outlines (--accent-ui aliases --primary since R2).
    const v2 = (sel: string, prop: string, token: string) =>
      decl.some((d) => d.sel === sel && d.prop === prop && d.val.includes(`var(${token})`));
    expect(v2('.health-attention-only[aria-pressed=\'true\']', 'background', '--primary')).toBe(true);
    expect(v2('.health-chip:focus-visible', 'outline', '--ring')).toBe(true);
  });

  // #838/#847 review: a ring on an --accent-ui fill vanishes unless a gap
  // separates them, and a box-shadow ring is replaced by any later box-shadow
  // (a selected state's elevation). These rings are outlines instead.
  it('AC-007: rings on accent fills and selected states are outlines with a transparent gap', () => {
    const decl = declarations(readFileSync(resolve(root, 'src/index.css'), 'utf8'));
    const prop = (sel: string, p: string) => decl.filter((d) => d.sel === sel && d.prop === p).map((d) => d.val);
    // SPEC-design-system-v2-migration R7: '.density-toggle-btn:focus-visible'
    // left this list with the legacy density buttons; the density control is
    // the local Segment, checked below.
    for (const sel of ['.app-grid-width-btn:focus-visible::before']) {
      expect(prop(sel, 'outline'), sel).toContain('2px solid var(--accent-ui)');
      expect(prop(sel, 'box-shadow'), sel).toEqual([]);
    }
    // R4 — the same outline ring in the design system's name (--ring).
    expect(prop('.health-attention-only:focus-visible', 'outline')).toContain('2px solid var(--ring)');
    expect(prop('.health-attention-only:focus-visible', 'box-shadow')).toEqual([]);
    expect(prop('.health-attention-only:focus-visible', 'outline-offset')).toContain('2px');
    expect(prop('.app-grid-width-btn:focus-visible::before', 'outline-offset')).toContain('2px');
    // R7 — the density control is the local Segment: its radios keep
    // theme-base's :focus-visible ring (a 2px --ring outline), so nothing in
    // the Segment turns the outline off.
    const seg = readFileSync(resolve(root, 'src/components/local/segment.tsx'), 'utf8');
    const segment = seg.slice(seg.indexOf('export function Segment<'));
    expect(segment).not.toMatch(/outline-none|outline-0|outline-hidden/);
    expect(readFileSync(resolve(root, 'src/grid/TileDensityToggle.tsx'), 'utf8')).toMatch(/<Segment\b/);
  });

  it('AC-007: dark rest colours do not override the pressed accent', () => {
    const decl = declarations(readFileSync(resolve(root, 'src/index.css'), 'utf8'));
    const has = (sel: string, p: string) =>
      // SPEC-design-system-v2-migration R2: a pressed glyph is text, so it reads
      // --link (>=4.5:1 on every ground); --accent-ui stays for rings and fills.
      decl.some((d) => d.sel === sel && d.prop === p && /var\(--link\)/.test(d.val));
    // R5: one rule for both modes (the token flips), shared by both grips, and
    // no .dark rule for either grip sets a colour that could override it.
    expect(has(".app-grid-box-grip[aria-pressed='true'], .app-grid-tool-grip[aria-pressed='true']", 'color')).toBe(true);
    expect(decl.filter((d) => /^\.dark \.app-grid-(box|tool)-grip/.test(d.sel) && d.prop === 'color')).toEqual([]);
  });
});
