import { test, expect } from './fixtures';
import { mockApi, makeCategorized } from './mockApi';
import { chooseFromGearMenu } from './menus';

// #955 item 5 — the Compact / List status button is laid over the unseen
// status line in its tile link (useStatusOverlay). It was placed only in the
// tile's own layout effect, which React runs before the grid's (useBoxPack):
// against the unpacked row, so the button sat where the line was before the
// pack until the ResizeObserver step before the next paint. A script reading
// in that gap saw it off the line (health-triage.spec.ts, 1280 List, x=1522).
// Now the grid re-places every overlay after a pack that changed something.
//
// This reads in exactly that gap. A MutationObserver's callback is a
// microtask queued by the commit's first DOM write, before any layout effect
// runs; a microtask it queues runs after every microtask the commit queued.
// So the check sees the commit's end state, with nothing painted and no
// ResizeObserver run in between.

type Miss = { name: string; dx: number; dw: number };

function installCheck() {
  const w = window as unknown as { __overlayChecks: number; __overlayMisses: Miss[] };
  w.__overlayChecks = 0;
  w.__overlayMisses = [];
  const check = () => {
    for (const btn of document.querySelectorAll<HTMLElement>('.app-grid-tool-statusbtn')) {
      const wrap = btn.closest('.app-grid-tool-wrap');
      const line = wrap?.querySelector('.app-grid-tool-statusslot');
      if (!wrap || !line) continue;
      const strip = wrap.querySelector('.uptime-sparkline.is-slot');
      const a = line.getBoundingClientRect();
      const s = strip?.getBoundingClientRect() ?? a;
      const want = { left: Math.min(a.left, s.left), right: Math.max(a.right, s.right) };
      const got = btn.getBoundingClientRect();
      w.__overlayChecks += 1;
      const dx = Math.abs(got.left - want.left);
      const dw = Math.abs(got.width - (want.right - want.left));
      if (dx > 0.5 || dw > 0.5) {
        w.__overlayMisses.push({ name: wrap.querySelector('[data-testid="tool-link"]')?.getAttribute('aria-label') ?? '?', dx, dw });
      }
    }
  };
  new MutationObserver((records) => {
    const added = records.some((r) =>
      Array.from(r.addedNodes).some(
        (n) => n instanceof Element && (n.matches('.app-grid-tool-statusbtn') || n.querySelector('.app-grid-tool-statusbtn')),
      ),
    );
    if (added) queueMicrotask(check);
  }).observe(document, { childList: true, subtree: true });
}

for (const density of ['list', 'compact'] as const) {
  for (const width of [1280, 1440]) {
    test(`${density} at ${width}: each status button is on its line in the commit that draws the grid`, async ({ page }) => {
      await page.addInitScript(installCheck);
      await page.setViewportSize({ width, height: 900 });
      // Boxes of different widths, so the pack narrows most of them.
      const { services, categories } = makeCategorized(4, 4);
      categories.forEach((c, i) => (c.gridWidth = [6, 3, 3, 4][i]));
      await mockApi(page, services, categories, 'member', density);
      await page.goto('/');
      await expect(page.getByTestId('tile-status').first()).toBeVisible();
      const r = await page.evaluate(() => {
        const w = window as unknown as { __overlayChecks: number; __overlayMisses: Miss[] };
        return { checks: w.__overlayChecks, misses: w.__overlayMisses };
      });
      expect(r.checks, 'the check ran on the commit that drew the buttons').toBeGreaterThan(0);
      expect(r.misses).toEqual([]);
    });

    // Leaving arrange mode is a later commit that both re-packs the grid
    // (arranging packs every box, view mode only the shown ones) and draws
    // the status buttons again (they are inert while arranging).
    test(`${density} at ${width}: leaving arrange mode, each status button is on its line in that commit`, async ({ page }) => {
      await page.addInitScript(installCheck);
      await page.setViewportSize({ width, height: 900 });
      const { services, categories } = makeCategorized(4, 4);
      categories.forEach((c, i) => (c.gridWidth = [6, 3, 3, 4][i]));
      services[0].favorite = true; // a Favorites box in view mode, so the packs differ
      await mockApi(page, services, categories, 'admin', density);
      await page.goto('/');
      await expect(page.getByTestId('tile-status').first()).toBeVisible();
      await chooseFromGearMenu(page, 'gear-edit-dashboard');
      await expect(page.getByTestId('arrange-toolbar')).toBeVisible();
      await page.evaluate(() => {
        const w = window as unknown as { __overlayChecks: number; __overlayMisses: Miss[] };
        w.__overlayChecks = 0;
        w.__overlayMisses = [];
      });
      await page.getByTestId('exit-edit-mode').click();
      await expect(page.getByTestId('tile-status').first()).toBeVisible();
      const r = await page.evaluate(() => {
        const w = window as unknown as { __overlayChecks: number; __overlayMisses: Miss[] };
        return { checks: w.__overlayChecks, misses: w.__overlayMisses };
      });
      expect(r.checks, 'the check ran on the commit that drew the buttons again').toBeGreaterThan(0);
      expect(r.misses).toEqual([]);
    });
  }
}
