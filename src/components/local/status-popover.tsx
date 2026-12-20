import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';

import { cn } from '@/lib/utils';
import { POPUP } from './header-menu-content';

// SPEC-tile-status-history D-1, D-2 — a LOCAL popover on Base UI. The pinned
// registry tag (v2.1.0) ships no `popover`; when a tag does, this file is
// replaced by it and the status panel keeps its props (design-system issue
// to follow, as for status-meter.tsx).
//
// From 640px it is a non-modal popover anchored to the tile's status: a
// portal and a fixed positioner, so no group or grid overflow can clip it and
// a scrolling page never leaves it a frame behind (HeaderMenuContent's
// reason); 8px of collision padding, flip above, shift sideways (AC-022).
// The popup classes are the registry's POPUP (verbatim, guarded by
// tests/infra/header-menu-content.test.ts), with the padding and scroll
// taken off: the panel lays out its own fixed-size sections.
//
// Below 640px the same component is a modal bottom sheet (status-panel.css
// restyles the positioner and popup), one Base UI popover restyled at the
// breakpoint rather than a dialog swapped in, so a rotating device never
// remounts it (FormDialog's reason). Modal there: focus is trapped, the page
// behind is dimmed and a tap on it closes the sheet (AC-023, AC-025).

export const SHEET_QUERY = '(max-width: 639.98px)';

// True below 640px. Read on the first render (no flash of the wrong shape)
// and followed as the viewport changes.
export function useIsSheet(): boolean {
  const [sheet, setSheet] = useState(() => window.matchMedia?.(SHEET_QUERY).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(SHEET_QUERY);
    if (!mq) return;
    const on = () => setSheet(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return sheet;
}

export type StatusPopoverCloseReason = 'escape' | 'outside' | 'focus-out' | 'other';

export function StatusPopover({
  anchor,
  edge = 'start',
  sheet,
  popupId,
  label,
  initialFocus,
  onClose,
  className,
  children,
}: {
  anchor: HTMLElement;
  // Which edge of the anchor the popover lines up with. Only that edge is
  // the anchor: the status's words change width with the status (✓ vs ✕,
  // "Online · 41 ms" vs "Down · 6m"), and the popover must not move with
  // them (AC-031). A List row's status ends at a fixed place, so it lines up
  // with the end; elsewhere the status starts at a fixed place.
  edge?: 'start' | 'end';
  sheet: boolean;
  popupId: string;
  // The dialog's accessible name ("Sonarr status").
  label: string;
  initialFocus: RefObject<HTMLElement | null>;
  // Base UI asked to close (Escape, a press outside, focus leaving). A press
  // on the anchor itself is not "outside": the anchor's own click toggles.
  onClose: (reason: StatusPopoverCloseReason) => void;
  className?: string;
  children: ReactNode;
}) {
  // The anchor's layout box, not its painted one: a status that pulses on a
  // change (SPEC-242 D-4, a transform) must not nudge the popover.
  const virtualAnchor = useMemo(
    () => ({
      contextElement: anchor,
      getBoundingClientRect: () => {
        // offsetLeft/Top count from the offset parent's padding edge and
        // ignore its own scrolling: start from its border box, step in by
        // its border, and take its scroll off.
        const op = anchor.offsetParent;
        const p = op?.getBoundingClientRect();
        const r =
          op && p
            ? {
                left: p.left + op.clientLeft - op.scrollLeft + anchor.offsetLeft,
                top: p.top + op.clientTop - op.scrollTop + anchor.offsetTop,
                width: anchor.offsetWidth,
                height: anchor.offsetHeight,
              }
            : anchor.getBoundingClientRect();
        return new DOMRect(edge === 'end' ? r.left + r.width : r.left, r.top, 0, r.height);
      },
    }),
    [anchor, edge],
  );
  return (
    <PopoverPrimitive.Root
      open
      modal={sheet}
      onOpenChange={(open, details) => {
        if (open) return;
        const target = details.event?.target;
        if (details.reason === 'outside-press' && target instanceof Node && anchor.contains(target)) {
          details.cancel();
          return;
        }
        onClose(
          details.reason === 'escape-key'
            ? 'escape'
            : details.reason === 'outside-press'
              ? 'outside'
              : details.reason === 'focus-out'
                ? 'focus-out'
                : 'other',
        );
      }}
    >
      <PopoverPrimitive.Portal>
        {sheet && <PopoverPrimitive.Backdrop data-slot="status-popover-backdrop" className="status-popover-backdrop" data-testid="status-popover-backdrop" />}
        <PopoverPrimitive.Positioner
          className="status-popover-positioner isolate z-50"
          data-sheet={sheet || undefined}
          anchor={virtualAnchor}
          positionMethod="fixed"
          side="bottom"
          align={edge}
          sideOffset={8}
          collisionPadding={8}
          collisionAvoidance={{ side: 'flip', align: 'shift', fallbackAxisSide: 'none' }}
          // With no room above or below either, it shifts up or down to stay
          // whole on screen (over its own tile) rather than be cut short.
          // The panel closes when its tile leaves the view (AC-027).
          sticky
        >
          <PopoverPrimitive.Popup
            id={popupId}
            role="dialog"
            aria-label={label}
            initialFocus={initialFocus}
            // The panel returns focus itself (it knows why it closed).
            finalFocus={false}
            data-slot="status-popover"
            data-sheet={sheet || undefined}
            className={cn(POPUP, 'p-0 overflow-hidden', 'status-popover', className)}
          >
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export const StatusPopoverClose = PopoverPrimitive.Close;
