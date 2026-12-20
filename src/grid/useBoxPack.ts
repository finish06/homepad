import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { columnCount, GAP_PX, narrowest, pack, settleTops, wantedAcross, type Place } from './appGridLayout';
import type { TileDensity } from './tileDensity';

// SPEC-box-layout-fill §3.5, §3.6 — the packed grid, settled before the first
// paint. JavaScript picks each box's column (--x), width in columns (--w) and
// top (--top), and the grid's column count (--cols, data-columns) and height
// (--grid-h). CSS turns columns into pixels from 641px up
// (.app-grid[data-packed], index.css); at 640px and below CSS ignores all of
// it and stacks the boxes in list order (D-12), so a phone never paints the
// desktop layout. Until the first pack (and if packing throws) the boxes are
// a plain stack in list order.
//
// The variables are written straight to the elements, not through React's
// style prop, so a re-render (a status poll) never touches them, and so the
// layout effect can measure, pack and apply in the same task React commits
// in: the browser paints once, with the final layout (D-7).

// The box's content width below which its header's chips take a second line
// (D-16, #923): a 280px box less its 16px padding each side. index.css's
// container query on .app-grid-box uses the same number.
export const HEADER_WRAP_PX = 248;
// The second header line: a 4px gap and the 20px chip row.
const HEADER_LINE2_PX = 24;
const DESKTOP = '(min-width: 641px)';
const ANCHOR_TTL_MS = 1000;

export type PackBox = { key: string; across: number; count: number };

type Last = {
  cols: number;
  width: number;
  key: string;
  els: HTMLElement[];
  places: Place[];
  heights: number[];
  lines: boolean[];
  // The two column counts a scrollbar flipped between (§3.5 step 3), when it
  // did: the smaller was kept, and either width keeps it.
  flip?: { cols: number[]; widths: number[] };
};

const twoLine = (boxPx: number) => boxPx - 2 * 16 < HEADER_WRAP_PX;

function boxPx(w: number, width: number, cols: number): number {
  const cw = (width + GAP_PX) / cols - GAP_PX;
  return w * cw + (w - 1) * GAP_PX;
}

const heightOf = (el: Element) => el.getBoundingClientRect().height;

// The height model (§3.5): a box's height at w tiles across is its chrome
// (header, padding, gaps, any rename row or delete confirm) plus each tile
// row at w (a row is as tall as its tallest tile) and the gaps between rows.
// A tile's own height doesn't depend on its width, so each tile's natural
// height is read once (tiles top-aligned for the read, so none is stretched
// to its row) and the rows are worked out for any w.
function measure(grid: HTMLElement, els: HTMLElement[]): ((w: number, width: number, cols: number) => number)[] {
  const minHeights = new Map(els.map((el) => [el, parseFloat(getComputedStyle(el).minHeight) || 0]));
  grid.classList.add('is-measuring');
  try {
    return els.map((el) => {
      const rect = el.getBoundingClientRect();
      const lineNow = twoLine(rect.width);
      const tools = el.querySelector<HTMLElement>('.app-grid-tools');
      const tiles = tools ? Array.from(tools.children, heightOf) : [];
      const gap = tools ? parseFloat(getComputedStyle(tools).rowGap) || 0 : 0;
      const body = tools ? heightOf(tools) : 0;
      // Measured with min-height off (is-measuring), so a short box's chrome
      // isn't inflated; the box's own min-height applies to the result.
      const chrome = rect.height - body - (lineNow ? HEADER_LINE2_PX : 0);
      const floor = minHeights.get(el) ?? 0;
      return (w, width, cols) => {
        let rows = 0;
        for (let i = 0; i < tiles.length; i += w) rows += Math.max(...tiles.slice(i, i + w)) + (i > 0 ? gap : 0);
        return Math.max(floor, chrome + (twoLine(boxPx(w, width, cols)) ? HEADER_LINE2_PX : 0) + (tiles.length ? rows : body));
      };
    });
  } finally {
    grid.classList.remove('is-measuring');
  }
}

function apply(grid: HTMLElement, els: HTMLElement[], places: Place[], cols: number, height: number) {
  grid.setAttribute('data-packed', '');
  grid.setAttribute('data-columns', String(cols));
  grid.style.setProperty('--cols', String(cols));
  grid.style.setProperty('--grid-h', `${Math.ceil(height)}px`);
  els.forEach((el, i) => {
    const p = places[i];
    el.style.setProperty('--x', String(p.x));
    el.style.setProperty('--w', String(p.w));
    el.style.setProperty('--top', `${Math.round(p.top)}px`);
  });
}

function unpack(grid: HTMLElement) {
  grid.removeAttribute('data-packed');
  grid.removeAttribute('data-columns');
  // A stale --w would otherwise still answer "how many across here?" (the
  // menu's "Showing N here" line) on the phone stack.
  for (const el of boxEls(grid)) for (const v of ['--x', '--w', '--top']) el.style.removeProperty(v);
}

