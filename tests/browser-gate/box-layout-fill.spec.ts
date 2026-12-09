import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { CALEB_BOARD, makeBoard, mockApi, type BoardBox } from './mockApi';
import { animationsDone, chooseFromGearMenu } from './menus';

// SPEC-box-layout-fill (M15) — the packed grid, measured in the built app.
//
// Classic scrollbars on (#518): Playwright's default --hide-scrollbars would
// hide the ~15px a scrollbar takes, which is exactly what can flip the column
// count near a threshold (AC-020).
//
// "The placement oracle" (§4): from the measured box rects, in list order, it
// rebuilds the column bottoms and checks that each box rests on them, at the
// smallest top any allowed width reaches (ties: wider, then leftmost).

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const CLASSIC = '::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#999}';
type Density = 'large' | 'compact' | 'list';
const MIN: Record<Density, number> = { large: 176, compact: 208, list: 320 };
const SHOTS = 'tests/screenshots/box-layout-fill';

async function open(page: Page, board: BoardBox[], vw: number, density: Density = 'large', role: 'admin' | 'member' = 'admin', h = 1000) {
  const { services, categories } = makeBoard(board);
  await page.setViewportSize({ width: vw, height: h });
  await page.addInitScript((css) => {
    const style = document.createElement('style');
    style.textContent = css;
    const add = () => (document.head ? document.head.appendChild(style) : setTimeout(add, 0));
    add();
  }, CLASSIC);
  await mockApi(page, services, categories, role, density);
  await page.goto('/');
  await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
}

type Geo = {
  cols: number;
  gridW: number;
  boxes: { title: string; x: number; y: number; w: number; h: number; headerH: number }[];
  scroll: number;
};
// Box rects relative to the grid, in DOM (list) order.
function geo(page: Page): Promise<Geo> {
  return page.evaluate(() => {
    const g = document.querySelector<HTMLElement>('[data-testid="app-grid"]')!;
    const gr = g.getBoundingClientRect();
    return {
      cols: Number(g.getAttribute('data-columns')),
      gridW: gr.width,
      scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      boxes: Array.from(g.querySelectorAll<HTMLElement>(':scope > .app-grid-box')).map((b) => {
        const r = b.getBoundingClientRect();
        return {
          title: b.querySelector('.app-grid-box-title')?.textContent ?? '',
          x: r.left - gr.left,
          y: r.top - gr.top,
          w: r.width,
          h: r.height,
          headerH: b.querySelector('.app-grid-box-header')!.getBoundingClientRect().height,
        };
      }),
    };
  });
}

// §3.2 — the widths a box may take, the same rules as appGridLayout.ts.
function widths(apps: number, setting: number, cols: number, density: Density): [number, number] {
  if (density === 'list') return [1, 1];
  const s = cols <= 3 ? 0 : setting;
  let want: number;
  if (apps === 0) return [Math.min(s || 2, 2, cols), Math.min(s || 2, 2, cols)];
  if (s === 0) {
    const c = Math.min(apps, cols);
    want = Math.ceil(apps / Math.ceil(apps / c));
  } else want = Math.min(s, apps, cols);
  const limit = Math.max(4, Math.ceil(apps / want));
  let least = want;
  for (let w = want - 1; w >= 1 && Math.ceil(apps / w) <= limit; w--) least = w;
  return [want, least];
}

// The board as the page lays it out: Favorites first when any app is starred.
function listOf(board: BoardBox[]): { apps: number; across: number }[] {
  const fav = board.reduce((n, b) => n + (b.fav ?? 0), 0);
  return [...(fav ? [{ apps: fav, across: 0 }] : []), ...board.map((b) => ({ apps: b.apps, across: b.across ?? 0 }))];
}

function oracle(g: Geo, board: BoardBox[], density: Density) {
  const cw = (g.gridW + 16) / g.cols - 16;
  const col = (px: number) => Math.round(px / (cw + 16));
  const bottom = new Array<number>(g.cols).fill(0);
  const list = listOf(board);
  expect(g.boxes).toHaveLength(list.length);
  g.boxes.forEach((b, i) => {
    const x = col(b.x);
    const w = Math.round((b.w + 16) / (cw + 16));
    // AC-002 — whole columns, ±1px.
    expect(Math.abs(b.x - x * (cw + 16)), `${b.title} left`).toBeLessThanOrEqual(1);
    expect(Math.abs(b.w - (w * cw + (w - 1) * 16)), `${b.title} width`).toBeLessThanOrEqual(1);
    const [want, least] = widths(list[i].apps, list[i].across, g.cols, density);
    expect(w, `${b.title} within its widths`).toBeLessThanOrEqual(want);
    expect(w).toBeGreaterThanOrEqual(least);
    // Rests on the column bottoms under it.
    const top = Math.max(...bottom.slice(x, x + w));
    expect(Math.abs(b.y - top), `${b.title} rests on the boxes below`).toBeLessThanOrEqual(1);
    // No allowed (x', w') is strictly higher; on a tie, a wider one or (same
    // width) one further left would have won.
    for (let ww = want; ww >= least; ww--)
      for (let xx = 0; xx + ww <= g.cols; xx++) {
        const t = Math.max(...bottom.slice(xx, xx + ww));
        expect(t, `${b.title}: (${xx}, ${ww}) is higher`).toBeGreaterThanOrEqual(top - 1);
        if (Math.abs(t - top) <= 1) {
          expect(ww < w || (ww === w && xx >= x), `${b.title}: (${xx}, ${ww}) ties and comes first`).toBe(true);
        }
      }
    bottom.fill(b.y + b.h + 16, x, x + w);
  });
}

