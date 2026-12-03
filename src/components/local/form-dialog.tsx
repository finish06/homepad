import type { ComponentProps, ReactNode, RefObject } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration R6 (U-4) — the one shell for homepad's form
// dialogs (Add app, Edit tile), built from the registry `dialog`.
//
// Below 640px it is a bottom sheet; from 640px a centred dialog (Kare's mock:
// "a sheet from the bottom on phone, a dialog on iPad and desktop"). It is one
// Base UI dialog restyled at the breakpoint, not a `sheet` swapped for a
// `dialog`: swapping components at 640px would remount the form (and lose its
// focus and draft) when an iPad rotates. The registry sheet's own "responsive"
// side is a right-hand panel at 640px, which a form doesn't want (the mock).
//
// The fields scroll in their own area and the footer stays pinned, so the
// primary action is always on screen (design-system #17's workaround, in app
// code). Base UI owns the focus trap, focus return, scroll lock and the
// Escape / outside-press dismissal; both arrive in `onDismiss` with the reason,
// so a dirty form can ask before it closes instead of closing.

export type DismissReason = 'escape' | 'outside';

const SHEET_THEN_DIALOG = cn(
  // phone: pinned to the bottom edge, full width, rounded top
  'flex flex-col gap-0 overflow-hidden p-0',
  'top-auto bottom-0 left-0 w-full max-w-none translate-x-0 translate-y-0 rounded-t-xl rounded-b-none border-x-0 border-b-0 max-h-[85dvh]',
  // Callers close it by unmounting, so there is an entry transition only.
  'transition-[opacity,translate,scale] data-starting-style:translate-y-10 data-starting-style:scale-100',
  // 640px and up: the centred dialog
  'sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:max-h-[90dvh]',
  'sm:data-starting-style:-translate-y-1/2 sm:data-starting-style:scale-95',
  // The overlay layer homepad's form dialogs had (z-60, over the z-50 menus),
  // not the registry dialog's default z-50 (#874 review).
  'z-60',
);

export function FormDialog({
  onDismiss,
  initialFocus,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof DialogContent>, 'initialFocus'> & {
  onDismiss: (reason: DismissReason) => void;
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        // Escape and outside press are routed to the caller; the close buttons
        // in the form call their own handlers. Only a press outside counts as
        // 'outside'; anything else that asks to close (a close watcher, the
        // Android back gesture) is the Escape path, which a form handles
        // with care (#874 review).
        onDismiss(details.reason === 'outside-press' ? 'outside' : 'escape');
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-modal="true"
        initialFocus={initialFocus}
        className={cn(SHEET_THEN_DIALOG, className)}
        {...props}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function FormDialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="form-dialog-header" className={cn('flex shrink-0 items-start justify-between gap-3 px-6 pt-6 pb-4', className)} {...props} />;
}

// Only this region scrolls.
export function FormDialogBody({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="form-dialog-body" className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-4', className)} {...props} />;
}

// Pinned: the safe-area inset keeps it above the iPhone home bar.
export function FormDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="form-dialog-footer"
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-border bg-popover px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
        className,
      )}
      {...props}
    />
  );
}

// A native <select> or <textarea> drawn like the registry `input` (registry
// `select` is not installed: its popup injects an inline <style>, which the CSP
// blocks). `data-slot` puts it under theme-base's coarse 44px floor, like the
// registry controls (hp-legacy-floor.css lifts that floor only off legacy
// controls).
export const NATIVE_FIELD =
  'w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground transition-colors duration-(--duration-fast) placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive';
