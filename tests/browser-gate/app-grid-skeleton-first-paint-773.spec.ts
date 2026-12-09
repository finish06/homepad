import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { INFO_ON, mockWidgets } from './widgetMocks';

// #773 — the App Grid skeleton painted its two half boxes STACKED, then put
// them side by side a frame later (Kare: CLS 0.137–0.173 at 768–1440). The
// skeleton sized each box from a JS width read at mount. With classic
// scrollbars that read is the width BEFORE the skeleton makes the page tall
// enough to scroll; the scrollbar then takes ~15px, two half boxes no longer
// fit one row, and only the ResizeObserver's re-render fixed it.
//
// The existing AC-003 gate (app-grid-skeleton.spec.ts) starts counting after
// the skeleton is up, and Playwright hides scrollbars by default, so it never
// saw this. This file shows classic scrollbars and measures from the very
// first frame the skeleton paints.

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const SHAPE_KEY = 'homepad.gridShape';

type Rect = { x: number; y: number; w: number };

// Kare's setup: an adult, the widget catalog (two boxes), compact tiles,
// clock and weather on, on a returning visit with the caches matching.
async function setup(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await mockWidgets(page, { role: 'admin', density: 'compact', info: INFO_ON });
  await page.addInitScript(() => {
    // Classic 15px scrollbars, as on Windows, Linux and a mouse-driven Mac.
    // The document is empty when this runs, so add it once the head exists.
    const style = document.createElement('style');
    style.textContent = '::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#999}';
    const addStyle = () => {
      if (!style.isConnected && document.head) document.head.appendChild(style);
    };
    const w = window as unknown as { __first: { x: number; y: number; w: number }[] | null };
    w.__first = null;
    // The skeleton's geometry in the first frame it is in the DOM: read in the
    // same task React commits it, before anything can re-render it.
    new MutationObserver((_, mo) => {
      addStyle();
      const boxes = document.querySelectorAll('[data-testid="app-grid-loading"] .app-grid-box');
      if (boxes.length === 0) return;
      w.__first = Array.from(boxes).map((b) => {
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) };
      });
      mo.disconnect();
    }).observe(document, { childList: true, subtree: true });
    // #842 — the same for the LOADED grid: its geometry in the first frame it
    // is in the DOM, before the ResizeObserver's re-render can fix it.
    const g = window as unknown as { __gridFirst: { x: number; y: number; w: number }[] | null };
    g.__gridFirst = null;
    new MutationObserver((_, mo) => {
      addStyle();
      const boxes = document.querySelectorAll('[data-testid="app-grid"] > .app-grid-box');
      if (boxes.length === 0) return;
      g.__gridFirst = Array.from(boxes).map((b) => {
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) };
      });
      mo.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  let release: (() => void) | null = null;
  let held: Promise<void> | null = null;
  // Held routes registered after the mock win; they pass on to it.
  for (const glob of ['**/api/services', '**/api/widgets/info']) {
    await page.route(glob, async (route) => {
      if (held) await held;
      await route.fallback();
    });
  }
  return {
    hold() {
      held = new Promise<void>((r) => (release = r));
    },
    release() {
      release?.();
      held = null;
    },
  };
}

const boxRects = (page: Page, sel: string) =>
  page.evaluate(
    (s) =>
      Array.from(document.querySelectorAll(s)).map((b) => {
        const r = b.getBoundingClientRect();
        return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) };
      }),
    sel,
  );

