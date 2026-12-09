import { describe, expect, it } from 'vitest';
import type { Category, Service } from '../api';
import {
  acrossOf,
  acrossOfSpan,
  boxesFromData,
  clampAcross,
  clampWidth,
  columnCount,
  effectiveAcross,
  FAVORITES_BOX_ID,
  frameContentPx,
  favoritesBox,
  isCategoryBox,
  isFavoritesBox,
  moveCategory,
  narrowest,
  pack,
  settleTops,
  spanOf,
  SPANS,
  wantedAcross,
  type Box,
  type PackItem,
} from './appGridLayout';

// SPEC-app-grid §10.4 (12-column grid, 2026-09-12) + Amendment A1 — pure layout
// helpers. The flex-wrap page pack + the fixed auto-fill tools track are pure CSS
// (browser-gate territory); these cover the JS-side math: the span snap (3/4/6/12),
// the span → floor-px formula that makes a full row of spans fill the frame
// exactly, the R3 content-max cap, R4 lone-box detection, and grouping the user's
// own services under their box in admin order (AC-012, AC-024).

const cat = (id: string, name: string, sortIndex: number, gridWidth?: number): Category => ({
  id,
  name,
  sortIndex,
  gridWidth,
});

const svc = (id: string, name: string, categoryId?: string | null): Service =>
  ({ id, name, categoryId, slug: id, description: '', url: 'https://x', icon: '', status: 'UNKNOWN', favorite: false, iconLight: false, iconDark: false }) as Service;

describe('clampWidth (§10.4 — snap to a legal 12-column span)', () => {
  it('exposes exactly the four spans', () => {
    expect(SPANS).toEqual([3, 4, 6, 12]);
  });

  it('passes a legal span through untouched', () => {
    for (const s of SPANS) expect(clampWidth(s)).toBe(s);
  });

  it('snaps a legacy 1–8 tile count (un-migrated backend) or junk to the nearest span', () => {
    expect(clampWidth(1)).toBe(3);
    expect(clampWidth(2)).toBe(3); // nearest; ties go narrower
    expect(clampWidth(5)).toBe(4); // |5-4| = |5-6| → narrower
    expect(clampWidth(7)).toBe(6);
    expect(clampWidth(8)).toBe(6);
    expect(clampWidth(9)).toBe(6); // |9-6| = |9-12| → narrower
    expect(clampWidth(10)).toBe(12);
    expect(clampWidth(0)).toBe(3);
    expect(clampWidth(-3)).toBe(3);
    expect(clampWidth(99)).toBe(12);
    expect(clampWidth(NaN)).toBe(6);
    expect(clampWidth(5.6)).toBe(6);
  });
});

