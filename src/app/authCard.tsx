import type { ComponentProps, ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration R9 — the one card the signed-out screens
// share (sign-in, join, reset, the chunk-error page), built from the
// @homelab registry: card, label, input, button, alert and spinner, on the
// flat --background (R2). The `auth-*` class names stay on the elements only
// as stable hooks for tests and the browser gate's measurements; no
// stylesheet rule styles them any more, except the autofill override for
// .auth-field and the shared .auth-spin (index.css).

// The page: the card centred on the ground, the build id at the foot.
export function AuthMain({ children, footer = true }: { children: ReactNode; footer?: boolean }) {
  return (
    <main className="app-surface auth-main relative flex min-h-dvh flex-col items-center justify-center p-6 font-sans">
      {children}
      {/* #9 — faint version footer so an operator can see which build they're
          hitting before authenticating. */}
      {footer && (
        <p className="auth-footer absolute inset-x-0 bottom-4 text-center text-xs text-muted-foreground" data-testid="auth-footer">
          homepad v{__APP_VERSION__}
        </p>
      )}
    </main>
  );
}

// The card itself. 400px wide at most, 24px inside, no gap of its own (the
// screens space their rows).
export function AuthCard({ className, ...props }: ComponentProps<typeof Card>) {
  return <Card className={cn('w-full max-w-100 gap-0 px-6', className)} {...props} />;
}

export function AuthLogo() {
  return <img src="/icon-192.png" alt="homepad" className="auth-logo mb-4 size-11 rounded-xl" />;
}

export function AuthTitle({ className, ...props }: ComponentProps<'h1'>) {
  return <h1 className={cn('auth-title text-xl font-semibold text-card-foreground', className)} {...props} />;
}

export function AuthSubtitle({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('auth-subtitle text-sm text-muted-foreground', className)} {...props} />;
}

export function AuthLabel({ className, ...props }: ComponentProps<typeof Label>) {
  return <Label className={cn('auth-label', className)} {...props} />;
}

// 16px text (no iOS focus zoom), the --input boundary, and 44px tall on every
// pointer: a sign-in card is all targets (#177).
export function AuthInput({ className, ...props }: ComponentProps<typeof Input>) {
  return <Input className={cn('auth-field mt-1.5 min-h-[44px]', className)} {...props} />;
}

// A card-level error: the registry alert (danger tint, glyph and words).
export function AuthAlert({ className, ...props }: ComponentProps<typeof Alert>) {
  return <Alert variant="destructive" className={cn('auth-error', className)} {...props} />;
}

// A field-level error, tied to its field by id: --danger-text words.
export function AuthFieldError({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('auth-error mt-1.5 text-sm text-danger-text', className)} {...props} />;
}

// The primary action. Full width and 44px tall, so the busy label and its
// spinner take the same box as the resting label: nothing moves (§3.1 AC-D03).
export function AuthSubmit({
  busy,
  busyLabel,
  className,
  children,
  ...props
}: ComponentProps<typeof Button> & { busy?: boolean; busyLabel?: string }) {
  return (
    <Button type="submit" disabled={busy} className={cn('auth-cta mt-5 min-h-[44px] w-full', className)} {...props}>
      {busy ? (
        <>
          <Spinner aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

// A primary action that isn't a form submit (Try again, Go to sign in).
export function AuthAction({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button type="button" className={cn('auth-cta mt-5 min-h-[44px] w-full', className)} {...props} />;
}

// The quiet second action under the primary one (Create account, Keep me here).
export function AuthSecondaryAction({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn('auth-secondary mt-3 min-h-[44px] w-full text-muted-foreground hover:text-foreground', className)}
      {...props}
    />
  );
}

// The non-form states of the join and reset screens: logo, title, body.
export function AuthPanel({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <AuthCard className={className}>
      <AuthLogo />
      <AuthTitle>{title}</AuthTitle>
      {children}
    </AuthCard>
  );
}

// "Checking…": a spinner under the title, named for screen readers.
export function AuthLoading({ label }: { label: string }) {
  return (
    <div role="status" className="mt-8 flex justify-center">
      <Spinner aria-hidden="true" className="size-5 text-muted-foreground" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
