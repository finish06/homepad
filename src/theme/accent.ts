// The eight colour ids a person's avatar can take (`avatarColor` on an account,
// SPEC-kid-accounts; homepad-api validates it against the same eight). They
// were also the per-device accent picker's choices until 18.15.0.
//
// SPEC-design-system-v2-migration §4.5 (Caleb's decision 3, design-system #22):
// the accent picker is gone. homepad's accent is the design system's build-time
// indigo for everyone (`--primary`, utility + accent-homepad). A stored choice
// (`homepad.accent` in localStorage, never on the server) is ignored, and
// removeLegacyKeys() deletes it on the first load. `data-theme` on <html> is
// never set any more.

export type AccentId =
  | 'blue'
  | 'teal'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple';

// The eight ids in their spec order. Since SPEC-design-system-v2-migration R3
// a person's colour is the identity hue each id maps to (src/styles/
// hp-identity.css, painted through avatarSwatch / the Avatar), so the label
// names that hue. The ids stay: they are what accounts store.
export const ACCENTS: { id: AccentId; label: string }[] = [
  { id: 'blue', label: 'Blue' },
  { id: 'teal', label: 'Cyan' },
  { id: 'green', label: 'Teal' },
  { id: 'yellow', label: 'Lime' },
  { id: 'orange', label: 'Brown' },
  { id: 'red', label: 'Plum' },
  { id: 'pink', label: 'Pink' },
  { id: 'purple', label: 'Violet' },
];

