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

// The eight ids in their spec order, with the swatch an avatar paints.
export const ACCENTS: { id: AccentId; label: string; swatch: string }[] = [
  { id: 'blue', label: 'Blue', swatch: '#4a90ff' },
  { id: 'teal', label: 'Teal', swatch: '#22c4bc' },
  { id: 'green', label: 'Green', swatch: '#22c67d' },
  { id: 'yellow', label: 'Yellow', swatch: '#ffc72e' },
  { id: 'orange', label: 'Orange', swatch: '#ff8a3d' },
  { id: 'red', label: 'Red', swatch: '#ff5a5c' },
  { id: 'pink', label: 'Pink', swatch: '#ff5ca0' },
  { id: 'purple', label: 'Purple', swatch: '#9b7cff' },
];

