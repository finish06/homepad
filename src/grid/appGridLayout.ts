import type { Category, Service } from '../api';

import type { TileDensity } from './tileDensity';
import { acrossOfSpan } from '../lib/tilesAcross';

export { acrossOfSpan, spanOf } from '../lib/tilesAcross';

// SPEC-box-layout-fill — pure layout helpers. The page is a grid of C
// tile-wide columns (§3.1); boxes pack into it in list order, each at the
// highest place its width fits (a skyline, §3.3), and may narrow to sit higher
// (§3.2). JavaScript picks each box's column, width in columns and top; CSS
// turns columns into pixels (index.css, .app-grid[data-packed]). The old
// flex-wrap rows of 12-column spans (SPEC-app-grid §10.4, pane-fill R3/R4)
// are gone.

export const GAP_PX = 16;
export const PADDING_PX = 16;

// §2.1 — the narrowest tile per density, measured on the built app with the
// 52 seed names and the widest status lines. Changing one changes the column
// count and nothing in the data (§3.13).
export const MIN_TILE: Record<TileDensity, number> = { large: 176, compact: 208, list: 320 };

// SPEC-app-grid §10.4 — the four 12-column spans grid_width still holds. They
// stay for one path only: an 18.17.0 API that sends no tilesAcross (§5.5).
// clampWidth and SPANS go in 19.0.0.
export const SPANS = [3, 4, 6, 12] as const;
export type Span = (typeof SPANS)[number];
const DEFAULT_SPAN: Span = 6;

// clampWidth snaps a stored width to a legal span. A legal span passes through;
// anything else snaps to the NEAREST span (ties go narrower).
export function clampWidth(w: number): Span {
  if (!Number.isFinite(w)) return DEFAULT_SPAN;
  const r = Math.round(w);
  if ((SPANS as readonly number[]).includes(r)) return r as Span;
  let best: Span = SPANS[0];
  for (const s of SPANS) if (Math.abs(s - r) < Math.abs(best - r)) best = s;
  return best;
}

// isAcross: a Tiles across value, an integer 0–6 (0 = Auto). The one place
// that says what is valid: clampAcross and the skeleton cache both use it
// (#944: the cache had its own copy).
export function isAcross(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6;
}

// §5.5 — clampAcross: an integer 0–6 passes; anything else is Auto, which can
// never overflow, so a bad value can't break the layout.
export function clampAcross(v: unknown): number {
  return isAcross(v) ? v : 0;
}

// acrossOf is a category's setting: its tilesAcross when the API sends one,
// else (an 18.17.0 API in a split deploy) its span, mapped.
export function acrossOf(c: { tilesAcross?: unknown; gridWidth?: number }): number {
  if (c.tilesAcross !== undefined) return clampAcross(c.tilesAcross);
  return acrossOfSpan(clampWidth(c.gridWidth ?? DEFAULT_SPAN));
}

// §3.1 — the column count for a grid of inner width W: one column holds one
// tile plus a box's padding (16 + 16) and the gap between boxes (16).
export function columnCount(width: number, density: TileDensity): number {
  return Math.max(1, Math.floor((width + GAP_PX) / (MIN_TILE[density] + 2 * PADDING_PX + GAP_PX)));
}

// §3.2 (#921) — the setting applies from 4 columns up; below that every box
// is Auto.
export function effectiveAcross(setting: number, cols: number): number {
  return cols <= 3 ? 0 : setting;
}

// §3.2 — W, the tiles across a box wants. Auto is balanced (#927): the fewest
// columns that give the same row count as min(apps, C).
export function wantedAcross(apps: number, setting: number, cols: number, density: TileDensity): number {
  if (density === 'list') return 1;
  const s = effectiveAcross(setting, cols);
  if (apps === 0) return Math.min(s || 2, 2, cols);
  if (s === 0) {
    const c = Math.min(apps, cols);
    return Math.ceil(apps / Math.ceil(apps / c));
  }
  return Math.min(s, apps, cols);
}

// §3.2 — F, the narrowest a box may go to sit higher: the smallest w with no
// more than max(4, rows at W) rows. An empty box never narrows (AC-012).
export function narrowest(apps: number, want: number): number {
  if (apps === 0) return want;
  const limit = Math.max(4, Math.ceil(apps / want));
  let f = want;
  for (let w = want - 1; w >= 1 && Math.ceil(apps / w) <= limit; w--) f = w;
  return f;
}

// One box to pack: its widths (W, F) and its height at each width.
export type PackItem = { want: number; least: number; heightAt: (w: number) => number };
export type Place = { x: number; w: number; top: number; h: number };

// §3.3 — the skyline. Each box, in list order, goes to the smallest top (y)
// where its width fits; on a tie the wider width, then the leftmost. It rests
// on the tallest box below it. Pure: the same input gives the same layout.
export function pack(items: PackItem[], cols: number): { places: Place[]; height: number } {
  const bottom = new Array<number>(cols).fill(0);
  const places = items.map((it) => {
    let best: { x: number; w: number; top: number } | null = null;
    const hi = Math.min(it.want, cols);
    for (let w = hi; w >= Math.min(it.least, hi); w--) {
      for (let x = 0; x + w <= cols; x++) {
        const top = Math.max(...bottom.slice(x, x + w));
        if (!best || top < best.top) best = { x, w, top };
      }
    }
    const p = { ...best!, h: it.heightAt(best!.w) };
    bottom.fill(p.top + p.h + GAP_PX, p.x, p.x + p.w);
    return p;
  });
  return { places, height: gridHeight(places) };
}