function noOverlap(g: Geo) {
  for (let i = 0; i < g.boxes.length; i++)
    for (let j = i + 1; j < g.boxes.length; j++) {
      const a = g.boxes[i];
      const b = g.boxes[j];
      const xs = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1;
      const ys = a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
      expect(xs && ys, `${a.title} overlaps ${b.title}`).toBe(false);
    }
  for (const b of g.boxes) expect(b.x + b.w).toBeLessThanOrEqual(g.gridW + 1);
  expect(g.scroll).toBeLessThanOrEqual(0);
}

// A 12-box board with mixed settings and counts.
const TWELVE: BoardBox[] = Array.from({ length: 12 }, (_, i) => ({
  name: `Box ${i + 1}`,
  apps: [1, 7, 3, 12, 0, 5, 2, 9, 4, 17, 6, 1][i],
  across: [0, 3, 1, 4, 0, 2, 6, 0, 5, 2, 0, 3][i],
}));

test.describe('packing (AC-001 – AC-008, AC-060)', () => {
  for (const density of ['large', 'compact', 'list'] as const) {
    test(`the column count is the formula at every width (${density}, AC-001)`, async ({ page }) => {
      await open(page, CALEB_BOARD, 768, density);
      for (const vw of [768, 1024, 1280, 1440, 1920, 2560, 3840]) {
        await page.setViewportSize({ width: vw, height: 1000 });
        await expect
          .poll(async () => {
            const g = await geo(page);
            return g.cols === Math.max(1, Math.floor((g.gridW + 16) / (MIN[density] + 48)));
          })
          .toBe(true);
      }
    });
  }

  test("Caleb's board at 1920 Large lands as §3.3 (AC-003, AC-005, TC-001)", async ({ page }) => {
    await open(page, CALEB_BOARD, 1920);
    const g = await geo(page);
    expect(g.cols).toBe(7);
    const cw = (g.gridW + 16) / 7 - 16;
    const at = (t: string) => {
      const b = g.boxes.find((x) => x.title === t)!;
      return [Math.round(b.x / (cw + 16)), Math.round((b.w + 16) / (cw + 16))];
    };
    expect(at('Favorites')).toEqual([0, 3]);
    expect(at('External')).toEqual([3, 2]);
    expect(at('Media')).toEqual([5, 2]);
    expect(at('Network')).toEqual([0, 3]);
    expect(at('Tools')).toEqual([3, 2]); // narrowed from 4: higher under External
    expect(at('Home')).toEqual([0, 2]);
    // A later box sits higher than an earlier one: Media (list 3rd) at the top.
    expect(g.boxes.find((b) => b.title === 'Media')!.y).toBe(0);
    oracle(g, CALEB_BOARD, 'large');
    await page.screenshot({ path: `${SHOTS}/step-01-caleb-1920-large-light.png`, fullPage: true });
  });

  for (const [vw, density] of [
    [1024, 'large'],
    [1440, 'large'],
    [1440, 'compact'],
    [1920, 'compact'],
    [2560, 'large'],
    [2560, 'compact'],
  ] as const) {
    test(`the placement oracle passes for three boards at ${vw} ${density} (AC-003, AC-008)`, async ({ page }) => {
      for (const board of [CALEB_BOARD, TWELVE]) {
        await open(page, board, vw, density);
        const g = await geo(page);
        oracle(g, board, density);
        noOverlap(g);
        // AC-008 — the same inputs give the same layout.
        await page.reload();
        await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
        expect((await geo(page)).boxes).toEqual(g.boxes);
      }
    });
  }

  test('no overlap and no horizontal scroll across the width sweep (AC-004, AC-015)', async ({ page }) => {
    for (const density of ['large', 'compact', 'list'] as const) {
      await open(page, TWELVE, 641, density);
      for (const vw of [641, 700, 768, 900, 1024, 1280, 1366, 1440, 1536, 1728, 1920, 2560, 3440, 3840]) {
        await page.setViewportSize({ width: vw, height: 1000 });
        await expect.poll(async () => (await geo(page)).cols).toBe(
          Math.max(1, Math.floor(((await geo(page)).gridW + 16) / (MIN[density] + 48))),
        );
        const g = await geo(page);
        noOverlap(g);
        // AC-015 — no tile narrower than the density's minimum.
        const narrowest = await page.evaluate(() =>
          Math.min(...Array.from(document.querySelectorAll('[data-testid="app-grid"] .app-grid-tool'), (t) => t.getBoundingClientRect().width)),
        );
        expect(narrowest, `${density} at ${vw}`).toBeGreaterThanOrEqual(MIN[density] - 0.5);
      }
    }
  });

  test('at C ≤ 3 every box is Auto; from C = 4 the settings apply (AC-060, TC-016)', async ({ page }) => {
    await open(page, CALEB_BOARD, 768);
    let g = await geo(page);
    expect(g.cols).toBe(3);
    oracle(g, CALEB_BOARD, 'large');
    // No hole taller than one tile row in any column.
    const cw = (g.gridW + 16) / 3 - 16;
    for (let c = 0; c < 3; c++) {
      const inCol = g.boxes
        .filter((b) => Math.round(b.x / (cw + 16)) <= c && c < Math.round((b.x + b.w + 16) / (cw + 16)))
        .sort((a, b) => a.y - b.y);
      for (let i = 1; i < inCol.length; i++) expect(inCol[i].y - (inCol[i - 1].y + inCol[i - 1].h)).toBeLessThanOrEqual(124 + 16);
    }
    await page.screenshot({ path: `${SHOTS}/step-10-ipad768-large-light.png`, fullPage: true });
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect.poll(async () => (await geo(page)).cols).toBe(4);
    g = await geo(page);
    const cw4 = (g.gridW + 16) / 4 - 16;
    const ext = g.boxes.find((b) => b.title === 'External')!;
    expect(Math.round((ext.w + 16) / (cw4 + 16))).toBe(1);
    oracle(g, CALEB_BOARD, 'large');
  });

  test('phone: a list-order stack, two tiles across (AC-007, TC-005)', async ({ page }) => {
    for (const vw of [360, 390, 640]) {
      await open(page, CALEB_BOARD, vw);
      const g = await geo(page);
      let y = -1;
      for (const b of g.boxes) {
        expect(Math.abs(b.x)).toBeLessThanOrEqual(1);
        expect(b.y).toBeGreaterThan(y);
        y = b.y;
      }
      expect(g.scroll).toBeLessThanOrEqual(0);
      const lefts = await page
        .getByTestId('app-grid-box')
        .nth(1)
        .locator('.app-grid-tool')
        .evaluateAll((ts) => new Set(ts.map((t) => Math.round(t.getBoundingClientRect().left))).size);
      expect(lefts).toBe(2);
      if (vw === 390) await page.screenshot({ path: `${SHOTS}/step-07-phone-390-light.png`, fullPage: true });
    }
  });
});

