import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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
  'src/index.css': 141,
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
// TS/TSX: a '#…' is only a colour where a colour can stand — a whole string
// ('#fff', fill="#fff") that is not a link target, or a CSS value after a
// colon or a border style. Issue numbers in strings ('see #123'), anchors
// (href="#add") and ids are not colours (#881 review).
const LITERAL_TS = new RegExp(
  String.raw`(?<!\b(?:href|to)=)(['"\x60])${HEX}\1|(?<=:\s*|\b(?:solid|dashed|dotted)\s+)${HEX}\b|${FN}`,
  'gi',
);
const PALETTE =
  /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border(?:-[trblxy])?|ring|ring-offset|fill|stroke|from|via|to|outline|divide|placeholder|accent|caret|decoration|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d+)?\b|(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|fill|stroke|from|via|to|outline|divide)-(?:white|black)(?:\/\d+)?(?![\w-])/g;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === 'test' ? [] : sources(p);
    return /\.(css|tsx?)$/.test(n) && !/\.(test|spec)\.tsx?$/.test(n) && !n.endsWith('.d.ts') ? [p] : [];
  });
}

// Comments cite issues (#341) and old values; only code counts.
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

function count(file: string): number {
  const text = code(readFileSync(file, 'utf8'));
  // The CLI-written theme blocks and @theme are the design system's own tokens.
  const own = file.endsWith('src/index.css') ? text.split(/^@theme inline/m)[0] : text;
  const ts = /\.tsx?$/.test(file);
  return (own.match(ts ? LITERAL_TS : LITERAL_CSS)?.length ?? 0) + (ts ? (own.match(PALETTE)?.length ?? 0) : 0);
}

const counts = Object.fromEntries(
  sources(resolve(root, 'src'))
    .map((f) => [relative(root, f), count(f)] as const)
    .filter(([f]) => !SANCTIONED.has(f)),
);

describe('DS AC-R7 — no colour without a token', () => {
  it('in TS/TSX, counts colours and not issue numbers or anchors', () => {
    const n = (src: string) => src.match(LITERAL_TS)?.length ?? 0;
    expect(n(`const c = '#fff';`)).toBe(1);
    expect(n('fill="#ffffff" stroke="#000"')).toBe(2);
    expect(n(`style={{ border: '1px solid #e5e5e5' }}`)).toBe(1);
    expect(n(`const s = 'color: #333';`)).toBe(1);
    expect(n(`background: 'rgb(0 0 0)'`)).toBe(1);
    expect(n(`title="see #123 for why"`)).toBe(0);
    expect(n(`<a href="#add">`)).toBe(0);
    expect(n(`const label = 'Fixed in #881';`)).toBe(0);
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