describe('boxesFromData', () => {
  it('groups the user services under their category box in admin sort order', () => {
    const cats = [cat('c1', 'Media', 0, 4), cat('c2', 'Infra', 1, 3)];
    const services = [
      svc('s1', 'Plex', 'c1'),
      svc('s2', 'Grafana', 'c2'),
      svc('s3', 'Jellyfin', 'c1'),
    ];
    const boxes = boxesFromData(cats, services);
    expect(boxes.map((b) => b.title)).toEqual(['Media', 'Infra']);
    expect(boxes[0]).toMatchObject({ id: 'c1', across: 3 });
    expect(boxes[0].tools.map((t) => t.name)).toEqual(['Plex', 'Jellyfin']);
    expect(boxes[1]).toMatchObject({ id: 'c2', across: 2 });
    expect(boxes[1].tools.map((t) => t.name)).toEqual(['Grafana']);
  });

  it('keeps an empty category as a box with no tools (AC-012)', () => {
    const boxes = boxesFromData([cat('c1', 'Empty', 0, 3)], []);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ id: 'c1', title: 'Empty', across: 2 });
    expect(boxes[0].tools).toEqual([]);
  });

  it('reads tilesAcross when the API sends it (SPEC-box-layout-fill §5.5)', () => {
    const boxes = boxesFromData([{ ...cat('c1', 'Media', 0, 12), tilesAcross: 5 }], []);
    expect(boxes[0].across).toBe(5);
  });

  it('maps gridWidth from an API without tilesAcross; no width at all is Half → 4', () => {
    expect(boxesFromData([cat('c1', 'Media', 0)], [])[0].across).toBe(4);
    expect(boxesFromData([cat('c1', 'Media', 0, 8)], [])[0].across).toBe(4); // 8 snaps to 6
    expect(boxesFromData([cat('c1', 'Media', 0, 12)], [])[0].across).toBe(0);
  });

  it('Uncategorized is Auto', () => {
    const boxes = boxesFromData([], [svc('s', 'Loose', null)]);
    expect(boxes[0]).toMatchObject({ id: '', across: 0 });
  });

  it('collects uncategorized services into a trailing box, only when present', () => {
    const withUncat = boxesFromData([cat('c1', 'Media', 0, 3)], [svc('s1', 'Plex', 'c1'), svc('s2', 'Loose', null)]);
    expect(withUncat.map((b) => b.title)).toEqual(['Media', 'Uncategorized']);
    expect(withUncat[1].id).toBe('');
    expect(withUncat[1].tools.map((t) => t.name)).toEqual(['Loose']);

    const noUncat = boxesFromData([cat('c1', 'Media', 0, 3)], [svc('s1', 'Plex', 'c1')]);
    expect(noUncat.map((b) => b.title)).toEqual(['Media']);
  });
});