test.describe('tiles fill their box (AC-014, AC-016, AC-018)', () => {
  for (const density of ['large', 'compact', 'list'] as const)
    for (const vw of [768, 1440, 2560])
      test(`tiles reach both inner edges, equal widths, as many as the box's columns: ${density} ${vw}`, async ({ page }) => {
        await open(page, CALEB_BOARD, vw, density);
        const g = await geo(page);
        const cw = (g.gridW + 16) / g.cols - 16;
        const rows = await page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>('[data-testid="app-grid"] > .app-grid-box')).map((b) => {
            const r = b.getBoundingClientRect();
            const tiles = Array.from(b.querySelectorAll<HTMLElement>('.app-grid-tool-wrap'), (t) => t.getBoundingClientRect());
            return { left: r.left + 16, right: r.right - 16, w: r.width, tiles: tiles.map((t) => ({ l: t.left, r: t.right, top: t.top, h: t.height })) };
          }),
        );
        for (const b of rows) {
          if (!b.tiles.length) continue;
          const first = b.tiles.filter((t) => Math.abs(t.top - b.tiles[0].top) < 1);
          expect(Math.abs(first[0].l - b.left)).toBeLessThanOrEqual(1);
          const across = Math.round((b.w + 16) / (cw + 16));
          if (density !== 'list') expect(first.length).toBe(Math.min(across, b.tiles.length));
          if (first.length === across || density === 'list') expect(Math.abs(first[first.length - 1].r - b.right)).toBeLessThanOrEqual(1);
          const w0 = first[0].r - first[0].l;
          for (const t of b.tiles) expect(Math.abs(t.r - t.l - w0)).toBeLessThanOrEqual(1);
        }
        // AC-018 — tile heights unchanged.
        const tileH = { large: 124, compact: 68, list: 44 }[density];
        for (const b of rows) for (const t of b.tiles) expect(Math.round(t.h)).toBe(tileH);
        if (density === 'compact' && vw === 1440) await page.screenshot({ path: `${SHOTS}/step-02-caleb-1440-compact-light.png`, fullPage: true });
      });
});