// §3.6 — a height-only change: every box keeps its columns and width; in list
// order each drops to rest on the boxes below it.
export function settleTops(places: { x: number; w: number }[], heights: number[], cols: number): { places: Place[]; height: number } {
  const bottom = new Array<number>(cols).fill(0);
  const out = places.map((p, i) => {
    const top = Math.max(...bottom.slice(p.x, p.x + p.w));
    bottom.fill(top + heights[i] + GAP_PX, p.x, p.x + p.w);
    return { x: p.x, w: p.w, top, h: heights[i] };
  });
  return { places: out, height: gridHeight(out) };
}

function gridHeight(places: Place[]): number {
  return places.reduce((m, p) => Math.max(m, p.top + p.h), 0);
}

// SPEC-ultrawide-fluid-frame (Phase 1b) — the JS mirror of the CONTENT_WIDTH
// frame (src/layout.ts: `max-w-[max(1536px,92vw)] px-4`). The frame caps at
// 1536px on standard desktops and grows fluidly as 92vw beyond ~1670px, so big
// monitors (2560/3840) use their width instead of a fixed centered island.
// frameContentPx returns the INNER width the `.app-grid` packs into (frame
// minus the px-4 padding). The app reads the grid's real width; tests use this
// to work out the column count at a viewport width. Keep in lock-step with the
// CSS token; ultrawide-frame.test.ts guards the pairing.
export const FRAME_MAX_PX = 1536;
export const FRAME_FLUID_VW = 0.92;
export const FRAME_PAD_PX = 32;
export function frameContentPx(vw: number): number {
  return Math.min(vw, Math.max(FRAME_MAX_PX, vw * FRAME_FLUID_VW)) - FRAME_PAD_PX;
}

// A box is one App Grid container: a category plus the caller's own tools in it.
// An empty `id` marks the synthetic "Uncategorized" box (no real category → no
// width selector, no persistence).
// `kind: 'favorites'` marks the synthetic Favorites box (SPEC-favorites-recents
// §4.1): the viewer's starred apps, copied from their own boxes.
// `across` is the box's Tiles across setting: 0 (Auto) or 1–6.
export type Box = {
  id: string;
  title: string;
  across: number;
  tools: Service[];
  kind?: 'favorites';
};

// SPEC-favorites-recents §4.1 — the Favorites box's id (the name v5 Q2 used).
export const FAVORITES_BOX_ID = '__favorites__';
export const FAVORITES_TITLE = 'Favorites';

// isCategoryBox answers "is this a real box": a category the household made,
// which can fold, be managed and be dragged. Not Uncategorized (empty id) and
// not the Favorites box. Every such check goes through here (§4.1, AC-005).
export function isCategoryBox(b: Box): boolean {
  return b.id !== '' && b.kind === undefined;
}

export function isFavoritesBox(b: Box): boolean {
  return b.kind === 'favorites';
}

// favoritesBox builds the Favorites box from the category boxes (OQ-3): every
// favorite app in page order (box order, then the order inside each box,
// Uncategorized last). Null when there are none (AC-001): never an empty box.
// Auto, like Uncategorized (SPEC-box-layout-fill §3.8; was half the row, OQ-4).
export function favoritesBox(boxes: Box[]): Box | null {
  const tools = boxes.filter((b) => !isFavoritesBox(b)).flatMap((b) => b.tools.filter((t) => t.favorite));
  if (tools.length === 0) return null;
  return { id: FAVORITES_BOX_ID, title: FAVORITES_TITLE, across: 0, tools, kind: 'favorites' };
}

const UNCATEGORIZED_TITLE = 'Uncategorized';

// boxesFromData maps the shared categories (in their admin sort order) to boxes,
// filling each with the caller's OWN services for that category (AC-024). An
// empty category still yields a box with no tools (AC-012). Services with no
// category collect into a single trailing "Uncategorized" box, rendered only
// when at least one such service exists.
export function boxesFromData(categories: Category[], services: Service[]): Box[] {
  const byCategory = new Map<string, Service[]>();
  const uncategorized: Service[] = [];
  for (const s of services) {
    if (s.categoryId) {
      const list = byCategory.get(s.categoryId) ?? [];
      list.push(s);
      byCategory.set(s.categoryId, list);
    } else {
      uncategorized.push(s);
    }
  }

  const ordered = [...categories].sort((a, b) => a.sortIndex - b.sortIndex);
  const boxes: Box[] = ordered.map((c) => ({
    id: c.id,
    title: c.name,
    across: acrossOf(c),
    tools: byCategory.get(c.id) ?? [],
  }));

  if (uncategorized.length > 0) {
    boxes.push({ id: '', title: UNCATEGORIZED_TITLE, across: 0, tools: uncategorized });
  }
  return boxes;
}

// moveCategory reorders the boxes for Edit-Dashboard drag-to-reorder: it takes the
// admin (sortIndex) order, moves `activeId` into `overId`'s slot preserving every
// other box's relative order, and rewrites sortIndex to the new contiguous
// positions so boxesFromData renders the new order. Returns the input untouched
// (same reference) when the drop is a no-op or an id is unknown, so callers can
// skip a needless persist. AppGrid's onDragEnd persists the new id order via
// setCategoryOrder — the same whole-array contract the old Catalog reorder used.
export function moveCategory(categories: Category[], activeId: string, overId: string): Category[] {
  if (activeId === overId) return categories;
  const ordered = [...categories].sort((a, b) => a.sortIndex - b.sortIndex);
  const from = ordered.findIndex((c) => c.id === activeId);
  const to = ordered.findIndex((c) => c.id === overId);
  if (from < 0 || to < 0) return categories;
  const moved = ordered.slice();
  const [item] = moved.splice(from, 1);
  moved.splice(to, 0, item);
  return moved.map((c, i) => ({ ...c, sortIndex: i }));
}
