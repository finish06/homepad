import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { v2Token } from './v2-tokens';

// Issue #93 (dark tiles read flat) carried forward by
// SPEC-design-system-v2-migration R2. v15 drew a deeper dark-mode drop shadow
// with its own --v-shadow-tile. The design system has three elevation steps
// with one geometry in both modes, and in dark mode a surface is set off by its
// --border edge and its step, not by shadow (DS spec §2.1.4). So a tile is
// never flat in either mode: it has a border and the elevation token, and no
// per-mode shadow of its own.

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector: RegExp) => css.match(selector)?.[1] ?? '';

describe('issue #93 — tiles read as surfaces in both modes', () => {
  const tile = rule(/\n {2}\.app-grid-tool \{([^}]*)\}/);

  it('the tile has a 1px edge and the small elevation step', () => {
    expect(tile).toMatch(/border: 1px solid var\(--border\);/);
    expect(tile).toMatch(/box-shadow: var\(--elevation-sm\);/);
  });

  it('the edge is the design system border, which flips with .dark', () => {
    // R11: the tile reads --border itself (was the --v-tilebrd alias of it);
    // the CLI-written .dark block restates it, so the edge flips with the mode.
    expect(v2Token('light', '--border')).not.toBe(v2Token('dark', '--border'));
  });

  it('there is no dark-only tile shadow and no v15 shadow token left', () => {
    expect(css).not.toMatch(/\.dark \.app-grid-tool \{/);
    expect(css).not.toMatch(/--v-shadow(-tile)?\b/);
  });
});