test.describe('first paint and calm (AC-019 – AC-025)', () => {
  // AC-019 — the loaded grid's first frame in the DOM is already packed: the
  // rects a MutationObserver reads in the commit's task equal the settled
  // ones, and no layout shift is recorded inside the grid.
  for (const vw of [768, 1024, 1280, 1440, 1920, 2560])
    for (const density of ['large', 'compact'] as const)
      test(`the first frame is final at ${vw} ${density} (AC-019)`, async ({ page }) => {
        await page.addInitScript(() => {
          const w = window as unknown as { __first: number[][] | null; __cls: number };
          w.__first = null;
          w.__cls = 0;
          new MutationObserver((_, mo) => {
            const boxes = document.querySelectorAll('[data-testid="app-grid"] > .app-grid-box');
            if (!boxes.length) return;
            w.__first = Array.from(boxes, (b) => {
              const r = b.getBoundingClientRect();
              return [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width)];
            });
            mo.disconnect();
          }).observe(document, { childList: true, subtree: true });
          new PerformanceObserver((l) => {
            for (const e of l.getEntries() as unknown as { value: number; sources?: { node?: Node }[] }[])
              if (e.sources?.some((s) => s.node instanceof Element && s.node.closest('[data-testid="app-grid"]'))) w.__cls += e.value;
          }).observe({ type: 'layout-shift', buffered: true });
        });
        await open(page, CALEB_BOARD, vw, density);
        await page.waitForTimeout(2000);
        const settled = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid="app-grid"] > .app-grid-box'), (b) => {
            const r = b.getBoundingClientRect();
            return [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width)];
          }),
        );
        const first = await page.evaluate(() => (window as unknown as { __first: number[][] }).__first);
        expect(first).toEqual(settled);
        expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBe(0);
      });

  test('a scrollbar near a threshold causes no shift; the smaller C wins on a flip (AC-020)', async ({ page }) => {
    // 1360px is the Large 5 → 6 threshold with no scrollbar; with a 15px
    // scrollbar the grid is 15px narrower and C is 5.
    for (const [vw, board] of [
      [1368, CALEB_BOARD],
      [1368, [{ name: 'One', apps: 1 }]],
    ] as const) {
      await open(page, board as BoardBox[], vw, 'large', 'admin', 600);
      const g = await geo(page);
      expect(g.cols).toBe(Math.max(1, Math.floor((g.gridW + 16) / 224)));
      await page.waitForTimeout(500);
      expect((await geo(page)).boxes).toEqual(g.boxes);
    }
  });

  test('a status poll never moves a box (AC-021)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1920);
    const before = await geo(page);
    const { services, categories } = makeBoard(CALEB_BOARD);
    await page.route('**/api/services', (r) => r.fulfill({ json: { services: services.map((s, i) => ({ ...s, status: i % 2 ? 'DOWN' : 'DEGRADED' })) } }));
    void categories;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(1500);
    expect((await geo(page)).boxes).toEqual(before.boxes);
  });

  test('a fold moves boxes only up or down; the folded header stays put (AC-022, AC-013, TC-007)', async ({ page }) => {
    let saved: string[] = [];
    await open(page, CALEB_BOARD, 1920, 'large', 'member');
    // After mockApi's own routes, so this one answers (routes are LIFO).
    await page.route('**/api/me/collapsed-categories', (r) => {
      if (r.request().method() === 'PUT') {
        saved = (r.request().postDataJSON() as { collapsed: string[] }).collapsed;
        return r.fulfill({ status: 204, body: '' });
      }
      return r.fulfill({ json: { collapsed: saved } });
    });
    const before = await geo(page);
    const net = page.locator('[data-box-id="cat-3"]');
    const y0 = (await net.locator('.app-grid-box-header').boundingBox())!.y;
    await net.getByTestId('box-chevron').click();
    await expect(net).toHaveClass(/is-collapsed/);
    const folded = await geo(page);
    for (let i = 0; i < before.boxes.length; i++) {
      expect(Math.abs(folded.boxes[i].x - before.boxes[i].x)).toBeLessThanOrEqual(1);
      expect(Math.abs(folded.boxes[i].w - before.boxes[i].w)).toBeLessThanOrEqual(1);
    }
    expect(Math.abs((await net.locator('.app-grid-box-header').boundingBox())!.y - y0)).toBeLessThanOrEqual(1);
    // Home (under Network) moved up.
    const home = (g: Geo) => g.boxes.find((b) => b.title === 'Home')!.y;
    expect(home(folded)).toBeLessThan(home(before));
    await net.getByTestId('box-chevron').click();
    await expect(net).not.toHaveClass(/is-collapsed/);
    expect((await geo(page)).boxes.map((b) => [Math.round(b.x), Math.round(b.y)])).toEqual(before.boxes.map((b) => [Math.round(b.x), Math.round(b.y)]));
    // A reload with the box folded packs fresh, and the oracle holds.
    await net.getByTestId('box-chevron').click();
    await expect.poll(() => saved).toEqual(['cat-3']);
    await page.reload();
    await expect(net).toHaveClass(/is-collapsed/);
    oracle(await geo(page), CALEB_BOARD, 'large');
  });

  test('no transition or animation on box position or size (AC-024)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1440);
    const t = await page.getByTestId('app-grid-box').first().evaluate((b) => getComputedStyle(b).transitionProperty + '|' + getComputedStyle(b).animationName);
    expect(t).toMatch(/^(all|none)\|none$/);
    const d = await page.getByTestId('app-grid-box').first().evaluate((b) => getComputedStyle(b).transitionDuration);
    expect(d).toBe('0s');
  });

  test('resizing re-packs only at the column thresholds (AC-025, TC-011)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1380, 'large', 'admin', 600);
    let last = await geo(page);
    const colsOf = (g: Geo) => g.boxes.map((b) => Math.round((b.x * g.cols) / (g.gridW + 16)) + ':' + Math.round(((b.w + 16) * g.cols) / (g.gridW + 16)));
    let changes = 0;
    for (let vw = 1380; vw >= 1340; vw -= 2) {
      await page.setViewportSize({ width: vw, height: 600 });
      await expect.poll(async () => {
        const g = await geo(page);
        return g.cols === Math.max(1, Math.floor((g.gridW + 16) / 224));
      }).toBe(true);
      const g = await geo(page);
      if (g.cols === last.cols) expect(colsOf(g)).toEqual(colsOf(last));
      else changes++;
      last = g;
    }
    expect(changes).toBe(1);
  });
});

test.describe('the header and arrange mode (AC-030, AC-031, AC-062)', () => {
  test('arrange mode moves and resizes nothing; header rows are 32 or 44 (AC-031, AC-062, TC-017)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1920);
    const before = await geo(page);
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    for (const b of before.boxes) expect([32, 44, 56, 68]).toContain(Math.round(b.headerH));
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    await expect(page.getByTestId('box-position').first()).toBeVisible();
    const during = await geo(page);
    for (let i = 0; i < before.boxes.length; i++) {
      expect(Math.abs(during.boxes[i].x - before.boxes[i].x)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(during.boxes[i].y - before.boxes[i].y)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(during.boxes[i].h - before.boxes[i].h)).toBeLessThanOrEqual(0.5);
      expect(Math.round(during.boxes[i].headerH)).toBe(Math.round(before.boxes[i].headerH));
    }
    expect(Math.round(during.boxes[0].headerH)).toBe(coarse ? 44 : 32);
    await expect(page.getByTestId('favorites-box').getByTestId('favorites-only-you')).toBeVisible();
    await page.getByTestId('exit-edit-mode').click();
    const after = await geo(page);
    expect(after.boxes).toEqual(before.boxes);
  });

  // At 768 (C = 3) every box is Auto (#921), so the one-column box there is a
  // one-app box; at 1024 and 1440 it is a box set to 1 tile across.
  for (const vw of [1440, 1024, 768])
    test(`a narrow box keeps a readable title: chips on a second line (AC-030, TC-018) at ${vw}`, async ({ page }) => {
      const board: BoardBox[] = [
        { name: 'Infrastructure & Monitoring', apps: vw === 768 ? 1 : 6, across: 1 },
        { name: 'Wide', apps: 8, across: 0 },
      ];
      await open(page, board, vw);
      await chooseFromGearMenu(page, 'gear-edit-dashboard');
      const box = page.getByTestId('app-grid-box').first();
      const m = await box.evaluate((b) => {
        const title = b.querySelector<HTMLElement>('.app-grid-box-title')!.getBoundingClientRect();
        const chips = b.querySelector<HTMLElement>('.app-grid-box-count')!.getBoundingClientRect();
        return { boxW: b.getBoundingClientRect().width, titleW: title.width, titleBottom: title.bottom, chipsTop: chips.top };
      });
      expect(m.boxW).toBeLessThan(280);
      expect(m.titleW).toBeGreaterThanOrEqual(96);
      expect(m.chipsTop).toBeGreaterThanOrEqual(m.titleBottom - 1);
      const wide = await page.getByTestId('app-grid-box').nth(1).evaluate((b) => {
        const t = b.querySelector('.app-grid-box-title')!.getBoundingClientRect();
        const c = b.querySelector('.app-grid-box-count')!.getBoundingClientRect();
        return Math.abs(t.top + t.height / 2 - (c.top + c.height / 2));
      });
      expect(wide).toBeLessThanOrEqual(4);
      await page.screenshot({ path: `${SHOTS}/step-09-narrow-header-${vw}-light.png` });
    });
});

