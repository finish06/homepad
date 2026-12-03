import { CircleCheckIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration R10 — the one look for homepad's toasts (the
// cap5 status toasts and the App Grid's save toast), drawn like the registry
// `toast` (--popover surface, --border edge, a status glyph that is shape plus
// --danger / --success / --warning, so colour is never the only cue).
//
// The registry `toast` itself is not installed. It is CSP-safe (Base UI Toast
// injects no <style> or <script>), but its manager is a different model:
// newest-in-front collapsed stack, and `limit` hides the oldest instead of
// queueing the newest. cap5 AC-008 shows the oldest three and queues the rest,
// and SPEC-ui-quick-wins AC-008/AC-009 hand focus on to the next toast or the
// alert bell. Those stay homepad's; only the look is the design system's.

export const TOAST_SURFACE = cn(
  'pointer-events-auto flex min-w-56 max-w-xs items-center gap-3 rounded-lg border border-border bg-popover text-sm text-popover-foreground shadow-lg',
  // Enter: a short rise from below (Tailwind's `starting:` is @starting-style).
  // theme-base cuts every transition to 0.01ms under prefers-reduced-motion,
  // so reduced-motion users get an instant appear (cap5 AC-011).
  'transition-[opacity,translate] duration-(--duration-slow) ease-(--ease-out) starting:translate-y-2 starting:opacity-0',
);

export type ToastTone = 'danger' | 'success' | 'warning';

const GLYPH = {
  danger: [OctagonXIcon, 'text-danger'],
  success: [CircleCheckIcon, 'text-success'],
  warning: [TriangleAlertIcon, 'text-warning'],
} as const;

export function ToastGlyph({ tone }: { tone: ToastTone }) {
  const [Icon, color] = GLYPH[tone];
  return <Icon aria-hidden="true" data-testid="toast-glyph" data-tone={tone} className={cn('size-4 shrink-0', color)} />;
}
