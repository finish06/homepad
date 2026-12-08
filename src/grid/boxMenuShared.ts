// SPEC-edit-mode-controls — what the box menu's lazy chunk (BoxMenu.tsx) and
// the grid (AppGrid.tsx, in the entry) both need: the width words and the
// `⋯` button's look, so the placeholder drawn while the chunk loads is the
// same box as the button that replaces it (AC-040: nothing moves).

import type { Span } from './appGridLayout';

// SPEC-app-grid §10.4 — the four legal spans, as the menu and the live region
// say them (AC-003, AC-005). Keyed by Span, so a span added to or dropped from
// SPANS fails the type check here until it has its word.
export const SPAN_WORD: Record<Span, string> = { 3: 'Quarter', 4: 'Third', 6: 'Half', 12: 'Full' };

// A 44×44 ghost icon button (AC-006), recoloured as a whole while its menu is
// open (AC-039), with no press nudge (AC-040). .app-grid-box-menu (index.css)
// sizes it and pulls it into the header's line height.
export const BOX_MENU_BUTTON =
  'app-grid-box-menu text-muted-foreground hover:text-foreground data-popup-open:bg-accent data-popup-open:text-accent-foreground active:translate-y-0';
