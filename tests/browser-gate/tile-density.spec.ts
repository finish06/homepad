import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { mockApi, makeStatusTiles, enterArrange } from './mockApi';
import { chooseFromAccountMenu } from './menus';

// SPEC-tile-density — the v16 density switch, real-browser GATE.
//
// Density is layout + paint: WHERE the status dot lands (the fixed right rail, not
// top-left), that it HOLDS that rail down a column of tiles (the whole point — "a
// column of tiles scans as a column of dots"), and that the tile reshapes per
// density. jsdom has none of layout/paint, so — like the #35 / SPEC-242 gates —
// only a real Chromium proves these. Named for the observed symptom, not a cause.

// Pin the device density before the app boots (per-device localStorage, OQ-9).
async function setDensity(page: Page, density: 'large' | 'compact' | 'list') {
  await page.addInitScript((d) => localStorage.setItem('homepad:tile-density', d), density);
}

function tile(page: Page, name: string) {
  return page.locator('.app-grid-tool-wrap', { hasText: name });
}


// SPEC-density-to-my-settings — the density switch moved off the dashboard and
// into My settings, so the gate has to open the panel to reach it. Everything
// these tests assert about the GRID is unchanged; only the route to the control
// moved.
async function openDensityControl(page: import('@playwright/test').Page) {
  await chooseFromAccountMenu(page, 'menu-my-settings');
  await page.getByTestId('density-toggle').waitFor();
}

async function closeSettings(page: import('@playwright/test').Page) {
  await page.getByTestId('settings-close').click();
  await page.getByTestId('settings-panel').waitFor({ state: 'detached' });
}

type Box = { x: number; y: number; width: number; height: number };

