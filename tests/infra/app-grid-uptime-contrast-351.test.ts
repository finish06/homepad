// #351 (v15 gate on PR #350, @kare) — the DOWN-tile uptime meta line
// (.app-grid-tool-uptime, 11px, e.g. "24h 40.0%") measured 4.07:1 in LIGHT mode
// against the tile's pink DOWN-tint fill rgb(249,234,236) — below the WCAG-AA
// 4.5:1 floor for secondary text. UP-tile meta was a thin 4.70. Dark passed
// (4.95) and stays unchanged.
//
// jsdom has no paint/compositor, so it can't sample the pixel behind the glyphs
// (the DOWN fill is a translucent tile over a backdrop-filtered accent field —
// Kare pixel-sampled rgb(249,234,236) off the live DOM). Per the
// design-align-188-191 / glass-v2 precedent we guard the CSS source: extract the
// light-mode uptime color and assert its contrast on that measured worst-case
// bg clears AA. The real pixels ride the browser gate + Kare's re-measure.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { contrast, oklchToRgb, v2Token, type Mode } from './v2-tokens';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

describe('#351 — app-grid uptime meta clears WCAG-AA in light mode', () => {
  // SPEC-design-system-v2-migration R5 — the meta line reads --muted-foreground
  // and the tiles' grounds are v2 tokens, so the pair is measured from the
  // pinned theme instead of Kare's composited glass pixels (the glass is gone,
  // R2): the Down tile's --danger-subtle fill, the tile's --background, and the
  // group panel's --card under a Not-monitored tile, in light AND dark.
  const tok = (mode: Mode, name: string) => oklchToRgb(v2Token(mode, name));
  it('the light rule reads --muted-foreground, and no .dark rule overrides it', () => {
    const rule = css.match(/(?<!\.dark\s)\.app-grid-tool-uptime\s*\{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/color:\s*var\(--muted-foreground\)/);
    expect(css).not.toMatch(/\.dark \.app-grid-tool-uptime\s*\{/);
  });

  it('A351 — DOWN-tile uptime meta reads >=4.5:1 over the --danger-subtle fill (was 4.07 on the pink glass)', () => {
    for (const mode of ['light', 'dark'] as const)
      expect(contrast(tok(mode, '--muted-foreground'), tok(mode, '--danger-subtle')), mode).toBeGreaterThanOrEqual(4.5);
  });

  it('A351 — UP-tile uptime meta stays >=4.5:1 on the tile and the panel', () => {
    for (const mode of ['light', 'dark'] as const)
      for (const g of ['--background', '--card'])
        expect(contrast(tok(mode, '--muted-foreground'), tok(mode, g)), `${mode} ${g}`).toBeGreaterThanOrEqual(4.5);
  });
});
