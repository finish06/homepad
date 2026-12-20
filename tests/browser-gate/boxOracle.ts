import type { Page } from '@playwright/test';
import { expect } from './fixtures';
// A category's setting as the web app reads it (tilesAcross, else its span
// mapped): the fixture's input decoded the app's way, so the two can't drift.
// The placement rules below (widths, the oracle) are written out on purpose:
// an oracle that called the packer's own wantedAcross and narrowest would
// pass whatever they got wrong.
export { acrossOf } from '../../src/grid/appGridLayout';

// SPEC-box-layout-fill §4 — "the placement oracle", shared by every gate that
// checks the packed grid (box-layout-fill, kid-board-ipad for AC-028,
// health-triage for AC-029). From the measured box rects, in list order, it
// rebuilds the column bottoms and checks that each box rests on them, at the
// smallest top any allowed width reaches (ties: wider, then leftmost).

export type Density = 'large' | 'compact' | 'list';
export const MIN: Record<Density, number> = { large: 176, compact: 208, list: 320 };

export type Geo = {
  cols: number;
  gridW: number;
  boxes: { title: string; x: number; y: number; w: number; h: number; headerH: number }[];
  scroll: number;
};

// Box rects relative to the grid, in DOM (list) order.
export function geo(page: Page): Promise<Geo> {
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

// §3.2 — the widths a box may take: the spec's rules, written out
// independently of appGridLayout.ts (see above).
export function widths(apps: number, setting: number, cols: number, density: Density): [number, number] {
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

export type PackInput = { apps: number; across: number };

// The packer's input as the page holds it: each box's tile count from the
// DOM, and its setting looked up by title (Favorites and Uncategorized are
// Auto). For fixtures whose boxes the test didn't build itself (the kid
// board, the triage board).
export async function domList(page: Page, acrossByTitle: Record<string, number>): Promise<PackInput[]> {
  const rows = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="app-grid"] > .app-grid-box'), (b) => ({
      title: b.querySelector('.app-grid-box-title')?.textContent ?? '',
      apps: b.querySelectorAll('.app-grid-tools > .app-grid-tool-wrap').length,
    })),
  );
  return rows.map((r) => ({ apps: r.apps, across: acrossByTitle[r.title] ?? 0 }));
}

export function oracle(g: Geo, list: PackInput[], density: Density) {
  const cw = (g.gridW + 16) / g.cols - 16;
  const col = (px: number) => Math.round(px / (cw + 16));
  const bottom = new Array<number>(g.cols).fill(0);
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

export function noOverlap(g: Geo) {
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