test.describe('SPEC-tile-density — the density switch', () => {
  test('a fresh device defaults to Compact and the switch reflects it', async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP']);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', null); // null → do NOT seed density
    await page.goto('/');
    await expect(page.locator('.app-grid')).toHaveAttribute('data-density', 'compact');
    await openDensityControl(page);
    await expect(page.getByRole('radio', { name: /compact/i })).toHaveAttribute('aria-checked', 'true');
  });

  // SPEC-design-system-v2-migration R5 (U-1, §3.1) — the right-rail dot is
  // gone: compact's status line leads with the tier's symbol and word, and the
  // status mark stays in the DOM, for assistive tech only (clipped to 1px).
  test('compact leads the status line with the symbol and word; the line is the status button', async ({
    page,
  }) => {
    const { services, categories } = makeStatusTiles(['UP', 'DEGRADED', 'DOWN', 'NOT_MONITORED']);
    await setDensity(page, 'compact');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', 'compact');
    await page.goto('/');

    const wraps = page.locator('.app-grid-tool-wrap');
    await expect(wraps).toHaveCount(4);
    const want: Record<string, string> = { UP: '✓\uFE0E Online', DEGRADED: '▲\uFE0E Slow', DOWN: '✕\uFE0E Down', NOT_MONITORED: '?\uFE0E Not monitored' };
    for (const [state, words] of Object.entries(want)) {
      const wrap = tile(page, `App ${state}`);
      await expect(wrap.getByTestId('tile-statusline')).toContainText(words);
      // SPEC-tile-status-history (#719) — for an adult the status line (and
      // strip) is the status button, named with the status; the 1px mark for
      // assistive tech is what a kid or someone arranging still gets.
      const mark = wrap.getByTestId('tile-status');
      await expect(mark).toHaveJSProperty('tagName', 'BUTTON');
      await expect(mark).toHaveAttribute('aria-label', new RegExp(`^Status for App ${state}: `));
      await expect(mark.getByTestId('tile-statusline')).toContainText(words);
    }
  });

  // SPEC-242 D-1a (re-measured 2026-09-13): the favorite ★ must not overlap
  // the tile's status read in the horizontal densities. R5: that read is the
  // status line's symbol and word now (the right-rail dot is gone), so the ★
  // is checked against the line's text instead of the dot.
  for (const density of ['compact', 'list'] as const) {
    test(`the favorite ★ does not overlap the status line in ${density}`, async ({ page }) => {
      const { services, categories } = makeStatusTiles(['UP']);
      services[0].favorite = true;
      await setDensity(page, density);
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockApi(page, services, categories, 'member', density);
      await page.goto('/');
      const wrap = page.locator('.app-grid-tool-wrap').first();

      const overlaps = (a: Box, b: Box) =>
        !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

      // v29 — this property now has to hold in BOTH modes, so it is checked twice
      // rather than relocated. The fixture tile is favorited, so in the browsing
      // view the corner is occupied by the inert ★ INDICATOR; in arrange mode it
      // is the button. Only checking one would leave the other free to regress.
      // The line's text box (a Range), not the element: the element spans the
      // text block, the words are what must stay clear.
      const lineText = () =>
        wrap.getByTestId('tile-statusline').evaluate((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          const b = r.getBoundingClientRect();
          return { x: b.x, y: b.y, width: b.width, height: b.height };
        });
      const pipBrowse = await lineText();
      const indicator = await wrap.getByTestId('tile-favorite-indicator').boundingBox();
      expect(indicator, 'a favorited tile must still show the inert ★ while browsing').not.toBeNull();
      expect(pipBrowse).not.toBeNull();
      expect(
        overlaps(indicator!, pipBrowse!),
        `browsing: ★ indicator ${JSON.stringify(indicator)} overlaps the status line ${JSON.stringify(pipBrowse)}`,
      ).toBe(false);

      await enterArrange(page);
      const star = await wrap.getByTestId('tile-favorite').boundingBox();
      const pip = await lineText();
      expect(star).not.toBeNull();
      expect(pip).not.toBeNull();
      expect(
        overlaps(star!, pip!),
        `arrange: ★ ${JSON.stringify(star)} overlaps the status line ${JSON.stringify(pip)}`,
      ).toBe(false);
    });
  }

  test('the compact status line degrades gracefully with no response-time field', async ({ page }) => {
    // Fixture services carry no responseTimeMs → the line must read the state word
    // alone, never a fabricated "-- ms" placeholder (AC-DEN-009).
    const { services, categories } = makeStatusTiles(['UP']);
    await setDensity(page, 'compact');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', 'compact');
    await page.goto('/');

    const line = tile(page, 'App UP').getByTestId('tile-statusline');
    // R5 (U-1): the tier's symbol leads the word.
    await expect(line).toHaveText('✓\uFE0E Online');
    await expect(line).not.toContainText('ms');
    await expect(line).not.toContainText('--');
  });

  test('switching to List reshapes the grid to a single full-width column', async ({ page }) => {
    const { services, categories } = makeStatusTiles(['UP', 'UP']);
    await setDensity(page, 'compact');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', 'compact');
    await page.goto('/');

    await openDensityControl(page);
    await page.getByRole('radio', { name: /list/i }).click();
    // AC-003 — the grid re-renders live, with the panel still open.
    await expect(page.locator('.app-grid')).toHaveAttribute('data-density', 'list');
    await closeSettings(page);
    // One column: the two rows share an x and stack (different y).
    const a = await tile(page, 'App UP').first().getByTestId('tool-link').boundingBox();
    const b = await tile(page, 'App UP').nth(1).getByTestId('tool-link').boundingBox();
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(Math.abs(a!.x - b!.x)).toBeLessThanOrEqual(2);
    expect(b!.y).toBeGreaterThan(a!.y + a!.height - 2);
  });

  test('Large keeps the status mark top-left (density is a real switch, not a rename)', async ({
    page,
  }) => {
    const { services, categories } = makeStatusTiles(['UP']);
    await setDensity(page, 'large');
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member', 'large');
    await page.goto('/');

    const link = await tile(page, 'App UP').getByTestId('tool-link').boundingBox();
    const pip = await tile(page, 'App UP').getByTestId('tile-status').boundingBox();
    expect(link).not.toBeNull();
    expect(pip).not.toBeNull();
    // Top-left: within ~10px of the tile origin (the SPEC-242 legacy placement).
    expect(pip!.x - link!.x).toBeLessThanOrEqual(10);
    expect(pip!.y - link!.y).toBeLessThanOrEqual(10);
    // No status line in the large tile.
    await expect(tile(page, 'App UP').getByTestId('tile-statusline')).toHaveCount(0);
  });
});
