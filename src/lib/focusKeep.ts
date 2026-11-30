import { useLayoutEffect, useRef, type FocusEvent, type RefObject } from 'react';

// SPEC-health-triage — shared pieces for "never drop focus to <body>" when a
// part of the page unmounts or loses the element that held focus.

// A tile's wrapper in a grid, by service id. One lookup for locate, focus
// recovery and the Library's focus return, so a change to the wrapper's
// class or attribute can't fix one and break the others.
const TILE_WRAP = '.app-grid-tool-wrap[data-service-id]';
export function findTileWrap(root: ParentNode | null | undefined, serviceId: string): HTMLElement | undefined {
  return Array.from(root?.querySelectorAll<HTMLElement>(TILE_WRAP) ?? []).find((el) => el.dataset.serviceId === serviceId);
}
// The tile wrapper an element sits in, if any.
export function closestTileWrap(el: Element | null): HTMLElement | null {
  return el?.closest<HTMLElement>(TILE_WRAP) ?? null;
}

// A box in a grid, by box id. One lookup for focus recovery and the
// removal's focus move, for the same reason as findTileWrap.
export function findBox(root: ParentNode | null | undefined, boxId: string): HTMLElement | undefined {
  return Array.from(root?.querySelectorAll<HTMLElement>('[data-box-id]') ?? []).find((el) => el.dataset.boxId === boxId);
}

// §4.4, AC-029a, #812 — a focused spot in the grid or Recently opened that a
// commit can take away: a tile (its service id), a Recently opened item (its
// service id), or a box's chevron or title (`part`), with the box it sits in.
export type FocusSpot = {
  tile: string | null;
  recent: string | null;
  part: 'box-chevron' | 'box-title' | null;
  boxId: string | null;
};
const LINK = '[data-testid="tool-link"]';
const RECENT_ITEM = '[data-testid="recently-opened-item"][data-service-id]';

// The spot an element is, or null for anything else (a menu or popover in a
// box returns its own focus, so it is never recorded).
export function focusSpotOf(el: HTMLElement): FocusSpot | null {
  const boxId = el.closest<HTMLElement>('[data-box-id]')?.dataset.boxId ?? null;
  const wrap = closestTileWrap(el);
  if (wrap) return { tile: wrap.dataset.serviceId!, recent: null, part: null, boxId };
  const recent = el.closest<HTMLElement>(RECENT_ITEM);
  if (recent) return { tile: null, recent: recent.dataset.serviceId!, part: null, boxId: null };
  const part = el.dataset.testid;
  if (boxId !== null && (part === 'box-chevron' || part === 'box-title')) return { tile: null, recent: null, part, boxId };
  return null;
}

// Where focus goes once a spot's element is gone, in this order: the same
// spot drawn again (a tile's link, the Recently opened item, the chevron or
// title); the first tile left in its box; its box's chevron, else title (the
// box is folded); the first tile left in the grid. Null if none is drawn.
// Recently opened sits next to the grid, in the same parent.
export function focusFallback(grid: HTMLElement | null, spot: FocusSpot): HTMLElement | null {
  const box = spot.boxId === null ? undefined : findBox(grid, spot.boxId);
  const q = (root: ParentNode | null | undefined, sel: string) => root?.querySelector<HTMLElement>(sel) ?? null;
  let same: HTMLElement | null = null;
  if (spot.tile !== null) same = q(findTileWrap(grid, spot.tile), LINK);
  else if (spot.recent !== null) {
    same =
      Array.from(grid?.parentElement?.querySelectorAll<HTMLElement>(RECENT_ITEM) ?? []).find(
        (el) => el.dataset.serviceId === spot.recent,
      ) ?? null;
  } else if (spot.part !== null) same = q(box, `[data-testid="${spot.part}"]`);
  return (
    same ??
    q(box, LINK) ??
    q(box, '[data-testid="box-chevron"]') ??
    q(box, '[data-testid="box-title"]') ??
    q(grid, LINK)
  );
}

// Calls `onLost` if, as the component unmounts, focus is inside `ref`'s
// element. React runs a function component's layout-effect cleanup before it
// removes that component's DOM, so the check still sees the focused node.
export function useOnUnmountWithFocus(ref: RefObject<HTMLElement>, onLost: () => void): void {
  const cb = useRef(onLost);
  cb.current = onLost;
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el && el.contains(document.activeElement)) cb.current();
    };
  }, [ref]);
}

// A blur handler that forgets `record` when focus really left: the element is
// still on the page a moment later (the user moved on, or clicked blank
// space). A blur caused by the element's own removal keeps the record, so a
// layout effect in the same commit can put focus somewhere real.
// `record` holds the element, or an object whose `el` is the element.
export function forgetOnRealBlur(record: { current: HTMLElement | { el: HTMLElement } | null }) {
  return (e: FocusEvent) => {
    const el = e.target as HTMLElement;
    queueMicrotask(() => {
      const cur = record.current;
      const held = cur instanceof HTMLElement ? cur : cur?.el;
      if (el.isConnected && held === el) record.current = null;
    });
  };
}
