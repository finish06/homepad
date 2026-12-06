import { test, expect } from './fixtures';
import { enterArrange } from './mockApi';
import { DENSITIES, MODES, WIDTHS, measureTiles, openHistoryGrid, type Box, type TileBoxes } from './statusHistoryBoxes';

// SPEC-tile-status-history AC-005, TC-007 — "tile boxes match 18.15.1". The
// status became a button; on Compact and List its line and strip left the tile
// link for a sibling button laid over unseen copies. Not one tile, icon, name,
// status mark, status line or strip may move or resize for it, at any width,
// density or theme.
//
// What it is compared with: the same page while arranging. There the status
// is inert (AC-006) and the tile is 18.15.1's markup exactly: the line and
// the strip inside the link, the mark a role="img" span. Measuring both on
// the same machine keeps the check exact (±0.5px) wherever it runs: a stored
// baseline would hold one platform's font metrics, and the gate runs on
// macOS, in CI's Linux image and on the QA pods' Chrome sidecar. Each part is
// compared relative to its own tile (arranging may draw the group header
// differently, which moves whole tiles, not their parts), and each tile's own
// size is compared too.

test.use({ timezoneId: 'UTC' });

function rel(part: Box | null, tile: Box | null): Box | null {
  if (!part || !tile) return part;
  return { x: part.x - tile.x, y: part.y - tile.y, w: part.w, h: part.h };
}

function relative(t: Record<string, TileBoxes>) {
  const out: Record<string, Record<string, Box | null>> = {};
  for (const [app, parts] of Object.entries(t)) {
    out[app] = { tileSize: parts.tile ? { x: 0, y: 0, w: parts.tile.w, h: parts.tile.h } : null };
    for (const k of ['icon', 'name', 'mark', 'line', 'strip'] as const) out[app][k] = rel(parts[k], parts.tile);
  }
  return out;
}

for (const { w, h } of WIDTHS) {
  for (const density of DENSITIES) {
    for (const mode of MODES) {
      test(`tile boxes match 18.15.1 — ${w} ${density} ${mode}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: mode });
        await openHistoryGrid(page, { w, h, density });
        // The feature is on: the status is a button.
        await expect(page.locator('button[aria-label^="Status for "]').first()).toBeAttached();
        const withPanel = relative(await measureTiles(page));
        await enterArrange(page);
        await expect(page.locator('button[aria-label^="Status for "]')).toHaveCount(0);
        await page.waitForTimeout(100);
        const inert = relative(await measureTiles(page));

        expect(Object.keys(withPanel).sort()).toEqual(Object.keys(inert).sort());
        for (const [app, parts] of Object.entries(inert)) {
          for (const [part, b] of Object.entries(parts)) {
            const g = withPanel[app][part];
            // On Compact and List the inert mark is a 1px assistive-tech span
            // (measured as null); with the panel it is the button itself.
            if (part === 'mark' && density !== 'large') continue;
            if (b === null) {
              expect(g, `${app} ${part} appeared`).toBeNull();
              continue;
            }
            expect(g, `${app} ${part} is gone`).not.toBeNull();
            for (const k of ['x', 'y', 'w', 'h'] as const) {
              expect(Math.abs(g![k] - b[k]), `${app} ${part} ${k}: ${g![k]} vs 18.15.1 ${b[k]}`).toBeLessThanOrEqual(0.5);
            }
          }
        }
      });
    }
  }
}
