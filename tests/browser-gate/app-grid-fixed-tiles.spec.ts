import { test, expect } from './fixtures';
import { mockApi, makeBoxes } from './mockApi';

// SPEC-app-grid Amendment A1 (fixed-width tile layout) — real-browser gate.
//
// A1 corrects the 1fr regression: a tool tile must be the SAME fixed pixel width
// in every box regardless of the box's --w, boxes are content-sized and pack with
// flex-wrap, and the tile is a fixed-height module so 1- and 2-line names don't
// make tiles jump. These are layout/paint properties jsdom cannot see (no layout
// engine), so — exactly like the #35 gate — only a real Chromium proves them.
//
// The four checks below ARE the A1 acceptance gate (dispatch PROCESS §browser-gate).
// Tests are named for the observed symptom, not a theorized cause (retro lesson).
//
// SPEC-box-layout-fill (M15) supersedes A1's fixed 190px track: tiles fill
// their box, at least the density's minimum (Large 176px), and boxes pack as
// whole columns of a tile-wide grid. The gates below are rewritten for that;
// the fixed-height module (Gate 4) is unchanged. The packing itself is
// box-layout-fill.spec.ts's.

test.describe('A1 fixed-tile layout', () => {
  // Gate 1 — two boxes the same number of columns wide have tiles of the same
  // width, never under the Large minimum (SPEC-box-layout-fill AC-014, AC-015).
  // (A1's "the same width in every box" is superseded: D-18.)
  test('tiles in two one-column boxes are the same pixel width, at least 176px', async ({
    page,
  }) => {
    const { services, categories } = makeBoxes([
      { width: 3, tools: ['Plex'] },
      { width: 6, tools: ['Grafana'] },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const boxes = page.getByTestId('app-grid-box');
    await expect(boxes).toHaveCount(2);
    const w1 = await boxes.nth(0).getByTestId('tool-link').first().boundingBox();
    const w4 = await boxes.nth(1).getByTestId('tool-link').first().boundingBox();
    expect(w1).not.toBeNull();
    expect(w4).not.toBeNull();
    // One app each: one column each, so the same tile width (sub-pixel slack).
    expect(Math.abs(w1!.width - w4!.width)).toBeLessThanOrEqual(1);
    expect(w1!.width).toBeGreaterThanOrEqual(176);
  });

  // Gate 2 — two consecutive width-3 boxes sit two-up at 1440px (AC-003-A2). Each
  // is 634px; two + the 16px page gap = 1284px, which clears 1440 comfortably.
  test('two width-3 boxes sit two-up at 1440px', async ({ page }) => {
    const { services, categories } = makeBoxes([
      { width: 3, tools: ['Plex', 'Sonarr', 'Radarr'] },
      { width: 3, tools: ['Grafana', 'Prometheus', 'Loki'] },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const boxes = page.getByTestId('app-grid-box');
    await expect(boxes).toHaveCount(2);
    const a = await boxes.nth(0).boundingBox();
    const b = await boxes.nth(1).boundingBox();
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    // Same row → tops aligned, and the second sits to the RIGHT of the first.
    expect(Math.abs(a!.y - b!.y)).toBeLessThanOrEqual(2);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width - 1);
  });

  // Gate 3 — at 1280 (5 columns in Large) two 3-across boxes don't fit side by
  // side: the second narrows to the 2 columns left, since that puts it higher
  // and keeps it within 4 rows (SPEC-box-layout-fill §3.2). Never a horizontal
  // page scroll (D-3).
  test('at 1280px the second box narrows into the space beside the first, with no horizontal page scroll', async ({
    page,
  }) => {
    const { services, categories } = makeBoxes([
      { width: 6, tools: ['Plex', 'Sonarr', 'Radarr'] },
      { width: 12, tools: ['Grafana', 'Prometheus', 'Loki'] },
    ]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const boxes = page.getByTestId('app-grid-box');
    await expect(boxes).toHaveCount(2);
    const a = await boxes.nth(0).boundingBox();
    const b = await boxes.nth(1).boundingBox();
    // Beside the first, at the same top, and narrower than the first.
    expect(Math.abs(b!.y - a!.y)).toBeLessThanOrEqual(1);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width);
    expect(b!.width).toBeLessThan(a!.width);
    // No horizontal page scroll — the killer UX D-3 forbids.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // Gate 5 — a box set to 4 tiles across shows exactly 4 in its top row
  // (SPEC-box-layout-fill AC-010, AC-016). Regression guard from A1: a 1px box
  // border once dropped the 4th tile to row 2. A Half span (6) maps to 4.
  test('a box set to 4 tiles across packs exactly 4 tiles across its top row', async ({ page }) => {
    const { services, categories } = makeBoxes([
      { width: 6, tools: ['Plex', 'Jellyfin', 'Sonarr', 'Radarr', 'Tautulli'] },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const tools = page.getByTestId('tool-link');
    await expect(tools).toHaveCount(5);
    const tops = await tools.evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().top)),
    );
    const topRow = Math.min(...tops);
    const inTopRow = tops.filter((t) => Math.abs(t - topRow) <= 2).length;
    expect(inTopRow).toBe(4);
  });

  // Gate 4 — a 1-line-name tile and a 2-line-name tile are the SAME height (D-2:
  // name block reserves 2 lines on every tile, fixed min-height:120px), so tiles
  // never jump. "ArchiveTeam Warrior1" wraps to two lines; "Plex" stays one.
  test('a 1-line-name tile and a 2-line-name tile are the same height', async ({ page }) => {
    const { services, categories } = makeBoxes([
      { width: 4, tools: ['Plex', 'ArchiveTeam Warrior1'] },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page, services, categories, 'member');
    await page.goto('/');

    const tools = page.getByTestId('tool-link');
    await expect(tools).toHaveCount(2);
    const short = await tools.nth(0).boundingBox();
    const long = await tools.nth(1).boundingBox();
    expect(short).not.toBeNull();
    expect(long).not.toBeNull();
    // Identical height — no jump between a 1-line and a 2-line label.
    expect(Math.abs(short!.height - long!.height)).toBeLessThanOrEqual(1);
  });
});
