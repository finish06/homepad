import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration R8 — the look of the Accounts dialogs, on v2
// tokens: the registry `dialog`'s veil and card (--background at 80%, a
// --popover card with a --border edge, radius-xl, shadow-lg) and FormDialog's
// pinned header / scrolling body / pinned footer.
//
// The shell stays homepad's Modal (src/ui/Modal.tsx), with each dialog's own
// Escape, Tab wrap and focus rules, because these dialogs open on top of the
// Admin Panel, which is still a Modal (R7): one dialog system per stack until
// the panel moves to the registry dialog, when these move with it.

// The veil. z-70 clears the Admin Panel (60); the confirms that open from the
// kid editor sit one layer higher.
export const OVERLAY = 'fixed inset-0 z-70 flex items-center justify-center bg-background/80 p-4';
export const OVERLAY_TOP = cn(OVERLAY, 'z-80');

// The card. Callers add a width.
export const PANEL =
  'flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-xl border border-border bg-popover text-sm text-popover-foreground shadow-lg';

export const HEAD = 'flex shrink-0 items-start justify-between gap-3 px-6 pt-6 pb-4';
export const TITLE = 'font-display text-lg leading-7 font-semibold text-popover-foreground';
// Only this region scrolls.
export const BODY = 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-4';
// The safe-area inset keeps it above the iPhone home bar.
export const FOOT =
  'flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-border px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]';

// A confirm: one card, title, body, actions; no scrolling regions.
export const CONFIRM = cn(PANEL, 'max-w-md gap-4 p-6');
export const CONFIRM_BODY = 'flex flex-col gap-2.5 text-sm leading-6 text-muted-foreground';
export const CONFIRM_ACTIONS = 'flex flex-wrap justify-end gap-3';

// Field label, help and error lines.
export const LABEL = 'text-sm leading-5 font-medium text-foreground';
export const NOTE = 'text-sm leading-5 text-muted-foreground';
export const ERROR = 'text-sm leading-5 text-danger-text';
// The amber "affects everyone" line.
export const WARN = 'text-sm leading-5 text-warning-text';

// An account or invite row: a --card row with a --border edge, at least 48px.
export const LIST = 'mt-3 flex flex-col gap-2';
export const ROW =
  'flex min-h-12 items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground';
export const SUMMARY = 'min-w-0 flex-1 truncate text-muted-foreground';
