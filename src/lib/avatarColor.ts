import { ACCENTS, type AccentId } from '../theme/accent';

// SPEC-kid-accounts — an account's avatar color is one of the accent ids
// (homepad-api validates it against the same eight). Unknown or unset ("" for
// most adults) reads as the default, blue.
export function avatarColorId(color: string | undefined): AccentId {
  return ACCENTS.find((a) => a.id === color)?.id ?? 'blue';
}

// SPEC-design-system-v2-migration R3 — the identity colour the header avatar
// and dot paint (src/styles/hp-identity.css), so a person is one colour
// everywhere: the header, Accounts and the kid editor (#869 review).
export function avatarSwatch(color: string | undefined): string {
  return `var(--identity-${avatarColorId(color)})`;
}