for (const width of [768, 1100, 1440]) {
  test(`${width}px, classic scrollbars: the skeleton's first frame is the loaded grid's geometry`, async ({
    page,
  }) => {
    const api = await setup(page, width);
    await page.goto('/');
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY), { timeout: 3000 }).not.toBeNull();
    const real: Rect[] = await boxRects(page, '[data-testid="app-grid"] > .app-grid-box');
    // The case only means something when the scrollbar really takes width.
    expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0);
    // Two boxes. (Before SPEC-box-layout-fill they were two half boxes side
    // by side; packed, they sit where §3.3 puts them, which is what the
    // first-frame comparison below checks.)
    expect(real).toHaveLength(2);

    api.hold();
    await page.reload();
    await expect(page.getByTestId('app-grid-loading')).toBeVisible();
    const first = (await page.evaluate(() => (window as unknown as { __first: Rect[] | null }).__first))!;
    expect(first, 'the skeleton was seen in its first frame').not.toBeNull();
    for (let i = 0; i < real.length; i++) {
      // Rows are measured from the first box: the header and health card above
      // may still settle by a few px, and that is not the grid's shift.
      expect(first[i].y - first[0].y, `box ${i + 1} row, first frame`).toBe(real[i].y - real[0].y);
      expect(first[i].x, `box ${i + 1} left, first frame`).toBe(real[i].x);
      expect(Math.abs(first[i].w - real[i].w), `box ${i + 1} width, first frame`).toBeLessThanOrEqual(1);
    }
    // And the swap to the loaded grid keeps every box where the skeleton put it.
    const skel: Rect[] = await boxRects(page, '[data-testid="app-grid-loading"] .app-grid-box');
    api.release();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    const loaded: Rect[] = await boxRects(page, '[data-testid="app-grid"] > .app-grid-box');
    for (let i = 0; i < loaded.length; i++) {
      expect(skel[i].y - skel[0].y).toBe(loaded[i].y - loaded[0].y);
      expect(skel[i].x).toBe(loaded[i].x);
      expect(Math.abs(skel[i].w - loaded[i].w)).toBeLessThanOrEqual(1);
    }
    // No page-level layout-shift sum here: under load the header row can grow
    // 4-5px as its right-hand controls arrive, which moves the whole page and
    // is not the grid's doing. The box geometry above is the grid's claim.
  });
}

// #842 — with no saved shape (first visit, cleared storage, another user's
// cache) the loaded grid sized its boxes in px from the width AppGrid read at
// mount. With classic scrollbars that read can come before the page is tall
// enough to scroll; the scrollbar then takes ~15px, two half boxes no longer
// fit one row, and they painted stacked until the ResizeObserver's re-render
// put them side by side. Under load that re-render lands after the data, so
// here the observer's reports are held back for a moment, which opens the
// same window every time. The floors are CSS now, as in the skeleton, so the
// loaded grid's first frame is already its settled geometry.
for (const width of [768, 1100, 1440]) {
  test(`${width}px, classic scrollbars, no saved shape: the loaded grid's first frame is its settled geometry`, async ({
    page,
  }) => {
    await setup(page, width);
    await page.goto('/');
    await expect(page.getByTestId('app-grid')).toBeVisible();
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), SHAPE_KEY), { timeout: 3000 }).not.toBeNull();
    const real: Rect[] = await boxRects(page, '[data-testid="app-grid"] > .app-grid-box');
    expect(await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0);
    expect(real).toHaveLength(2);

    // No saved shape, and a ResizeObserver that reports late, as on a busy page.
    await page.evaluate((k) => localStorage.removeItem(k), SHAPE_KEY);
    await page.addInitScript(() => {
      const Real = window.ResizeObserver;
      window.ResizeObserver = class extends Real {
        constructor(cb: ResizeObserverCallback) {
          super((entries, ro) => setTimeout(() => cb(entries, ro), 1000));
        }
      };
    });
    await page.reload();
    await expect(page.getByTestId('app-grid')).toBeVisible();
    const first = (await page.evaluate(() => (window as unknown as { __gridFirst: Rect[] | null }).__gridFirst))!;
    expect(first, 'the loaded grid was seen in its first frame').not.toBeNull();
    expect(first).toHaveLength(real.length);
    for (let i = 0; i < real.length; i++) {
      expect(first[i].y - first[0].y, `box ${i + 1} row, first frame`).toBe(real[i].y - real[0].y);
      expect(first[i].x, `box ${i + 1} left, first frame`).toBe(real[i].x);
      expect(Math.abs(first[i].w - real[i].w), `box ${i + 1} width, first frame`).toBeLessThanOrEqual(1);
    }
  });
}
