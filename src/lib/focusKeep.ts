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
