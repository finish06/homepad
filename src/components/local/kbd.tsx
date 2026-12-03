import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration §5 — a local stand-in for the registry's v2.1
// `kbd` (DS spec AC-KB01–KB03; design-system #21), seeded from upstream
// base-nova/kbd on v2 tokens. A hint is decorative: the group is aria-hidden
// and the control it describes carries aria-keyshortcuts. Hidden on a coarse
// pointer (no ⌘ key on the iPad or a phone in normal use).

export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'pointer-events-none inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none',
        className,
      )}
      {...props}
    />
  );
}

export function KbdGroup({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      data-slot="kbd-group"
      aria-hidden="true"
      className={cn('inline-flex items-center gap-1 pointer-coarse:hidden', className)}
      {...props}
    />
  );
}
