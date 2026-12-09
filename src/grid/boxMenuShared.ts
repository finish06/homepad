// SPEC-edit-mode-controls — what the box menu's lazy chunk (BoxMenu.tsx) and
// the grid (AppGrid.tsx, in the entry) both need: the width words and the
// `⋯` button's look, so the placeholder drawn while the chunk loads is the
// same box as the button that replaces it (AC-040: nothing moves).

// SPEC-box-layout-fill §6.1, §6.2 — a Tiles across value as the menu and the
// live region say it: "Auto", "1 tile", "2 tiles" … "6 tiles".
export function acrossPhrase(n: number): string {
  return n === 0 ? 'Auto' : n === 1 ? '1 tile' : `${n} tiles`;
}

// A 44×44 ghost icon button (AC-006), recoloured as a whole while its menu is
// open (AC-039), with no press nudge (AC-040). .app-grid-box-menu (index.css)
// sizes it and pulls it into the header's line height.
export const BOX_MENU_BUTTON =
  'app-grid-box-menu text-muted-foreground hover:text-foreground data-popup-open:bg-accent data-popup-open:text-accent-foreground active:translate-y-0';