// AG-EDIT-3 — drag-to-reorder boxes (Edit Dashboard). The pure move: `activeId`
// takes `overId`'s slot in the admin (sortIndex) order, every other box keeps its
// relative order, and sortIndex is rewritten to the new positions so boxesFromData
// renders the new order. This is the JS-side math the DnD onDragEnd persists via
// setCategoryOrder — the drag itself is browser-gate territory.
describe('moveCategory (AG-EDIT-3 drag-to-reorder)', () => {
  const c = (id: string, sortIndex: number): Category => ({ id, name: id, sortIndex, gridWidth: 3 });

  it('moves the dragged box into the target slot, preserving other order', () => {
    const cats = [c('a', 0), c('b', 1), c('c', 2), c('d', 3)];
    // drag 'a' onto 'c' → order becomes b, c, a, d
    const next = moveCategory(cats, 'a', 'c');
    expect(next.map((x) => x.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('rewrites sortIndex to the new contiguous positions', () => {
    const cats = [c('a', 0), c('b', 1), c('c', 2)];
    const next = moveCategory(cats, 'c', 'a'); // c, a, b
    expect(next.map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(next.map((x) => x.sortIndex)).toEqual([0, 1, 2]);
  });

  it('operates in sortIndex order even when the input array order differs', () => {
    // input array is NOT in sortIndex order; move must respect the displayed order
    const cats = [c('c', 2), c('a', 0), c('b', 1)];
    const next = moveCategory(cats, 'a', 'b'); // display a,b,c → move a onto b → b,a,c
    expect(next.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(next.map((x) => x.sortIndex)).toEqual([0, 1, 2]);
  });

  it('returns the input unchanged when active === over or an id is unknown', () => {
    const cats = [c('a', 0), c('b', 1)];
    expect(moveCategory(cats, 'a', 'a')).toBe(cats);
    expect(moveCategory(cats, 'a', 'zzz')).toBe(cats);
  });
});

// SPEC-favorites-recents §4.1, AC-001, AC-002 (TC-001).
describe('favoritesBox', () => {
  const s = (id: string, categoryId: string | null, favorite: boolean) =>
    ({ id, name: id, categoryId, favorite, status: 'UP' }) as unknown as Service;
  const cats: Category[] = [
    { id: 'c1', name: 'One', sortIndex: 0, gridWidth: 12 },
    { id: 'c2', name: 'Two', sortIndex: 1, gridWidth: 3 },
    { id: 'c3', name: 'Three', sortIndex: 2, gridWidth: 4 },
  ];

  it('holds the favorites in page order: box order, order in the box, Uncategorized last', () => {
    const svcs = [s('loose', null, true), s('c3b', 'c3', true), s('c1a', 'c1', false), s('c1b', 'c1', true), s('c3a', 'c3', true)];
    const fav = favoritesBox(boxesFromData(cats, svcs))!;
    expect(fav.tools.map((t) => t.id)).toEqual(['c1b', 'c3b', 'c3a', 'loose']);
    expect(fav).toMatchObject({ id: FAVORITES_BOX_ID, title: 'Favorites', across: 0, kind: 'favorites' });
  });

  it('is null with no favorites: never an empty box', () => {
    expect(favoritesBox(boxesFromData(cats, [s('a', 'c1', false)]))).toBeNull();
    expect(favoritesBox([])).toBeNull();
  });

  it('never copies from a Favorites box it is given', () => {
    const boxes = boxesFromData(cats, [s('a', 'c1', true)]);
    const fav = favoritesBox(boxes)!;
    expect(favoritesBox([fav, ...boxes])!.tools.map((t) => t.id)).toEqual(['a']);
  });
});

describe('isCategoryBox / isFavoritesBox (§4.1, AC-005)', () => {
  const box = (over: Partial<Box>): Box => ({ id: 'c1', title: 'T', across: 4, tools: [], ...over });
  it('a real category is a category box', () => {
    expect(isCategoryBox(box({}))).toBe(true);
    expect(isFavoritesBox(box({}))).toBe(false);
  });
  it('Uncategorized is not', () => {
    expect(isCategoryBox(box({ id: '' }))).toBe(false);
  });
  it('the Favorites box is not, whatever its id', () => {
    expect(isCategoryBox(box({ id: FAVORITES_BOX_ID, kind: 'favorites' }))).toBe(false);
    expect(isCategoryBox(box({ id: 'c9', kind: 'favorites' }))).toBe(false);
    expect(isFavoritesBox(box({ kind: 'favorites' }))).toBe(true);
  });
});


// SPEC-box-layout-fill — the packer (§3.1–§3.3, §3.6) and the setting (§5.5).
describe('tiles across: clampAcross, acrossOf and the span maps (§5.4, §5.5, AC-052)', () => {
  it('passes 0–6 and turns anything else into Auto', () => {
    for (let n = 0; n <= 6; n++) expect(clampAcross(n)).toBe(n);
    for (const bad of [-1, 7, 2.5, NaN, '3', null, undefined, true]) expect(clampAcross(bad)).toBe(0);
  });
  it('maps span ↔ tiles across both ways, and each span round-trips', () => {
    expect([3, 4, 6, 12].map(acrossOfSpan)).toEqual([2, 3, 4, 0]);
    expect([0, 1, 2, 3, 4, 5, 6].map(spanOf)).toEqual([12, 3, 3, 4, 6, 12, 12]);
    for (const s of SPANS) expect(spanOf(acrossOfSpan(s))).toBe(s);
  });
  it('acrossOf prefers tilesAcross, junk becomes Auto, and falls back to the span', () => {
    expect(acrossOf({ tilesAcross: 3, gridWidth: 12 })).toBe(3);
    expect(acrossOf({ tilesAcross: 9, gridWidth: 3 })).toBe(0);
    expect(acrossOf({ gridWidth: 3 })).toBe(2);
    expect(acrossOf({})).toBe(4);
  });
});

describe('columnCount (§3.1, AC-001)', () => {
  // The spec's table: frame = min(vw, max(1536, 0.92 vw)) − 32.
  const table: [number, number, number, number][] = [
    // vw, large, compact, list
    [768, 3, 2, 2],
    [1024, 4, 3, 2],
    [1280, 5, 4, 3],
    [1440, 6, 5, 3],
    [1920, 7, 6, 4],
    [2560, 10, 9, 6],
    [3840, 15, 13, 9],
  ];
  it.each(table)('at %ipx: Large %i, Compact %i, List %i', (vw, large, compact, list) => {
    const w = frameContentPx(vw);
    expect(columnCount(w, 'large')).toBe(large);
    expect(columnCount(w, 'compact')).toBe(compact);
    expect(columnCount(w, 'list')).toBe(list);
  });
  it('Large thresholds: 5 → 6 at a 1,360px viewport, 6 → 7 at about 1,722px', () => {
    expect(columnCount(frameContentPx(1359), 'large')).toBe(5);
    expect(columnCount(frameContentPx(1360), 'large')).toBe(6);
    expect(columnCount(frameContentPx(1721), 'large')).toBe(6);
    expect(columnCount(frameContentPx(1722), 'large')).toBe(7);
  });
  it('is never below 1', () => {
    expect(columnCount(0, 'list')).toBe(1);
  });
});

describe('wantedAcross and narrowest (§3.2, AC-009, AC-011, AC-012, AC-060)', () => {
  it('a setting is a maximum: min(setting, apps, C)', () => {
    expect(wantedAcross(8, 4, 7, 'large')).toBe(4);
    expect(wantedAcross(3, 4, 7, 'large')).toBe(3);
    expect(wantedAcross(17, 6, 5, 'compact')).toBe(5);
  });
  it('Auto is balanced (#927): the fewest columns with the same row count', () => {
    expect(wantedAcross(17, 0, 7, 'large')).toBe(6); // 6/6/5, not 7/7/3
    expect(wantedAcross(3, 0, 7, 'large')).toBe(3);
    expect(wantedAcross(8, 0, 6, 'large')).toBe(4); // 4/4
    expect(wantedAcross(17, 0, 5, 'compact')).toBe(5); // 5/5/5/2 stays 5
    expect(wantedAcross(1, 0, 7, 'large')).toBe(1);
  });
  it('the setting applies only from C ≥ 4; at C ≤ 3 every box is Auto (#921)', () => {
    expect(effectiveAcross(2, 3)).toBe(0);
    expect(effectiveAcross(2, 4)).toBe(2);
    expect(wantedAcross(17, 2, 3, 'large')).toBe(3);
    expect(wantedAcross(3, 2, 4, 'large')).toBe(2);
  });
  it('an empty box wants min(setting or 2, 2, C) and never narrows', () => {
    expect(wantedAcross(0, 0, 7, 'large')).toBe(2);
    expect(wantedAcross(0, 1, 7, 'large')).toBe(1);
    expect(wantedAcross(0, 5, 7, 'large')).toBe(2);
    expect(wantedAcross(0, 0, 1, 'large')).toBe(1);
    expect(narrowest(0, 2)).toBe(2);
  });
  it('List is one column per box (Q5)', () => {
    expect(wantedAcross(12, 6, 4, 'list')).toBe(1);
    expect(narrowest(12, 1)).toBe(1);
  });
  it('narrows only within max(4, rows at W) rows (Q4)', () => {
    expect(narrowest(3, 3)).toBe(1); // 3 rows at 1
    expect(narrowest(8, 4)).toBe(2); // 4 rows at 2
    expect(narrowest(17, 2)).toBe(2); // 9 rows already
    expect(narrowest(17, 6)).toBe(5); // 4 rows at 5
    expect(narrowest(25, 6)).toBe(5); // 5 rows at 6 and at 5, 7 at 4
  });
});

// §3.3's worked example: Caleb's board after the migration. Heights from the
// height model: 76px of chrome (32px header) + 124px rows, 16px apart.
const caleb: [string, number, number][] = [
  ['Favorites', 3, 0],
  ['External', 3, 2],
  ['Media', 17, 2],
  ['Network', 5, 3],
  ['Tools', 8, 4],
  ['Home', 2, 0],
];
function items(board: [string, number, number][], cols: number): PackItem[] {
  return board.map(([, apps, setting]) => {
    const want = wantedAcross(apps, setting, cols, 'large');
    return {
      want,
      least: narrowest(apps, want),
      heightAt: (w: number) => {
        const rows = Math.ceil(apps / w);
        return 76 + rows * 124 + (rows - 1) * 16;
      },
    };
  });
}

describe('pack (§3.3, AC-003, AC-005, AC-008)', () => {
  it("lands Caleb's board at C = 7 as §3.3's table", () => {
    const { places, height } = pack(items(caleb, 7), 7);
    expect(places).toEqual([
      { x: 0, w: 3, top: 0, h: 200 },
      { x: 3, w: 2, top: 0, h: 340 },
      { x: 5, w: 2, top: 0, h: 1320 },
      { x: 0, w: 3, top: 216, h: 340 },
      { x: 3, w: 2, top: 356, h: 620 }, // Tools narrowed from 4
      { x: 0, w: 2, top: 572, h: 200 },
    ]);
    expect(height).toBe(1320);
  });
  it('at C = 4 (iPad landscape) External narrows to one column', () => {
    const { places } = pack(items(caleb, 4), 4);
    expect(places.map((p) => [p.x, p.w, p.top])).toEqual([
      [0, 3, 0],
      [3, 1, 0],
      [0, 2, 216],
      [2, 2, 496],
      [2, 2, 992],
      [0, 2, 1552],
    ]);
  });
  it('at C = 3 (iPad portrait) every box is Auto and there is no hole (#921)', () => {
    const { places, height } = pack(items(caleb, 3), 3);
    expect(places.map((p) => [p.x, p.w])).toEqual([[0, 3], [0, 3], [0, 3], [0, 3], [0, 3], [0, 2]]);
    expect(height).toBe(2400);
  });
  it('prefers the smaller top, then the wider width, then the leftmost', () => {
    const fixed = (want: number, least: number, h: number): PackItem => ({ want, least, heightAt: () => h });
    // A tall box at x 0, then a 2-wide box: the gap at x 1–2 is at top 0.
    const { places } = pack([fixed(1, 1, 500), fixed(2, 1, 100), fixed(1, 1, 100)], 3);
    expect(places[1]).toMatchObject({ x: 1, w: 2, top: 0 });
    expect(places[2]).toMatchObject({ x: 1, w: 1, top: 116 });
  });
  it('property: same input, same output; no overlap; each box rests on a column bottom', () => {
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let round = 0; round < 300; round++) {
      const cols = 1 + rand(12);
      const board: [string, number, number][] = Array.from({ length: 1 + rand(12) }, (_, i) => [`b${i}`, rand(26), rand(7)]);
      const its = items(board, cols);
      const a = pack(its, cols);
      expect(pack(its, cols)).toEqual(a);
      const bottom = new Array<number>(cols).fill(0);
      a.places.forEach((p, i) => {
        expect(p.x + p.w).toBeLessThanOrEqual(cols);
        expect(p.w).toBeLessThanOrEqual(its[i].want);
        expect(p.top).toBe(Math.max(...bottom.slice(p.x, p.x + p.w)));
        for (let c = p.x; c < p.x + p.w; c++) bottom[c] = p.top + p.h + 16;
      });
      for (let i = 0; i < a.places.length; i++)
        for (let j = i + 1; j < a.places.length; j++) {
          const p = a.places[i];
          const q = a.places[j];
          const xs = p.x < q.x + q.w && q.x < p.x + p.w;
          const ys = p.top < q.top + q.h && q.top < p.top + p.h;
          expect(xs && ys).toBe(false);
        }
    }
  });
});

describe('settleTops (§3.6, AC-022)', () => {
  it('keeps columns and widths; boxes drop to rest on the boxes below', () => {
    const { places } = pack(items(caleb, 7), 7);
    const heights = places.map((p) => p.h);
    heights[0] = 76; // Favorites folds to its header
    const settled = settleTops(places, heights, 7);
    expect(settled.places.map((p) => [p.x, p.w])).toEqual(places.map((p) => [p.x, p.w]));
    expect(settled.places[3].top).toBe(92); // Network moves up under the folded box
    expect(settled.places[1].top).toBe(0);
  });
});
