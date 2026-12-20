import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sourceFiles, stripFileComments } from './sources';

// SPEC-design-system-v2-migration R11 — DS spec AC-R7, "no colour without a
// token": app code uses no hex, rgb()/hsl()/oklch() literal and no Tailwind
// palette class (bg-neutral-100, text-white…); only the design system's
// semantic tokens and utilities. The sanctioned exceptions are homepad's
// identity palette (src/styles/hp-identity.css, until the registry ships one:
// design-system #21) and the per-app theme colour in index.html and the
// manifest (pinned by tests/infra/design-system-colour.test.ts).
//
// The legacy views not yet on registry components still carry literals. They
// are listed below with today's count, as a ratchet: a file not listed must
// have none, a listed file may only go down (lower its number when it does),
// so the migration can't slide back while the rest is finished. Blocking for
// every migrated file (all the ones not listed), advisory-by-count for the rest.

const root = process.cwd();
// homelab-base.css is the registry's theme-base (locked by ds-lock, not homepad's code).
const SANCTIONED = new Set(['src/styles/hp-identity.css', 'src/styles/homelab-base.css']);

// Today's count per legacy file (R11, 2026-12-03). Only ever lower these.
const LEGACY: Record<string, number> = {
  // The legacy rules still in the components layer (tile chrome, settings
  // shell, launcher panel, backup/import, the Modal shells).
  // SPEC-edit-mode-controls: 139 → 125 (the width selector's and the
  // "+ Add box" row's rules are gone). SPEC-box-layout-fill: 125 → 122 (the
  // dragged box's shadow and lifted rim gave way to tokens).
  'src/index.css': 122,
  // Backup/import and the duplicate-app notice: not swapped yet.
  'src/library/backup/backup-import.css': 41,
  'src/library/library-dup.css': 2,
  // Library filter chips, the import plan toggle, the loading line and the
  // version footer: Tailwind palette classes (neutral-*) not yet semantic.
  'src/library/LibraryBrowse.tsx': 9,
  'src/library/backup/HomepageImportModal.tsx': 6,
  'src/app/App.tsx': 8,
  // The generated monogram icon is an SVG data URI: a CSS variable can't
  // reach inside an image, so its ink is a literal.
  'src/lib/icons.ts': 2,
};

const HEX = String.raw`#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})`;
const FN = String.raw`\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(`;
// CSS: any hex colour or colour function.
const LITERAL_CSS = new RegExp(`${HEX}\\b|${FN}`, 'gi');
// TS/TSX: a '#…' counts only inside a string in a colour context (#883, #896),
// so issue numbers ('see #123'), anchors (href: '#add', location.hash ===
// '#add') and selectors (querySelector('#fee')) never do. A string counts
// every colour in it (`boxShadow: '0 0 0 1px #fff, 0 0 0 3px #000'` is two)
// when it is
//   1. the value of a colour-named key, attribute or variable (color,
//      backgroundColor, fill, stroke, border*, boxShadow, stop-color, ink…),
//      also as a ternary branch: `fill="#fff"`, `color: dark ? '#fff' : '#000'`;
//   2. a CSS value: a colour right after a colon (`'color: #333'`) or a border
//      style (`'1px solid #e5e5e5'`);
//   3. nothing but a hex colour, given to any name that isn't an anchor's
//      (`const accent = '#4f46e5'`; not `href: '#add'`).
// Any colour function (rgb(), oklch()…) counts wherever it is.
// Not counted: a bare hex in an array or as a call argument; name it.
const STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
const HEX_IN = new RegExp(`(?<![\\w&])${HEX}\\b`, 'gi'); // & — not an HTML entity (&#123;)
const WHOLE_HEX = new RegExp(`^${HEX}$`, 'i');
const CSS_VALUE = new RegExp(`(?::\\s*|\\b(?:solid|dashed|dotted|double)\\s+)${HEX}\\b`, 'i');
const COLOUR_WORD = /colou?r|background|bg|fill|stroke|border|outline|shadow|ink|tint/i;
const ANCHOR_KEY = /^(?:href|hash|to|id|target|selector|anchor|link|url|path|route)$/i;
const FN_ALL = new RegExp(FN, 'gi');
// Inside a string: a colour-named attribute or property, as in an SVG string
// (`<rect fill="#fff"/>`) or inline CSS.
const COLOUR_KEY = String.raw`(?<![\w-])[\w-]*(?:colou?r|background|bg|fill|stroke|border|outline|shadow|ink|tint)[\w-]*`;
const INNER_KEY = new RegExp(`${COLOUR_KEY}\\s*[:=]\\s*['"]?${HEX}\\b`, 'i');

