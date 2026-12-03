import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import { avatarColorId } from '@/lib/avatarColor';
import { ACCENTS, type AccentId } from '@/theme/accent';

// SPEC-design-system-v2-migration §5 — a local stand-in for the registry's
// v2.1 `avatar` (DS spec AC-AV01–AV05, AV11; design-system #21), on v2 tokens
// and homepad's identity colours (src/styles/hp-identity.css). Replace with
// `@homelab/avatar` when a tag ships it.
//
// The default is initials on the person's colour: no image (PocketID's picture
// is off by default, AV13), so there is no loading state and nothing moves.
// An avatar is never itself the control (AV05): inside a named button it is
// decorative (aria-hidden); standalone it is an image named by the person.

// Whole class names, so Tailwind's scanner finds every one.
const FILL = {
  blue: 'bg-(--identity-blue) text-(--identity-blue-fg)',
  teal: 'bg-(--identity-teal) text-(--identity-teal-fg)',
  green: 'bg-(--identity-green) text-(--identity-green-fg)',
  yellow: 'bg-(--identity-yellow) text-(--identity-yellow-fg)',
  orange: 'bg-(--identity-orange) text-(--identity-orange-fg)',
  red: 'bg-(--identity-red) text-(--identity-red-fg)',
  pink: 'bg-(--identity-pink) text-(--identity-pink-fg)',
  purple: 'bg-(--identity-purple) text-(--identity-purple-fg)',
} as const;
export const IDENTITY_DOT = {
  blue: 'bg-(--identity-blue)',
  teal: 'bg-(--identity-teal)',
  green: 'bg-(--identity-green)',
  yellow: 'bg-(--identity-yellow)',
  orange: 'bg-(--identity-orange)',
  red: 'bg-(--identity-red)',
  pink: 'bg-(--identity-pink)',
  purple: 'bg-(--identity-purple)',
} as const;

// The hue each stored id shows (hp-identity.css): a colour's name is the colour
// you see, so the kid colour picker reads "Cyan" for the stored `teal`.
// The hue's name, from the one list (src/theme/accent.ts, R3).
export const IDENTITY_LABEL = Object.fromEntries(ACCENTS.map((a) => [a.id, a.label])) as Record<AccentId, string>;

const SIZE = {
  24: 'size-6 text-xs',
  32: 'size-8 text-sm',
  40: 'size-10 text-base',
} as const;

export function Avatar({
  initials,
  color,
  size = 32,
  decorative = false,
  name,
  className,
  ...rest
}: Omit<ComponentProps<'span'>, 'color' | 'children'> & {
  initials: string;
  // An account's stored avatarColor id; unknown or unset reads as blue.
  color?: string;
  size?: keyof typeof SIZE;
  decorative?: boolean;
  // Required when standalone: the image's accessible name.
  name?: string;
  className?: string;
}) {
  const id = avatarColorId(color);
  return (
    <span
      {...rest}
      data-slot="avatar"
      data-identity={id}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : (name ?? 'Unknown user')}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold leading-none',
        FILL[id],
        SIZE[size],
        className,
      )}
    >
      {initials}
    </span>
  );
}

// AV11 — a 12px dot in the person's colour, always beside their visible name.
// `testId` is the caller's: one page can show the same person's dot twice
// (the kid's trigger and their open menu), so the dot sets none itself.
export function IdentityDot({ color, className, testId }: { color?: string; className?: string; testId?: string }) {
  const id = avatarColorId(color);
  return (
    <span
      data-slot="identity-dot"
      data-identity={id}
      data-testid={testId}
      data-color={id}
      aria-hidden="true"
      className={cn('inline-block size-3 shrink-0 rounded-full', IDENTITY_DOT[id], className)}
    />
  );
}
