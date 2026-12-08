import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sourcePaths, stripComments } from './sources';

// SPEC-edit-mode-controls AC-034 — the grid's controls draw SVG icons from
// src/components/local/icons.tsx, never text glyphs. Each platform draws a text
// glyph in its own font, size and weight; an icon looks the same everywhere.
//
// Fails if a .tsx under src/grid, src/app or src/library puts one of ⠿ ✎ ☆ ★ ▢
// in its code (comments are stripped, so prose may still name them), or a ✕
// as the whole text of an element (a close control). The status symbols
// ✓︎ ▲︎ ✕︎ ?︎ stay text (D-7): they live in status maps (tileStatus.ts,
// statusBands.ts, badge.tsx, status-meter.tsx), which are .ts files or outside
// these folders, and a status ✕ is never an element's whole text.
// tests/browser-gate/edit-mode-controls.spec.ts proves the same on the built page.

const DIRS = ['src/grid', 'src/app', 'src/library'];
const GLYPHS = /[⠿✎☆★▢]/u;
// An element whose whole text is ✕ (with or without U+FE0E): `>✕<`, allowing
// whitespace and line breaks around it.
const CLOSE_TEXT = />\s*✕︎?\s*</u;

const files = DIRS.flatMap((d) => sourcePaths(d, /\.tsx$/));

describe('no text glyphs on the grid controls (AC-034)', () => {
  it('scans the folders it names', () => {
    expect(files).toContain('src/grid/AppGrid.tsx');
    expect(files).toContain('src/app/AppHeader.tsx');
    expect(files).toContain('src/library/LibraryBrowse.tsx');
  });

  it('no ⠿ ✎ ☆ ★ ▢ in code', () => {
    const bad = files
      .map((f) => {
        const lines = stripComments(readFileSync(f, 'utf8')).split('\n');
        const hits = lines.flatMap((l, i) => (GLYPHS.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : []));
        return hits;
      })
      .flat();
    expect(bad).toEqual([]);
  });

  it('no ✕ as a control’s whole text', () => {
    const bad = files.filter((f) => CLOSE_TEXT.test(stripComments(readFileSync(f, 'utf8'))));
    expect(bad).toEqual([]);
  });

  it('the checks see what they are meant to (self-test)', () => {
    expect(GLYPHS.test('<button>★</button>')).toBe(true);
    expect(GLYPHS.test("{fav ? '★' : '☆'}")).toBe(true);
    expect(GLYPHS.test('✓︎ Online')).toBe(false);
    expect(CLOSE_TEXT.test('<button>\n  ✕\n</button>')).toBe(true);
    expect(CLOSE_TEXT.test('<span>✕︎ Down</span>')).toBe(false);
    expect(stripComments('// the ★ is a control\nconst x = 1;')).not.toMatch(GLYPHS);
  });
});