function boxEls(grid: HTMLElement): HTMLElement[] {
  return Array.from(grid.querySelectorAll<HTMLElement>(':scope > .app-grid-box'));
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

export type BoxPackOptions = {
  // While a box is dragged nothing moves (D-9); a change meanwhile is packed
  // after the drop or cancel.
  frozen?: boolean;
  // The box the user just acted on (a fold, a new setting): its header keeps
  // its place on screen, and the page scrolls by however much it moved (§3.6).
  // `at` is when it was set (performance.now()): an anchor no pack used within
  // ANCHOR_TTL_MS (a setting picked again, a phone width) expires, so it can
  // never scroll the page on some later, unrelated pack.
  anchor?: { current: { key: string; y: number; at: number } | null };
  // Told at the end of every update, packed or not (the grid shows and rings
  // a moved box after a drop, and drops the request either way).
  onPacked?: () => void;
};

export function useBoxPack(
  gridRef: RefObject<HTMLElement | null>,
  boxes: PackBox[],
  density: TileDensity,
  { frozen = false, anchor, onPacked }: BoxPackOptions = {},
) {
  const last = useRef<Last | null>(null);
  const live = useRef({ boxes, density, frozen, anchor, onPacked, pending: false });
  live.current = { ...live.current, boxes, density, frozen, anchor, onPacked };

  // `fromCommit`: the per-commit check. With the same boxes, settings,
  // elements and width it does nothing (no reads beyond the width): a height
  // change shows up as a ResizeObserver entry, which runs the height check.
  const update = useRef((force: boolean, fromCommit = false) => {
    try {
      pass(force, fromCommit);
    } finally {
      live.current.onPacked?.();
    }
  });
  function pass(force: boolean, fromCommit: boolean) {
    const grid = gridRef.current;
    const s = live.current;
    if (!grid) return;
    if (typeof window.matchMedia === 'function' && !window.matchMedia(DESKTOP).matches) {
      if (last.current || grid.hasAttribute('data-packed')) unpack(grid);
      last.current = null;
      return;
    }
    if (s.frozen) {
      s.pending = true;
      return;
    }
    if (s.pending) {
      // The drop (or cancel): check everything, heights included, since the
      // observer's entries were set aside meanwhile. Not a forced pack: a
      // cancelled drag with nothing changed packs nothing, and a remembered
      // scrollbar flip still holds (#944). A drop changes the order, which
      // the key below sees, so it is a full pack.
      s.pending = false;
      fromCommit = false;
    }
    const els = boxEls(grid);
    // The DOM and the list disagree (it shouldn't happen: both come from the
    // same commit). The old places would belong to other boxes, so fall back
    // to the plain stack in list order rather than leave them on screen (#944).
    if (els.length !== s.boxes.length) {
      if (last.current || grid.hasAttribute('data-packed')) unpack(grid);
      last.current = null;
      return;
    }
    const k = s.density + '|' + s.boxes.map((b) => `${b.key}:${b.across}:${b.count}`).join(',');
    const prev = last.current;
    const sameEls = !!prev && prev.els.length === els.length && prev.els.every((e, i) => e === els[i]);
    // A commit with the same boxes, settings and elements: nothing to do, and
    // no layout read. The observer reports any width or height change on its
    // own (#944: the width was read on every render, a status poll included).
    // Not while a box asked to keep its place (an anchor): that commit is
    // checked in full, so the anchor is held or dropped here, not left to
    // expire.
    if (fromCommit && !force && observing() && prev && sameEls && prev.key === k && !s.anchor?.current) return;
    let width = grid.clientWidth;
    if (width <= 0) return;
    let cols = columnCount(width, s.density);
    const anchorEl = s.anchor?.current ? els[s.boxes.findIndex((b) => b.key === s.anchor!.current!.key)] : undefined;
    // After a flip the page sits at one of the two widths; the smaller count
    // stays (AC-020) rather than packing again and flipping back.
    if (!force && prev?.flip && sameEls && prev.key === k && prev.flip.widths.some((w) => near(w, width))) cols = prev.cols;

    // §3.6 — inside one column count, with the same boxes and settings, only
    // heights can have changed: tops only. A header that crossed 280px
    // changes the box's height at every width, so it re-packs.
    if (!force && prev && sameEls && prev.key === k && prev.cols === cols) {
      if (fromCommit && near(width, prev.width)) return;
      const heights = els.map(heightOf);
      if (heights.every((h, i) => near(h, prev.heights[i])) && near(width, prev.width)) return;
      // Only a width change can move a header across 280px.
      const lines = near(width, prev.width) ? prev.lines : els.map((el) => twoLine(el.getBoundingClientRect().width));
      if (lines.every((l, i) => l === prev.lines[i])) {
        const { places, height } = settleTops(prev.places, heights, cols);
        apply(grid, els, places, cols, height);
        // The new height can make a classic scrollbar come or go, which
        // narrows or widens the grid. Read the width again: if the column
        // count changed, pack in full now, in this frame, rather than paint a
        // frame with the old columns. (The browser still delivers that width
        // change late, and may log its "ResizeObserver loop" notice for it:
        // the grid resized at a shallower depth than the box that started
        // this. Nothing is drawn wrong.)
        const w2 = grid.clientWidth;
        if (near(w2, width) || columnCount(w2, s.density) === cols) {
          last.current = { ...prev, width: near(w2, width) ? width : w2, places, heights, lines };
          hold(anchorEl);
          return;
        }
        width = w2;
        cols = columnCount(w2, s.density);
      }
    }

    // A full pack (§3.3), measured and settled before the browser paints
    // (§3.5): pack with the model, then read the width again. With a classic
    // scrollbar the page may have started or stopped scrolling; if C flips
    // between two values, the smaller wins. At most three passes. The model
    // doesn't depend on the width, so it is measured once (and again only
    // when a real height disagrees with it).
    let model = measure(grid, els);
    const run = (c: number, w: number) => {
      const items = s.boxes.map((b, i) => {
        const want = wantedAcross(b.count, b.across, c, s.density);
        return { want, least: s.density === 'list' ? want : narrowest(b.count, want), heightAt: (n: number) => model[i](n, w, c) };
      });
      const out = pack(items, c);
      apply(grid, els, out.places, c, out.height);
      return out;
    };
    let out = run(cols, width);
    let flip: Last['flip'];
    // The width each column count was read at, so a flip packs the smaller
    // count with its own width.
    const seen = new Map([[cols, width]]);
    for (let pass = 1; pass < 3; pass++) {
      const w2 = grid.clientWidth;
      const c2 = columnCount(w2, s.density);
      if (c2 === cols) break;
      if (seen.has(c2)) {
        seen.set(cols, width);
        flip = { cols: [cols, c2], widths: [width, w2] };
        cols = Math.min(cols, c2);
        width = seen.get(cols)!;
        out = run(cols, width);
        break;
      }
      seen.set(c2, w2);
      cols = c2;
      width = w2;
      out = run(cols, width);
    }
    // §3.5 step 2 — if a real height differs from the model, pack again with
    // the heights as they are now (nothing has been painted yet).
    if (els.some((el, i) => !near(heightOf(el), out.places[i].h))) {
      model = measure(grid, els);
      out = run(cols, width);
      // Still off (a line that wraps differently at the new width): keep the
      // columns and settle the tops on the real heights.
      const real = els.map(heightOf);
      if (real.some((h, i) => !near(h, out.places[i].h))) {
        out = settleTops(out.places, real, cols);
        apply(grid, els, out.places, cols, out.height);
      }
    }
    last.current = {
      cols,
      width,
      key: k,
      els,
      places: out.places,
      heights: els.map(heightOf),
      lines: els.map((el) => twoLine(el.getBoundingClientRect().width)),
      flip,
    };
    hold(anchorEl);
  }

  // The box acted on keeps its header where it was on screen.
  function hold(el: HTMLElement | undefined) {
    const a = live.current.anchor;
    if (!a?.current) return;
    const { y, at } = a.current;
    a.current = null;
    if (!el || performance.now() - at > ANCHOR_TTL_MS) return;
    const dy = el.getBoundingClientRect().top - y;
    if (Math.abs(dy) >= 0.5) window.scrollBy(0, dy);
  }

  // Width and height changes that no render tells the grid about: a resize, a
  // scrollbar, a font that finished loading, a box's own rename row. The
  // observer runs after layout and before paint. It watches the grid and
  // every box; a box drawn by a later commit (entering arrange mode remounts
  // them all) is added by the layout effect below.
  //
  // The grid's height (--grid-h) is its bottom padding, over a content box 0
  // tall (index.css), and the observer watches content boxes: so writing the
  // height from inside the observer's callback never resizes an observed
  // element shallower than the ones it was told about, which is what raises
  // "ResizeObserver loop completed with undelivered notifications" (#944).
  // Only the grid's width reaches the observer through the grid itself.
  const ro = useRef<ResizeObserver | null>(null);
  const watched = useRef(new Set<Element>());
  const observing = () => ro.current !== null;
  useEffect(
    () => () => {
      ro.current?.disconnect();
      ro.current = null;
      watched.current.clear();
    },
    [],
  );

  // Every commit: a cheap check, or a pack when the boxes, their settings, the
  // density or the elements changed.
  useLayoutEffect(() => {
    safely(false, true);
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    ro.current ??= new ResizeObserver(() => safely(false));
    // Watch the grid and the boxes drawn now; stop watching removed boxes, so
    // a detached box (arrange mode remounts them all) isn't kept alive.
    const now = new Set<Element>([grid, ...boxEls(grid)]);
    for (const el of watched.current) if (!now.has(el)) ro.current.unobserve(el);
    for (const el of now) if (!watched.current.has(el)) ro.current.observe(el);
    watched.current = now;
  });

  function safely(force: boolean, fromCommit = false) {
    try {
      update.current(force, fromCommit);
    } catch {
      // A plain stack in list order: never a blank page (§3.5).
      if (gridRef.current) unpack(gridRef.current);
      last.current = null;
    }
  }
}