// #935 — the gate above checks three widths, and the narrow header's title
// fell under its floor between them: the title is the box width less a fixed
// overhead, so the worst case is the narrowest one-column box, which lands at
// widths no fixed list names. This sweeps the viewport 660–2000px in 10px
// steps, at both pointers, in view and arrange mode, and measures every box
// under 280px: the title's floor (96px coarse, 104px fine), no clipping in the
// chips' row (the widest chips: two digits and "✕ 2 down"), the grip owning
// its whole 44px square, the numeral out of the pointer's way, and the same
// box height in both modes. Box 10 and 11 give a two-digit numeral.
const SWEEP: BoardBox[] = [
  { name: 'Infrastructure & Monitoring', apps: 1, across: 1 },
  ...CALEB_BOARD,
  { name: 'Lights', apps: 4, across: 0 },
  { name: 'Cameras', apps: 6, across: 3 },
  { name: 'Games', apps: 3, across: 0 },
  { name: 'Infrastructure & Storage', apps: 27, across: 1 },
  { name: 'Infrastructure & Backups', apps: 27, across: 1, down: 2 },
];
type Narrow = {
  key: string;
  boxW: number;
  h: number;
  titleW: number;
  clip: number;
  over: number;
  pos: { below: boolean; events: string } | null;
  grip: { w: number; h: number; owned: number; total: number } | null;
};
// Every box under 280px: its header scrolled into view one at a time, so the
// hit test sees it (a 27-app box in one column is taller than the viewport).
function narrowBoxes(page: Page): Promise<Narrow[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="app-grid"] > .app-grid-box'))
      .filter((b) => b.getBoundingClientRect().width < 280)
      .map((b) => {
        b.querySelector('.app-grid-box-header')!.scrollIntoView({ block: 'center' });
        const br = b.getBoundingClientRect();
        const title = b.querySelector<HTMLElement>('.app-grid-box-title')!;
        const t = title.getBoundingClientRect();
        const chips = b.querySelector<HTMLElement>('.app-grid-box-chips')!;
        const pos = b.querySelector<HTMLElement>('[data-testid="box-position"]');
        const grip = b.querySelector<HTMLElement>('[data-testid="box-drag-handle"]');
        let g: Narrow['grip'] = null;
        if (grip) {
          // A 9×9 lattice over the square, inset 4px (inside its 10px corner
          // radius, which the hit test honours).
          const r = grip.getBoundingClientRect();
          let owned = 0;
          let total = 0;
          for (let i = 0; i < 9; i++)
            for (let j = 0; j < 9; j++) {
              const el = document.elementFromPoint(r.left + 4 + (i * (r.width - 8)) / 8, r.top + 4 + (j * (r.height - 8)) / 8);
              total++;
              if (el && grip.contains(el)) owned++;
            }
          g = { w: r.width, h: r.height, owned, total };
        }
        const p = pos?.getBoundingClientRect();
        return {
          key: `${b.dataset.boxId ?? 'favorites'} ${title.textContent}`,
          boxW: br.width,
          h: br.height,
          titleW: t.width,
          clip: chips.scrollWidth - chips.clientWidth,
          over: chips.getBoundingClientRect().right - (br.right - 16),
          pos: p ? { below: p.top >= t.bottom - 1, events: getComputedStyle(pos!).pointerEvents } : null,
          grip: g,
        };
      }),
  );
}
async function settle(page: Page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

for (const pointer of ['coarse', 'fine'] as const)
  test.describe(`the narrow header across the width sweep, ${pointer} pointer (AC-030, #935)`, () => {
    test.use({ hasTouch: pointer === 'coarse' });
    const floor = pointer === 'coarse' ? 96 : 104;
    test(`title ≥ ${floor}px, no chip clipped, the grip owns its 44px, no height change: 660–2000px`, async ({ page }) => {
      test.setTimeout(180_000);
      await open(page, SWEEP, 1440, 'large', 'admin', 900);
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(pointer === 'coarse');
      const vws: number[] = [];
      for (let vw = 660; vw <= 2000; vw += 10) vws.push(vw);
      const view = new Map<string, number>();
      for (const vw of vws) {
        await page.setViewportSize({ width: vw, height: 900 });
        await settle(page);
        for (const n of await narrowBoxes(page)) {
          view.set(`${vw} ${n.key}`, n.h);
          expect(n.clip, `view ${vw}: ${n.key} chips clipped`).toBeLessThanOrEqual(0);
          expect(n.over, `view ${vw}: ${n.key} chips past the content edge`).toBeLessThanOrEqual(0.5);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await chooseFromGearMenu(page, 'gear-edit-dashboard');
      await expect(page.getByTestId('box-position').first()).toBeVisible();
      let least = Infinity;
      let narrowest = Infinity;
      let twoDigit = Infinity;
      for (const vw of vws) {
        await page.setViewportSize({ width: vw, height: 900 });
        await settle(page);
        for (const n of await narrowBoxes(page)) {
          const at = `arrange ${vw}: ${n.key} (${Math.round(n.boxW)}px box)`;
          least = Math.min(least, n.titleW);
          narrowest = Math.min(narrowest, n.boxW);
          if (/^cat-1[01] /.test(n.key)) twoDigit = Math.min(twoDigit, n.titleW);
          expect(n.titleW, `${at} title`).toBeGreaterThanOrEqual(floor);
          expect(n.clip, `${at} chips clipped`).toBeLessThanOrEqual(0);
          expect(n.over, `${at} chips past the content edge`).toBeLessThanOrEqual(0.5);
          expect(n.h, `${at} height differs from view mode`).toBe(view.get(`${vw} ${n.key}`));
          if (n.pos) {
            expect(n.pos.below, `${at} numeral on row 2`).toBe(true);
            expect(n.pos.events, `${at} numeral takes no pointer`).toBe('none');
          }
          if (n.grip) {
            expect([Math.round(n.grip.w), Math.round(n.grip.h)], `${at} grip size`).toEqual([44, 44]);
            expect(n.grip.owned, `${at} grip owns its square`).toBe(n.grip.total);
          }
        }
      }
      // The sweep reached the worst case: a one-column box near the 208px
      // minimum, and a two-digit numeral in a narrow box.
      expect(narrowest).toBeLessThan(224);
      expect(twoDigit).toBeLessThan(Infinity);
      test.info().annotations.push({ type: 'title minimum', description: `${pointer}: ${least}px (two digits ${twoDigit}px), narrowest box ${narrowest}px` });
      console.log(`#935 sweep ${pointer}: title min ${least}px, two-digit ${twoDigit}px, narrowest box ${narrowest}px`);
    });
  });

// Code review on #939: a narrow box whose lead is empty (no grip, chevron or
// ★: Uncategorized while arranging, a kid's box, the skeleton) starts its
// title and chips at the header's left edge, as the one-line header does.
test('a narrow box with an empty lead starts its title and chips at the left edge (AC-030)', async ({ page }) => {
  const { services, categories } = makeBoard([{ name: 'Wide', apps: 8, across: 0 }]);
  services.push({ ...services[0], id: 'svc-u', slug: 'svc-u', name: 'Loose', categoryId: null });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mockApi(page, services, categories, 'admin', 'large');
  await page.goto('/');
  await chooseFromGearMenu(page, 'gear-edit-dashboard');
  const box = page.locator('[data-testid="app-grid-box"][data-box-id=""]');
  await expect(box).toHaveCount(1);
  const m = await box.evaluate((b) => {
    const h = b.querySelector('.app-grid-box-header')!.getBoundingClientRect();
    return {
      boxW: b.getBoundingClientRect().width,
      lead: b.querySelector('.app-grid-box-lead')!.childElementCount,
      title: b.querySelector('.app-grid-box-title')!.getBoundingClientRect().left - h.left,
      chips: b.querySelector('.app-grid-box-chips')!.getBoundingClientRect().left - h.left,
    };
  });
  expect(m.boxW).toBeLessThan(280);
  expect(m.lead).toBe(0);
  expect(Math.abs(m.title)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(m.chips)).toBeLessThanOrEqual(0.5);
});

test.describe('dragging a box (AC-032 – AC-034, AC-063, AC-064)', () => {
  const ids = ['cat-1', 'cat-2', 'cat-3', 'cat-4', 'cat-5'];
  async function arrange(page: Page, vw = 1440, h = 1000) {
    await open(page, CALEB_BOARD, vw, 'large', 'admin', h);
    await page.route('**/api/categories/order', (r) => r.fulfill({ status: 204, body: '' }));
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    await expect(page.getByTestId('box-position')).toHaveCount(5);
  }

  test('numerals: categories 1…n, muted text, no pill (AC-063)', async ({ page }) => {
    await arrange(page);
    await expect(page.getByTestId('box-position')).toHaveText(['1', '2', '3', '4', '5']);
    const s = await page.getByTestId('box-position').first().evaluate((n) => {
      const c = getComputedStyle(n);
      return [c.backgroundColor, c.borderTopWidth];
    });
    expect(s).toEqual(['rgba(0, 0, 0, 0)', '0px']);
    await expect(page.getByTestId('favorites-box').getByTestId('box-position')).toHaveCount(0);
  });

  test('keyboard: arrows move by list place, nothing moves, the outline and caption follow (AC-032, AC-034, AC-064, TC-009)', async ({ page }) => {
    await arrange(page, 1920);
    const before = await geo(page);
    // Home is 5th; Tools (4th) sits up and to the right of it.
    const grip = page.locator('[data-testid="box-drag-handle"][data-category-id="cat-5"]');
    await grip.focus();
    await page.keyboard.press('Space');
    await expect(grip).toHaveAttribute('aria-pressed', 'true');
    const status = page.getByRole('status').filter({ hasText: /^Move to position 4 of 5\.$/ });
    await expect(async () => {
      await page.keyboard.press('ArrowLeft');
      await expect(status).toHaveCount(1, { timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByTestId('box-drag-caption')).toHaveText('Move to position 4 of 5');
    await expect(page.locator('.app-grid-box.is-drop-target')).toHaveCount(1);
    await expect(page.locator('.app-grid-box.is-drop-target')).toHaveAttribute('data-box-id', 'cat-4');
    // Frozen: no other box moved.
    const during = await geo(page);
    for (let i = 0; i < before.boxes.length; i++) {
      expect(Math.abs(during.boxes[i].x - before.boxes[i].x)).toBeLessThanOrEqual(1);
      expect(Math.abs(during.boxes[i].y - before.boxes[i].y)).toBeLessThanOrEqual(1);
    }
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('box-drag-caption')).toHaveText('Move to position 3 of 5');
    await expect(page.locator('.app-grid-box.is-drop-target')).toHaveAttribute('data-box-id', 'cat-3');
    // Escape cancels: no PUT.
    let puts = 0;
    page.on('request', (r) => r.url().endsWith('/api/categories/order') && puts++);
    await page.keyboard.press('Escape');
    await expect(grip).toHaveAttribute('aria-pressed', 'false');
    expect(puts).toBe(0);
    expect((await geo(page)).boxes).toEqual(before.boxes);
    // Again, and drop: one place earlier.
    await grip.focus();
    await page.keyboard.press('Space');
    await expect(grip).toHaveAttribute('aria-pressed', 'true');
    await expect(async () => {
      await page.keyboard.press('ArrowLeft');
      await expect(status).toHaveCount(1, { timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    const put = page.waitForRequest((r) => r.url().endsWith('/api/categories/order'));
    await page.keyboard.press('Space');
    expect((await put).postDataJSON()).toEqual({ order: [ids[0], ids[1], ids[2], ids[4], ids[3]] });
    await expect(page.getByTestId('app-grid-announce')).toHaveText('Home moved to position 4 of 5.');
    await expect(grip).toBeFocused();
    await expect(page.locator('[data-box-id="cat-5"]')).toHaveAttribute('data-located', '');
    oracle(await geo(page), [CALEB_BOARD[0], CALEB_BOARD[1], CALEB_BOARD[2], CALEB_BOARD[4], CALEB_BOARD[3]], 'large');
  });

  test('mouse: nothing moves while dragging; the drop takes the list place (AC-032, AC-033, TC-008)', async ({ page }) => {
    // Tall enough that Home's grip and External are both on screen.
    await arrange(page, 1440, 2200);
    const before = await geo(page);
    const grip = page.locator('[data-testid="box-drag-handle"][data-category-id="cat-5"]');
    const target = page.locator('[data-box-id="cat-1"]');
    const g = (await grip.boundingBox())!;
    const t = (await target.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(g.x + ((t.x + t.width / 2 - g.x) * i) / steps, g.y + ((t.y + 40 - g.y) * i) / steps);
      const during = await geo(page);
      for (let k = 0; k < before.boxes.length; k++) {
        expect(Math.abs(during.boxes[k].x - before.boxes[k].x)).toBeLessThanOrEqual(1);
        expect(Math.abs(during.boxes[k].y - before.boxes[k].y)).toBeLessThanOrEqual(1);
      }
    }
    await expect(page.getByTestId('box-drag-caption')).toHaveText('Move to position 1 of 5');
    await expect(target).toHaveClass(/is-drop-target/);
    await expect(page.locator('[data-box-id="cat-5"]')).toHaveClass(/is-grabbed/);
    await page.screenshot({ path: `${SHOTS}/step-06-drag-1440-light.png` });
    const put = page.waitForRequest((r) => r.url().endsWith('/api/categories/order'));
    await page.mouse.up();
    expect((await put).postDataJSON()).toEqual({ order: ['cat-5', 'cat-1', 'cat-2', 'cat-3', 'cat-4'] });
    await expect(page.getByTestId('app-grid-announce')).toHaveText('Home moved to position 1 of 5.');
    const order = await page.locator('[data-box-id]').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.boxId));
    expect(order).toEqual(['cat-5', 'cat-1', 'cat-2', 'cat-3', 'cat-4']);
  });

  // #937 — the picture keeps the box's width; dragged right, it ran past the
  // viewport and widened the page (753 → 820px at 768), so a classic
  // scrollbar appeared mid-drag. It lives in a fixed layer that clips.
  test('the drag picture never widens the page: scrollWidth unchanged mid-drag at 768 (#937)', async ({ page }) => {
    // Tall enough that Home's grip and Network are both on screen.
    await arrange(page, 768, 3000);
    const width = () => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    const [sw0, cw] = await width();
    expect(sw0).toBe(cw);
    const grip = page.locator('[data-testid="box-drag-handle"][data-category-id="cat-5"]');
    const target = page.locator('[data-box-id="cat-3"]');
    const g = (await grip.boundingBox())!;
    const t = (await target.boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    const steps = 8;
    let wide = 0;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(g.x + ((t.x + t.width - 20 - g.x) * i) / steps, g.y + ((t.y + 40 - g.y) * i) / steps);
      await expect(page.getByTestId('box-drag-overlay')).toBeVisible();
      const [sw] = await width();
      expect(sw, `step ${i}`).toBe(sw0);
      // The picture does run past the edge: it is clipped, not moved.
      const b = (await page.getByTestId('box-drag-overlay').boundingBox())!;
      wide = Math.max(wide, b.x + b.width);
    }
    expect(wide).toBeGreaterThan(cw);
    await expect(target).toHaveClass(/is-drop-target/);
    await page.screenshot({ path: `${SHOTS}/step-06-drag-768-light.png` });
    await page.mouse.up();
  });

  test('the drag picture stays under the pointer when the page scrolls mid-drag (#937)', async ({ page }) => {
    await arrange(page, 1440, 700);
    // Mid-viewport, and it stays there: away from the edges, where dnd-kit
    // scrolls the page on its own.
    const grip = page.locator('[data-testid="box-drag-handle"][data-category-id="cat-5"]');
    await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const g = (await grip.boundingBox())!;
    expect(g.y).toBeGreaterThan(200);
    expect(g.y).toBeLessThan(450);
    const x = g.x + g.width / 2;
    const y = g.y + g.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 20, { steps: 4 });
    const ghost = page.getByTestId('box-drag-overlay');
    await expect(ghost).toBeVisible();
    const a = (await ghost.boundingBox())!;
    const scrolled = await page.evaluate(() => {
      const y0 = window.scrollY;
      window.scrollBy(0, 100);
      return window.scrollY - y0;
    });
    expect(scrolled).toBe(100);
    await page.mouse.move(x + 41, y + 20);
    await expect(async () => {
      const b = (await ghost.boundingBox())!;
      expect(Math.abs(b.x - (a.x + 1)), `x ${a.x} → ${b.x}`).toBeLessThanOrEqual(1);
      expect(Math.abs(b.y - a.y), `y ${a.y} → ${b.y}`).toBeLessThanOrEqual(1);
    }).toPass({ timeout: 2000 });
    await page.keyboard.press('Escape');
  });
});

test.describe('order and focus (AC-036 – AC-039)', () => {
  test('DOM order is list order; Tab follows it and focus stays in view (AC-036 – AC-038, TC-010)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1920, 'large', 'member', 700);
    const titles = await page.locator('[data-testid="app-grid"] > .app-grid-box .app-grid-box-title').allTextContents();
    expect(titles).toEqual(['Favorites', 'External', 'Media', 'Network', 'Tools', 'Home']);
    // Tab through the chevrons: reached in list order, each fully in view.
    const seen: string[] = [];
    await page.locator('[data-testid="box-chevron"]').first().focus();
    for (let i = 0; i < 400 && seen.length < 5; i++) {
      const f = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a) return null;
        const r = a.getBoundingClientRect();
        return {
          chevron: a.dataset.testid === 'box-chevron',
          box: a.closest<HTMLElement>('[data-box-id]')?.dataset.boxId ?? '',
          inView: r.top >= 0 && r.bottom <= innerHeight,
        };
      });
      if (f?.chevron && !seen.includes(f.box)) seen.push(f.box);
      if (f) expect(f.inView).toBe(true);
      await page.keyboard.press('Tab');
    }
    expect(seen).toEqual(['cat-1', 'cat-2', 'cat-3', 'cat-4', 'cat-5']);
  });
});

test.describe('the setting (AC-040 – AC-042, AC-052, AC-065)', () => {
  test('Tiles across: seven items, the fewer-shown line, a re-pack that keeps the header put (AC-040, AC-042, AC-065, TC-019)', async ({ page }) => {
    await open(page, CALEB_BOARD, 1920);
    await page.route('**/api/categories/*', (r) => r.fulfill({ json: {} }));
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    const tools = page.locator('[data-box-id="cat-4"]');
    await tools.getByTestId('box-menu').click();
    const menu = page.getByTestId('box-menu-content');
    await expect(menu.getByRole('menuitemradio')).toHaveText(['Auto', '1 tile', '2 tiles', '3 tiles', '4 tiles', '5 tiles', '6 tiles']);
    await expect(menu.getByTestId('across-btn-4')).toHaveAttribute('aria-checked', 'true');
    await expect(menu.getByTestId('box-menu-note')).toHaveText('Showing 2 here to fit the space.');
    await animationsDone(page);
    const hs = await menu.getByRole('menuitemradio').evaluateAll((rs) => rs.map((r) => Math.round(r.getBoundingClientRect().height)));
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    for (const h of hs) expect(h).toBeGreaterThanOrEqual(coarse ? 44 : 36);
    await page.screenshot({ path: `${SHOTS}/step-05-menu-light.png` });
    await page.keyboard.press('Escape');
    const net = page.locator('[data-box-id="cat-3"]');
    await net.getByTestId('box-menu').click();
    await expect(page.getByRole('menu', { name: 'Manage Network' }).getByTestId('box-menu-note')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Media → Auto: one re-pack; Media's header stays where it was on screen.
    const media = page.locator('[data-box-id="cat-2"]');
    await media.getByTestId('box-menu').click();
    const item = page.getByRole('menu', { name: 'Manage Media' }).getByTestId('across-btn-0');
    await expect(item).toBeVisible();
    await animationsDone(page);
    // Measured with the menu open: Playwright may scroll to reach `⋯`.
    const y0 = (await media.boundingBox())!.y;
    await item.click();
    await expect(page.getByTestId('app-grid-announce')).toHaveText('Media is now set to Auto.');
    const g = await geo(page);
    const cw = (g.gridW + 16) / g.cols - 16;
    const m = g.boxes.find((b) => b.title === 'Media')!;
    expect(Math.round((m.w + 16) / (cw + 16))).toBe(6);
    expect(Math.abs((await media.boundingBox())!.y - y0)).toBeLessThanOrEqual(1);
  });

  // #936 — at C ≤ 3 every box is Auto (#921), so a box can show MORE than its
  // setting. Nothing had to fit then: the line says where the setting applies.
  test('the line gives the right reason: more shown at 768 says wider screens (AC-065, #936)', async ({ page }) => {
    await open(page, CALEB_BOARD, 768);
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    const note = async (id: string, name: string) => {
      await page.locator(`[data-box-id="${id}"]`).getByTestId('box-menu').click();
      const menu = page.getByRole('menu', { name: `Manage ${name}` });
      await expect(menu).toBeVisible();
      const n = menu.getByTestId('box-menu-note');
      const text = (await n.count()) ? await n.textContent() : null;
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      return text;
    };
    expect(await note('cat-2', 'Media')).toBe('Showing 3 here. Tiles across applies on wider screens.');
    expect(await note('cat-4', 'Tools')).toBe('Showing 3 here to fit the space.');
    expect(await note('cat-3', 'Network')).toBeNull();
  });

  test('an API without tilesAcross maps gridWidth; the PATCH sends both (AC-052, AC-053, TC-015)', async ({ page }) => {
    const { services, categories } = makeBoard(CALEB_BOARD, { withAcross: false });
    await page.setViewportSize({ width: 1920, height: 1000 });
    await mockApi(page, services, categories, 'admin', 'large');
    await page.goto('/');
    await expect(page.getByTestId('app-grid-box').first()).toBeVisible();
    oracle(await geo(page), CALEB_BOARD, 'large');
    await chooseFromGearMenu(page, 'gear-edit-dashboard');
    const patch = page.waitForRequest((r) => r.method() === 'PATCH' && /\/api\/categories\/cat-2$/.test(r.url()));
    await page.locator('[data-box-id="cat-2"]').getByTestId('box-menu').click();
    await page.getByTestId('box-menu-content').getByTestId('across-btn-3').click();
    expect((await patch).postDataJSON()).toEqual({ tilesAcross: 3, gridWidth: 4 });
  });
});
