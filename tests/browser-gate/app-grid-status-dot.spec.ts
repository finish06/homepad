import { test, expect } from './fixtures';
import { mockApi, makeStatusTiles, enterArrange } from './mockApi';

// SPEC-242 — per-tile status dot on the App Grid, real-browser GATE.
//
// The dot's contract is almost entirely paint + hit-test: WHERE it lands (top-left,
// clear of the favorite ★), what COLOUR each state paints, and that it adds no
// layout (the 120px tile height must not budge). jsdom has no layout engine and no
// computed paint, so — like the #35 / A1 gates — only a real Chromium proves these.
// Tests are named for the observed symptom, not a theorized cause (retro lesson).

const STATES = ['UP', 'DOWN', 'DEGRADED', 'UNKNOWN', 'NOT_MONITORED'];

// One tile-status locator per state (tiles are named "App {STATE}").
function dot(page: import('@playwright/test').Page, state: string) {
  return page
    .locator('.app-grid-tool-wrap', { hasText: `App ${state}` })
    .getByTestId('tile-status');
}

test.describe('SPEC-242 per-tile status dot', () => {
  // Gate 1 — the mark (a dot until R5, the tier's symbol since) sits in the tile's TOP-LEFT corner (8/8) and never overlaps
  // the favorite ★ (top-right). This is the whole point of D-1's top-left choice:
  // top-right is already taken by the star. Measured against real geometry.
  test('the status dot sits top-left of the tile and does not overlap the favorite star', async ({
    page,
  }) => {
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');
    // v29 — the ★ is a control only in arrange mode, and D-1's whole argument for
    // putting the dot top-LEFT is that top-right belongs to the star. That
    // collision is only possible where the star exists, so measure it there.
    await enterArrange(page);

    const wraps = page.locator('.app-grid-tool-wrap');
    await expect(wraps).toHaveCount(STATES.length);

    for (const state of STATES) {
      const wrap = page.locator('.app-grid-tool-wrap', { hasText: `App ${state}` });
      const tile = await wrap.getByTestId('tool-link').boundingBox();
      const pip = await dot(page, state).boundingBox();
      const star = await wrap.getByTestId('tile-favorite').boundingBox();
      expect(tile).not.toBeNull();
      expect(pip).not.toBeNull();
      expect(star).not.toBeNull();

      // Top-left inset ≈ 8px (R5: the symbol's line box at top 6 / left 9).
      expect(pip!.x - tile!.x).toBeGreaterThanOrEqual(6);
      expect(pip!.x - tile!.x).toBeLessThanOrEqual(10);
      expect(pip!.y - tile!.y).toBeGreaterThanOrEqual(6);
      expect(pip!.y - tile!.y).toBeLessThanOrEqual(10);

      // The pip lives in the LEFT half; the star in the RIGHT half — no overlap:
      // the pip's right edge is entirely left of the star's left edge.
      expect(pip!.x + pip!.width).toBeLessThan(star!.x);
    }
  });

  // Gate 2 — each state paints its OWN colour (AC-002..006). SPEC-design-system-
  // v2-migration R5 (U-1, §3.1): the mark is the tier's symbol in the tier's
  // text colour, and the tile itself carries the tier: Slow a --warning-border
  // rim, Down a --danger-border rim on --danger-subtle, Not monitored a dashed
  // --muted-foreground rim with no fill (the colour-blind-safe shape, AC-017).
  // Compared with each token as the browser resolves it, through a probe.
  test('each state paints its tier: the symbol\'s colour and the tile\'s rim and fill', async ({
    page,
  }) => {
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const token = (name: string, prop: 'color' | 'background-color' = 'color') =>
      page.evaluate(
        ([n, p]) => {
          const el = document.createElement('i');
          el.style.setProperty(p, `var(${n})`);
          document.body.append(el);
          const v = getComputedStyle(el).getPropertyValue(p);
          el.remove();
          return v;
        },
        [name, prop] as const,
      );
    const look = (state: string) =>
      page.locator('.app-grid-tool-wrap', { hasText: `App ${state}` }).evaluate((wrap) => {
        const mark = getComputedStyle(wrap.querySelector('[data-testid="tile-status"]')!);
        const tile = getComputedStyle(wrap.querySelector('[data-testid="tool-link"]')!);
        return { mark: mark.color, rim: tile.borderTopColor, rimStyle: tile.borderTopStyle, rimWidth: tile.borderTopWidth, fill: tile.backgroundColor };
      });

    expect((await look('UP')).mark).toBe(await token('--success-text'));
    expect((await look('DEGRADED')).mark).toBe(await token('--warning-text'));
    expect((await look('DOWN')).mark).toBe(await token('--danger-subtle-foreground'));
    expect((await look('UNKNOWN')).mark).toBe(await token('--muted-foreground'));
    expect((await look('NOT_MONITORED')).mark).toBe(await token('--muted-foreground'));

    expect((await look('DEGRADED')).rim).toBe(await token('--warning-border'));
    const down = await look('DOWN');
    expect(down.rim).toBe(await token('--danger-border'));
    expect(down.fill).toBe(await token('--danger-subtle', 'background-color'));
    const nm = await look('NOT_MONITORED');
    expect(nm.fill).toBe('rgba(0, 0, 0, 0)');
    expect(nm.rimStyle).toBe('dashed');
    expect(nm.rim).toBe(await token('--muted-foreground'));
    // AC-D03 — every tier's rim is the same 1px, so no tier resizes a tile.
    for (const st of STATES) expect((await look(st)).rimWidth, st).toBe('1px');
  });

  // Gate 3 — the pip adds NO layout height (AC-007). It's absolute + pointer-
  // events:none, so it's out of flow: the .app-grid-tool-wrap must be the EXACT
  // same height as the .app-grid-tool link it wraps — if the dot were in flow the
  // wrap would be taller. And every tile stays a uniform height (the dot never
  // pushes a name/sparkline down on one tile vs another).
  test('the status dot adds zero layout height — wrap height equals the tile height', async ({
    page,
  }) => {
    const { services, categories } = makeStatusTiles(STATES);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const wraps = page.locator('.app-grid-tool-wrap');
    await expect(wraps).toHaveCount(STATES.length);

    const tileHeights: number[] = [];
    for (const state of STATES) {
      const wrap = page.locator('.app-grid-tool-wrap', { hasText: `App ${state}` });
      const wrapBox = await wrap.boundingBox();
      const tileBox = await wrap.getByTestId('tool-link').boundingBox();
      expect(wrapBox).not.toBeNull();
      expect(tileBox).not.toBeNull();
      // The out-of-flow pip contributes no height: wrap == tile, to the pixel.
      expect(Math.abs(wrapBox!.height - tileBox!.height)).toBeLessThanOrEqual(1);
      tileHeights.push(Math.round(tileBox!.height));
    }
    // Uniform across every state — the dot never makes one tile taller (AC-008).
    expect(Math.max(...tileHeights) - Math.min(...tileHeights)).toBeLessThanOrEqual(1);
  });
});