// The name a string at `at` is given to, and whether it is given directly
// (`key: '…'`, `key="…"`, `key={'…'}`, `const key = '…'`, or a branch of
// `key: cond ? '…' : '…'`), read from the code before it on its line.
function givenTo(code: string, at: number): { key: string; direct: boolean } | null {
  const ctx = code
    .slice(code.lastIndexOf('\n', at - 1) + 1, at)
    .replace(STRING, "''")
    .replace(/===|!==|==|!=|<=|>=|=>/g, ' ~ ')
    .split(/[,;]/)
    .pop()!
    .replace(/\?[^?:]*:/g, '§'); // a finished `? a :` leaves a mark
  const m = ctx.match(/([\w$-]+)\s*[:=]([^:=]*)$/);
  return m && { key: m[1], direct: /^\s*\{?\s*(?:[^?§]*[?§]\s*)?$/.test(m[2]) };
}

function countTsColours(code: string): number {
  let n = code.match(FN_ALL)?.length ?? 0;
  for (const s of code.matchAll(STRING)) {
    const body = s[0].slice(1, -1);
    const hexes = body.match(HEX_IN)?.length ?? 0;
    if (!hexes) continue;
    const at = givenTo(code, s.index!);
    // An anchor's name never makes it a colour ('link' holds 'ink').
    const to = at?.direct && !ANCHOR_KEY.test(at.key) ? at.key : null;
    if ((to !== null && COLOUR_WORD.test(to)) || CSS_VALUE.test(body) || INNER_KEY.test(body)) n += hexes;
    else if (to !== null && WHOLE_HEX.test(body)) n += 1;
  }
  return n;
}

const PALETTE =
  /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[trblxy])?|ring|ring-offset|fill|stroke|from|via|to|outline|divide|placeholder|accent|caret|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d+)?\b|(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide)-(?:white|black)(?:\/\d+)?(?![\w-])/g;

// Comments cite issues (#341) and old values; only code counts.
function count(file: string): number {
  const text = stripFileComments(file, readFileSync(file, 'utf8'));
  // The CLI-written theme blocks and @theme are the design system's own tokens.
  const own = file.endsWith('src/index.css') ? text.split(/^@theme inline/m)[0] : text;
  const ts = /\.tsx?$/.test(file);
  return ts ? countTsColours(own) + (own.match(PALETTE)?.length ?? 0) : (own.match(LITERAL_CSS)?.length ?? 0);
}

const counts = Object.fromEntries(
  sourceFiles(resolve(root, 'src'))
    .map((f) => [relative(root, f), count(f)] as const)
    .filter(([f]) => !SANCTIONED.has(f)),
);

describe('DS AC-R7 — no colour without a token', () => {
  it('in TS/TSX, counts colours and not issue numbers, anchors or selectors', () => {
    const n = countTsColours;
    // Colours.
    expect(n(`const color = '#fff';`)).toBe(1);
    expect(n('fill="#ffffff" stroke="#000"')).toBe(2);
    expect(n(`style={{ border: '1px solid #e5e5e5' }}`)).toBe(1);
    expect(n(`style={{ backgroundColor: '#fafafa', boxShadow: '0 0 0 1px #ddd' }}`)).toBe(2);
    expect(n(`const s = 'color: #333';`)).toBe(1);
    expect(n(`<stop stop-color="#abc" />`)).toBe(1);
    expect(n(`background: 'rgb(0 0 0)'`)).toBe(1);
    // #896: the gaps the #895 review found.
    expect(n(`const accent = '#4f46e5';`), 'a hex with no colour word in the name').toBe(1);
    expect(n(`const theme = { primary: '#4f46e5', muted: "#eee" };`)).toBe(2);
    expect(n(`style={{ color: dark ? '#fff' : '#000' }}`), 'both branches of a ternary').toBe(2);
    expect(n(`fill={theme === 'dark' ? '#fff' : '#000'}`)).toBe(2);
    expect(n(`const accent = dark ? '#818cf8' : '#4f46e5';`)).toBe(2);
    expect(n(`boxShadow: '0 0 0 1px #fff, 0 0 0 3px #4f46e5'`), 'a second colour in one string').toBe(2);
    expect(n(`const s = 'color: #333; background: #fafafa';`)).toBe(2);
    expect(n('const svg = `<rect fill="#fff"/><path stroke="#000"/>`;'), 'an SVG string').toBe(2);
    // Not colours (#881 review, #883).
    expect(n(`title="see #123 for why"`)).toBe(0);
    expect(n(`<a href="#add">`)).toBe(0);
    expect(n(`const link = { href: '#add' };`)).toBe(0);
    expect(n(`if (location.hash === '#add') open();`)).toBe(0);
    expect(n(`navigate('#bad');`)).toBe(0);
    expect(n(`document.querySelector('#fee');`)).toBe(0);
    expect(n(`const label = 'Fixed in #881';`)).toBe(0);
    expect(n(`const link = dark ? { href: '#add' } : { href: '#bad' };`)).toBe(0);
    expect(n(`onClick: () => navigate('#add'),`)).toBe(0);
    expect(n(`<svg fill="none" stroke="currentColor"><a href="#add">`)).toBe(0);
    expect(n(`const text = '&#123; is a brace';`)).toBe(0);
  });

  it('migrated files (every one not listed as legacy) have no colour literal or palette class', () => {
    const bad = Object.entries(counts).filter(([f, n]) => n > 0 && !(f in LEGACY));
    expect(bad).toEqual([]);
  });

  it('a legacy file never gains a literal (lower its count when it loses some)', () => {
    const grew = Object.entries(LEGACY).filter(([f, n]) => (counts[f] ?? 0) > n).map(([f, n]) => `${f}: ${counts[f]} > ${n}`);
    expect(grew).toEqual([]);
    const stale = Object.entries(LEGACY).filter(([f, n]) => (counts[f] ?? 0) < n).map(([f, n]) => `${f}: now ${counts[f] ?? 0}, listed ${n}`);
    expect(stale, 'lower the listed count (or drop the entry at 0)').toEqual([]);
  });

  it('the registry components carry none', () => {
    expect(Object.entries(counts).filter(([f, n]) => f.startsWith('src/components/ui/') && n > 0)).toEqual([]);
  });
});
