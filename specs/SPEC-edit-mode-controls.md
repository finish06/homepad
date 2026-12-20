# Spec: Edit-mode controls: a box menu, a sticky toolbar and one icon set

**Spec ID:** SPEC-edit-mode-controls
**Version:** 0.4.0
**Created:** 2026-12-07
**Author:** Claude (spec agent for M12).
**Status:** SHIPPED 18.17.0 (PR #915). Plan: [`docs/plans/SPEC-edit-mode-controls-plan.md`](../docs/plans/SPEC-edit-mode-controls-plan.md). Approved 2026-12-07: Caleb answered §12 (Q1 A, Q2 A, Q3 A) and approved the UI design ([`ux/edit-mode-controls-ux.md`](./ux/edit-mode-controls-ux.md)). Notes from the build are in §13.
**PRD reference:** `docs/prd.md`
**Issue:** #723 (closed when it moved to the roadmap; the text is still readable). Related: #149 (quick exit, shipped), #393 (tile drag), #718 (group header, shipped).
**Milestone:** M12, target 18.17.0
**Repo:** `Code/homepad`, web app only. **No API change.**

---

## 1. Overview

Arrange mode works, but its controls are crowded and uneven.

- A box header in arrange mode holds a grip, the title, the count, the status, **Rename**, **Delete** and a five-part width selector. On a narrow box the edit controls drop to a second line.
- The only way out is **Done** in the banner above the grid. Scroll down and it's gone. A member has no Done at all; their only way out is the Gear menu.
- The grips, the pencil and the favourite star are text characters (`⠿`, `✎`, `☆`/`★`). Each platform draws them in its own font, at its own size and weight.

This spec does three things:

1. **A box menu.** Rename, width and Delete move into one `⋯` button on each box header. The header fits on one line at every width.
2. **A sticky toolbar.** While arranging, a solid bar under the top bar says you're editing and holds **Done**, plus **Add apps** and **Add box** for admins. It stays in view as you scroll.
3. **One icon set.** Every text glyph on the grid's controls becomes an SVG icon from one local module, built on `lucide-react`, which homepad already ships.

### User stories

- As **Caleb on a phone**, I want to rename a box without the header wrapping into a second row of buttons.
- As **an admin deep in a long dashboard**, I want Done in view, so I don't scroll back to the top to leave arrange mode.
- As **a member picking favourites**, I want an obvious way out of arrange mode that isn't hidden in the Gear menu.
- As **a kid on the iPad**, I want the star to look the same as it does on every other device.
- As **a keyboard user**, I want the box menu to work like the Gear menu: arrows, Escape, and focus back where it was.

## 2. Checked against the code

Checked at `744008d` (gitea/main, 18.16.0 plus one CI change) on 2026-12-07.

| Claim | What the code says |
|---|---|
| Arrange mode state | One `editMode` boolean in `src/app/App.tsx:247`, not saved (a reload leaves the mode). `AppGrid` splits it (`src/grid/AppGrid.tsx:511-512`): `arranging = editMode` for anyone, `editing = isAdmin && editMode` for shared-catalog controls. |
| Who can enter it | Adults, from the Gear's "Arrange apps" (`src/app/GearMenu.tsx`, a `menuitemcheckbox`; the gear button is recoloured while on) and from Ctrl-K ("Arrange apps" / "Done arranging", `src/launcher/actions.ts:108-109`). Kids have no Gear; their header has a star toggle, "Pick favorites" (`KidFavoritesToggle`, `src/app/AppHeader.tsx:219-245`), which sets the same mode. |
| What each role gets | Admin: box grip, Rename, Delete, width selector, tile pencil, tile grip, the ★ toggle, "+ Add box". Member and kid: the ★ toggle only (v29 AC-006). Members can't add apps (DECISIONS 2026-11-25), so the Gear has no "Add apps" for them. |
| The box header today | `BoxCard` (`src/grid/AppGrid.tsx:1423-1515`). The metadata group (grip, title, count, status) never wraps (#718). Rename and Delete are two outline buttons (`box-rename`, `box-delete`), and `WidthSelector` (`:2575-2608`) is a "width" label plus four 44px buttons (`¼ ⅓ ½ 1`). The header is `flex-wrap: wrap` (`src/index.css:1411`), so the edit controls drop to their own line on a narrow box. The Favorites box and Uncategorized get none of these controls. |
| Rename | An inline row under the header (`:1521-1566`): input with `autoFocus`, Enter saves, Escape cancels, Save and Cancel buttons, an error line. Focus is not put anywhere after it closes. |
| Delete | An in-place `role="alertdialog"` under the header (`:1567-1603`): "Delete **Media**? Its apps move to Uncategorized.", "Delete box" (destructive) and Cancel. Optimistic removal with rollback on failure (`onDeleteBox`, `:988`). No Escape handling and no focus move. |
| The exit | Admins only: the info `Alert` above the grid, "Editing the shared catalog — changes affect all users", with **Done** (`exit-edit-mode`, `App.tsx:645-666`). It is in the page flow, not sticky. Members get no banner and no Done. After Done, nothing is focused. |
| "+ Add box" | A dashed row at the end of the grid (`AppGrid.tsx:1045-1053`). It shows to admins **in and out of** arrange mode (`isAdmin && !attentionOnly`; `AppGrid.test.tsx:450`). |
| Text glyphs on controls | Box grip `⠿` (`:1444`), tile grip `⠿` (`:2557`), tile pencil `✎` (`:2533`), tile ★ toggle `☆`/`★` (`:2497`), favourite indicator `★` (`:2510`), the tile dialog's empty icon `▢` (`src/grid/TileEditModal.tsx:602`), and three text `✕` close buttons (`src/library/LibraryBrowse.tsx:271`, `src/library/backup/HomepageImportModal.tsx:238`, `src/library/backup/RestoreModal.tsx:209`). The width buttons draw `¼ ⅓ ½ 1` as text. |
| SVG already in place | The box chevron (inline SVG, `:1459`), the Favorites box title star (`:1469`), the kid star toggle (`AppHeader.tsx:240`), the menu icons (`src/app/menuIcons.tsx`, hand-drawn, 24px grid, stroke 1.8), and `lucide-react` icons in 20 files (every dialog close, toasts, alerts, Ctrl-K rows). The two star SVGs use different paths. |
| Icon library | `components.json` sets `"iconLibrary": "lucide"`. `lucide-react` is a dependency already. The registry components (`dropdown-menu`, `dialog`, `checkbox`, `sheet`) import from it. There is no icon component in the `@homelab` registry at v2.1.0. |
| Status symbols | `✓︎ ▲︎ ✕︎ ?︎` are text with U+FE0E, drawn by the registry `badge` (`src/components/ui/badge.tsx`, hash-locked in `design-system.lock.json`) and by `tileStatus.ts`, `status-meter.tsx` and the Ctrl-K rows. |
| Menus | The registry `dropdown-menu` (Base UI Menu) with `useMenuCloseFocus` (`src/components/local/menu-focus.ts`) is the pattern: Gear, account menu, Accounts' "Manage" row menu (`src/accounts/AdultRowMenu.tsx`). The Gear menu is a lazy chunk the header prefetches for adults. |
| CSP and bundle | `style-src 'self'`, no external hosts (`nginx-security-headers.conf`). `lucide-react` renders plain `<svg>` elements, so it fits. Entry JS budget is 152,000 B gzip with about 3,000 B of headroom (`tests/infra/bundle-budget.test.ts`). `AppGrid` is in the entry chunk. |
| Width selector and the control rule | The selected width lights a 28px box inside the 44px button (`.app-grid-width-btn::before`). That is a smaller shape lit up inside the control, which AC-D02 of SPEC-design-system-v2-migration forbids. |
| Sticky top bar | `<header class="sticky top-0 z-20">` (`AppHeader.tsx:302`), the one glass surface. The page sets no `scroll-padding-top`. |
| Tests that find controls by glyph | Few. Browser gate and e2e find them by `data-testid`. Two unit assertions read the star's text (`src/grid/app-grid-fav-arrange-gate.test.tsx:111,124`). Tests that click `box-rename`, `box-delete` or `width-btn-*` directly (unit tests and `tests/browser-gate/app-grid-box-manage.spec.ts`) must open the menu first. |

### 2.1 What in #723 is already done or out of date

- **#149's quick exit shipped** in v12.0.2: Done in the banner. What's still missing is that it scrolls away, and that members have none.
- **The metadata half of the header no longer wraps** (#718, 18.7.0). Only the edit controls still wrap.
- **#723's line numbers are stale.** The header is at `AppGrid.tsx:1423-1515` now, not `600-650`.
- **#723's "status glyphs" in the icon set** conflicts with the design system. The status symbols are drawn by the registry `badge`, which homepad may not edit. This spec leaves them as text (D-7).
- **The `✕` in #723's list** is, on the grid, the Down status symbol. The only `✕` controls left are three close buttons in the Library and backup dialogs; every other close button already uses the lucide `X`.
- **The review comment's test worry is smaller than it looked.** Almost every test finds these controls by `data-testid`, not by glyph.
- **"Add apps" in the toolbar** is admin-only now (DECISIONS 2026-11-25).

## 3. Decisions made in this spec

| ID | Decision | Why |
|---|---|---|
| D-1 | **One `⋯` button per box header** opens the box menu: **Rename…**, a **Width** group, a separator, **Delete box…**. It replaces the Rename and Delete buttons and the width selector. Only admins in arrange mode see it, and only on real category boxes, as today. | One control fits one line. It matches Accounts' row menu. |
| D-2 | **The menu is the registry `dropdown-menu`** with `useMenuCloseFocus`, like the Gear. Width is a `DropdownMenuRadioGroup`. | One menu model in the app. Radio items give the selected width a check in a reserved slot, so nothing moves. |
| D-3 | **Rename and Delete keep today's flows.** Rename opens the inline row under the header. Delete opens the in-place confirm with the same words. Both gain focus handling and Escape (§4.2). | The flows work and have tests. This spec moves where they start. |
| D-4 | **The toolbar replaces the arrange banner.** It sits where the banner is, sticks under the top bar while you scroll, and is a solid `--card` surface with a `--border` rim. It is never glass. | Only the top bar is glass (Caleb, design-system #22). One bar, not two. |
| D-5 | **Done keeps `data-testid="exit-edit-mode"`.** After Done, focus goes to the Gear button (adults). | Tests and `arrangeFocusTarget` rely on the id. The Gear is where the mode came from and where it comes back. |
| D-6 | **The icons come from one local module**, `src/components/local/icons.tsx`. It re-exports the lucide icons the app uses, with one size scale and one stroke width, `aria-hidden` and `focusable="false"` by default. Grid code imports from it, not from `lucide-react`. The two hand-drawn stars are replaced by it. | One set, one look. No new dependency, no CDN, nothing the CSP blocks. |
| D-7 | **Status symbols stay text.** `✓︎ ▲︎ ✕︎ ?︎` belong to the registry `badge` and the status words. | Changing them is a design-system change. Status is symbol plus word; that rule holds either way. |
| D-8 | **The box menu's code loads on demand.** The `⋯` button is in the grid; the menu content is lazy, and reuses the module the Gear menu already loads. | `AppGrid` is in the entry chunk and the budget has about 3 kB left. |
| D-9 | **Escape does not leave arrange mode.** | Escape already cancels a keyboard drag, closes menus and closes the rename row. A page-level Escape would fire by accident. |
| D-10 | **Kids get no toolbar.** Their header's "Pick favorites" toggle is already a sticky, visible way in and out. | The kid board stays as plain as it is. |
| D-11 | **Hover hints stay native `title`.** No registry tooltip is added. | The tooltip adds code to the entry chunk for something the accessible name already says. |

## 4. Acceptance criteria

### 4.1 The box menu

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | In arrange mode, an admin sees one `⋯` button on each category box's header. Its name is "Manage {box}" (for example "Manage Media"). Rename, Delete and the width buttons are no longer in the header. | Must |
| AC-002 | The Favorites box and Uncategorized have no `⋯`, as they have no edit controls today. Members, kids and admins outside arrange mode see no `⋯`. | Must |
| AC-003 | The menu holds, in order: **Rename…**, a **Width** label with four radio items (**Quarter**, **Third**, **Half**, **Full**), a separator, **Delete box…** in the destructive style. The current width is checked. | Must |
| AC-004 | Keyboard: Enter, Space or ↓ on `⋯` opens the menu on its first item. ↑ and ↓ wrap. Home and End jump. Escape closes it and returns focus to `⋯`. Tab closes it. A click outside closes it and does not move focus. | Must |
| AC-005 | Picking a width closes the menu, saves it as today (optimistic, rollback on failure) and returns focus to `⋯`. The grid's live region says "{box} is now {half} width." | Must |
| AC-006 | Touch: `⋯` has a 44×44 hit area. Menu items are at least 44px tall on a coarse pointer. A tap outside closes the menu. On a phone the menu is a popover under `⋯`, flipping above when there is no room, as the Gear menu does. | Must |
| AC-007 | The header is one line in arrange mode at 360, 390, 820 and 1440 wide, for any box width and any title length. The title truncates with an ellipsis; the grip, count, status and `⋯` never wrap. | Must |
| AC-008 | `⋯` never starts a drag. The grip stays the only drag origin. | Must |
| AC-009 | The menu's code is not in the entry chunk (D-8). | Must |

### 4.2 Rename and Delete (flows kept)

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-010 | **Rename…** opens today's rename row under the header, with the input focused. Enter or Save saves; Escape or Cancel closes. The error line works as today. | Must |
| AC-011 | After the rename row closes (saved, cancelled or Escape), focus goes back to that box's `⋯`. | Must |
| AC-012 | **Delete box…** opens today's in-place confirm with the same words: "Delete **{box}**? Its apps move to Uncategorized." and the buttons **Delete box** and **Cancel**. No app is deleted. Optimistic removal and rollback stay as today. | Must |
| AC-013 | When the confirm opens, focus goes to **Cancel**. Escape cancels. Cancel or Escape returns focus to `⋯`. | Must |
| AC-014 | After a box is deleted, focus goes to the next box's `⋯`, else the previous box's, else the toolbar's Done. Never `<body>`. After a rollback, focus goes to the restored box's `⋯` if focus has not moved on. | Must |
| AC-015 | Only one of the rename row and the confirm is open on a box at a time. Opening one closes the other. | Should |
| AC-016 | Removing an app is unchanged: it stays in the tile edit dialog (SPEC-remove-tile). | Must |

### 4.3 The sticky toolbar

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-017 | While an admin is arranging, the toolbar shows: a label that says the changes are for everyone (UX artifact sets the words; today's banner says "Editing the shared catalog — changes affect all users"), **Add apps**, **Add box** and **Done**. The arrange banner is removed. | Must |
| AC-018 | The toolbar is `role="toolbar"` (or a labelled `region`, as the UX artifact decides) named "Arrange mode". Its label is plain text, not a live region; entering the mode is announced once by the existing focus move to Done. | Must |
| AC-019 | The toolbar sticks directly under the top bar while the page scrolls, at every width. It is solid (`--card`, `--border` rim), never glass, and sits below the top bar's menus and above the grid. | Must |
| AC-020 | **Done** leaves arrange mode and puts focus on the Gear button. It keeps `data-testid="exit-edit-mode"`. | Must |
| AC-021 | **Add apps** opens the App Library as the Gear's "Add apps" does. **Add box** opens today's Add box dialog. When a dialog closes, focus returns to the toolbar button that opened it. | Must |
| AC-022 | The toolbar is one line at 360, 390, 820 and 1440, light and dark, with every control reachable and no horizontal scroll. Buttons are at least 44px tall on a coarse pointer. Below 640px the label may shorten (UX decides the words); the controls keep their names. | Must |
| AC-023 | The toolbar never hides what has focus. The page's `scroll-padding-top` covers the top bar plus the toolbar, so a tile or header reached with Tab, a Ctrl-K group jump or a Health chip "locate" lands below the toolbar (WCAG 2.4.11). | Must |
| AC-024 | Entering arrange mode moves the content below by exactly the toolbar's height, once, as the banner does today. While arranging, the toolbar's box never changes: not on scroll, not when a menu opens, not when a dialog opens or closes. | Must |
| AC-025 | When arranging starts from the Gear or Ctrl-K, focus goes to Done (as `arrangeFocusTarget` does today with the banner's Done). | Must |
| AC-026 | "Show only these" (health triage) and the toolbar never show together, as today with the banner. | Must |

### 4.4 One icon set

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-027 | Every glyph below is drawn by an icon from `src/components/local/icons.tsx`. No control on a tile, a box header, the toolbar or the tile edit dialog has one of `⠿ ✎ ☆ ★ ▢ ✕` as its text. | Must |
| AC-028 | The icons are inline SVG from `lucide-react` (already a dependency). No icon font, no sprite file from another host, no `<style>` injected, nothing the CSP blocks. | Must |
| AC-029 | Each icon-only control keeps its accessible name, unchanged (table below). Icons are `aria-hidden`. The favourite indicator keeps `role="img"` and its name. | Must |
| AC-030 | The star toggle draws an outline star when off and a filled star when on, in the same box, recoloured in place (`--warning-text` when on, as today). Its size never changes. | Must |
| AC-031 | Icons use `currentColor`, so they follow the control's colour in light and dark, at rest, hover, pressed and focus. Each icon meets 3:1 against what it sits on, light and dark (WCAG 1.4.11). | Must |
| AC-032 | Icon sizes: 16px in the toolbar, menus and box header; 18px for the tile grip, pencil and star (today's glyph size). Each sits centred in today's painted box (34px on tiles, 44px box grip) with today's 44px hit areas. No tile, header or density changes size (the density specs' measured boxes still pass). | Must |
| AC-033 | The Favorites box title star and the kid star toggle use the same star icon as the tiles. | Should |
| AC-034 | A source test fails if any `.tsx` under `src/grid/`, `src/app/` or `src/library/` puts one of `⠿ ✎ ☆ ★ ▢` in JSX text, or `✕` in a button's text. Status maps (`tileStatus.ts`, `badge.tsx`, `status-meter.tsx`, palette rows) are allowed by name. A browser check proves the same on the built page (§4.7). | Must |

| Today | Where | Icon | Accessible name |
|---|---|---|---|
| `⠿` box grip | `BoxCard`, `box-drag-handle` | `GripVertical` | "Reorder {box}" (unchanged) |
| `⠿` tile grip | `ToolLink`, `tile-drag-handle` | `GripVertical` | "Reorder {app}" (unchanged) |
| `✎` tile pencil | `ToolLink`, `tile-edit` | `Pencil` | "Edit tile: {app}" (was "Edit {app}"; SPEC-header-menus-clarity D-9, #955) |
| `☆` / `★` star toggle | `ToolLink`, `tile-favorite` | `Star`, outline / filled | "Pin {app} to favorites" / "Unpin {app} from favorites", `aria-pressed` (unchanged) |
| `★` favourite indicator | `ToolLink`, `tile-favorite-indicator` | `Star`, filled | `role="img"`, "{app} is a favorite" (unchanged) |
| SVG star, Favorites title | `BoxCard`, `favorites-box-star` | `Star`, filled | hidden (unchanged) |
| SVG star, kid toggle | `AppHeader`, `kid-favorites-toggle` | `Star`, outline / filled | "Pick favorites" (unchanged) |
| SVG chevron | `BoxCard`, `box-chevron` | `ChevronDown` | "{box} apps" (unchanged) |
| new | box menu button | `Ellipsis` | "Manage {box}" |
| `▢` no icon set | `TileEditModal`, `tile-icon-empty` | `ImageOff` | hidden; the words "No icon set" stay |
| `✕` close | `library-close`, import and restore dialogs | `X` | unchanged |
| `¼ ⅓ ½ 1` | width selector | none: they become the words Quarter, Third, Half, Full in the menu | as listed |

### 4.5 Roles

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-035 | Admin: everything in §4.1 to §4.4. | Must |
| AC-036 | Member arranging: the ★ toggle as today; no `⋯`, grip, pencil, Add apps or Add box, in the DOM or the accessibility tree (v29 AC-006). A member gets the toolbar with a short label and Done (Q2 = A). | Must |
| AC-037 | Kid: no toolbar (D-10) and no `⋯`. The tile star and the header toggle use the new star icon. "Pick favorites" works as today. | Must |
| AC-038 | Ctrl-K's "Arrange apps" / "Done arranging" still works for every role that has it, and its focus rule points at the toolbar's Done. | Must |

### 4.6 Control rule and motion

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-039 | One shape per control: no badge or pill inside `⋯`, the toolbar buttons or the menu items. A pressed or open `⋯` recolours the whole button. The checked width is a check in a slot every radio item reserves. | Must |
| AC-040 | Nothing moves: `⋯`, the toolbar and each toolbar button keep their boxes through hover, focus, open, pressed and busy. Opening or closing the menu never moves the header. A browser test checks each. | Must |
| AC-041 | No new animation. Under `prefers-reduced-motion: reduce`, the menu opens without motion, as the Gear's does. | Must |

### 4.7 Gates and budgets

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-042 | **Real-browser gate.** A Playwright spec in `tests/browser-gate/` runs against the built app with the mocked API and covers: the box menu by mouse, keyboard and touch (a `hasTouch` phone context at 390 and an iPad context); Escape and focus return; rename, width and delete through the menu; the toolbar sticking after a long scroll; Done; Add box and Add apps; a Tab-focused tile not hidden under the toolbar; the member and kid views. | Must |
| AC-043 | The browser gate checks on the rendered page, not the source: no button or `role="img"` inside `[data-testid="app-grid"]`, the toolbar or the tile edit dialog has text from the glyph set; every icon-only control has a non-empty accessible name. | Must |
| AC-044 | One-line and no-overflow checks run at 360, 390, 820 and 1440 with classic scrollbars on (no `--hide-scrollbars`; see #518), in light and dark. | Must |
| AC-045 | Visual checks: the screenshot checkpoints in §6.3, light and dark, at 390 and 1440. axe finds no serious or critical issues, and `color-contrast` is 0, in each. | Must |
| AC-046 | Entry JS and CSS stay inside `tests/infra/bundle-budget.test.ts`. If the icons push it over, the PR raises the budget with the measurement and the reason, as earlier releases did. | Must |
| AC-047 | Existing drag tests (mouse, touch and keyboard drag of tiles and boxes) and the density size tests stay green unchanged, apart from selectors that now open the menu first. | Must |
| AC-048 | (#943, 18.18.3) The tile grip never covers the app icon. In List, and in Compact above 640, it sits in the tile's left padding: a 10px wide, 34px tall control, vertically centred, its 18px icon clipped to that width so neither its box nor its dots reach the icon plate. Its 44×44 hit area stays, centred on the row and reaching into the gap to the tile's left, and it takes no press meant for the pencil or the star. Large, and the stacked phone Compact tile (icon on top, a bottom corner kept clear in arrange mode), keep the bottom-left corner. Nothing in the tile moves between view and arrange mode. | Must |

## 5. Data model and API

None. Rename, width, delete, Add box and Add apps call the same endpoints as today. No migration.

## 6. UI behaviour

### 6.1 States

- **Menu closed:** `⋯` at rest.
- **Menu open:** `⋯` recoloured as a whole (open state); the menu under it.
- **Width saving:** the box takes the new width at once; on failure it goes back and the existing failure path runs.
- **Rename open / Delete confirm open:** under the header, as today.
- **Deleting:** the box leaves at once; on failure it comes back (today's rollback).
- **Toolbar:** shown only while arranging (admins; members get a label and Done, Q2 = A).

### 6.2 Copy

| Place | Words |
|---|---|
| Box menu button name | Manage {box} |
| Menu items | Rename… · Width: Quarter, Third, Half, Full · Delete box… |
| Width announcement | {box} is now {quarter / third / half / full} width. |
| Delete confirm | Delete **{box}**? Its apps move to Uncategorized. · Delete box · Cancel (unchanged) |
| Toolbar, admin | Editing for everyone · Add apps · Add box · Done. Below 640px: For everyone · + Apps · + Box · Done (accessible names unchanged) |
| Toolbar, member | Picking favorites · Done |

Copy follows the house style: plain words, short sentences.

### 6.3 Screenshot checkpoints

| Step | Description | Path |
|------|-------------|------|
| 1 | Admin arranging, toolbar and headers, 1440 light | `tests/screenshots/edit-mode-controls/step-01-arrange-1440-light.png` |
| 2 | Box menu open, Half checked, 1440 dark | `tests/screenshots/edit-mode-controls/step-02-menu-1440-dark.png` |
| 3 | Admin arranging at 390, header on one line, toolbar on one line, light | `tests/screenshots/edit-mode-controls/step-03-arrange-390-light.png` |
| 4 | Scrolled down, toolbar stuck under the top bar, 390 dark | `tests/screenshots/edit-mode-controls/step-04-sticky-390-dark.png` |
| 5 | Delete confirm open from the menu, 390 dark | `tests/screenshots/edit-mode-controls/step-05-delete-390-dark.png` |
| 6 | Tiles with grip, pencil and star icons, each density, 1440 light and dark | `tests/screenshots/edit-mode-controls/step-06-icons-{density}-{theme}.png` |
| 7 | Member arranging, 390 light | `tests/screenshots/edit-mode-controls/step-07-member-390-light.png` |
| 8 | Kid board on an iPad size, picking favourites, light | `tests/screenshots/edit-mode-controls/step-08-kid-ipad-light.png` |

## 7. User test cases

### TC-001: Rename a box with the mouse

**Precondition:** Admin, arranging, 1440, a box "Media".
**Steps:**
1. Click `⋯` on Media.
2. Click Rename….
3. Type "Movies", press Enter.
**Expected Result:** Step 1 opens the menu with Rename…, Width (current one checked) and Delete box…. Step 2 closes the menu and opens the rename row with the input focused. Step 3 saves; the header reads "Movies"; focus is on Movies' `⋯`.
**Screenshot Checkpoint:** step 2 of §6.3
**Maps to:** `tests/browser-gate/edit-mode-controls.spec.ts` › "box menu › by mouse: open, Rename…, save; focus back on Manage"; `src/grid/box-menu.test.tsx` › "AC-003 — Rename…, a Width group with four radios (current checked), a separator, Delete box…", "AC-010, AC-011 — Rename… opens the row with the input focused; saving returns focus to Manage"

### TC-002: Keyboard only

**Precondition:** Admin, arranging, 1440.
**Steps:**
1. Tab to a box's `⋯`. Press Enter.
2. Press ↑ once, then Home, then End.
3. Press Escape.
4. Press Space, Tab.
**Expected Result:** Step 1 opens the menu on Rename…. Step 2: ↑ wraps to Delete box…; Home goes to Rename…; End to Delete box…. Step 3 closes the menu; focus is on `⋯`. Step 4 opens it, then Tab closes it.
**Screenshot Checkpoint:** none
**Maps to:** `edit-mode-controls.spec.ts` › "box menu › by keyboard: Enter, arrows wrap, Home, End, Escape, Space, Tab, ↓"; `box-menu.test.tsx` › "AC-004 — Enter opens on the first item; Escape closes and returns focus to Manage"

### TC-003: Delete a box, cancel first

**Precondition:** Admin, arranging, box "Media" with 3 apps, a box after it.
**Steps:**
1. Open Media's menu, choose Delete box….
2. Press Escape.
3. Open the menu again, choose Delete box…, press Tab to Delete box, press Enter.
**Expected Result:** Step 1 shows "Delete **Media**? Its apps move to Uncategorized." with focus on Cancel. Step 2 closes it; focus is on Media's `⋯`. Step 3 removes Media; its 3 apps are in Uncategorized; focus is on the next box's `⋯`. With the DELETE mocked to fail, Media comes back and focus goes to its `⋯`.
**Screenshot Checkpoint:** step 5 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "flows through the menu › delete: confirm on Cancel, Escape back to Manage, then delete; focus on the next box", "… › delete: a failed DELETE brings the box back with focus on its Manage", "… › deleting the only box sends focus to Done"; `box-menu.test.tsx` › the AC-012 – AC-014 cases

### TC-004: Change a box's width

**Precondition:** Admin, arranging, Media at Third.
**Steps:**
1. Open Media's menu, choose Half.
**Expected Result:** The menu closes, focus is on `⋯`, Media is half width, and the live region says "Media is now half width." Reopening the menu shows Half checked. With the save mocked to fail, Media goes back to Third.
**Screenshot Checkpoint:** none
**Maps to:** `edit-mode-controls.spec.ts` › "flows through the menu › width: Half applies, is announced, keeps focus; a failed save goes back"; `box-menu.test.tsx` › "AC-005 — picking a width closes the menu, saves it, announces it and returns focus to Manage", "AC-005 — a failed width save puts the old width back"

### TC-005: Phone and touch

**Precondition:** Admin, arranging, phone context with touch, 390 and 360 wide, a box with a 40-character title.
**Steps:**
1. Look at the box header and the toolbar.
2. Tap `⋯`, then tap outside the menu.
3. Tap `⋯`, tap Rename….
**Expected Result:** Step 1: the header is one line (title cut with an ellipsis) and the toolbar is one line; no horizontal scroll. Step 2 opens then closes the menu; focus is not pulled. Step 3 opens the rename row. Every tap target is at least 44px.
**Screenshot Checkpoint:** step 3 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "box menu › by touch, phone 390 / phone 360 / iPad 820: 44px targets, tap outside closes, Rename… opens the row", "one line at every width › 360 and 390, light and dark"

### TC-006: The toolbar sticks, and Done leaves

**Precondition:** Admin, arranging, a dashboard taller than three screens, 390 and 1440.
**Steps:**
1. Scroll to the bottom.
2. Press Done.
**Expected Result:** Step 1: the toolbar's top edge stays at the top bar's bottom edge; its box does not change size. Step 2: arrange mode ends, the toolbar goes, focus is on the Gear button.
**Screenshot Checkpoint:** step 4 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "toolbar › sticks under the top bar to the bottom of a long page, 390 / 1440; Done leaves and focuses the Gear"; `src/app/arrange-toolbar.test.tsx` › "AC-020 — Done leaves arranging and puts focus on the Gear"

### TC-007: Focus is never hidden under the toolbar

**Precondition:** Admin, arranging, 1440, scrolled so a row of tiles is just under the toolbar.
**Steps:**
1. Shift-Tab backwards through the tiles until focus reaches a tile above the fold.
2. Use Ctrl-K to jump to a group lower down.
**Expected Result:** In each step the focused element's top edge is below the toolbar's bottom edge.
**Screenshot Checkpoint:** none
**Maps to:** `edit-mode-controls.spec.ts` › "toolbar › a Tab-focused tile and a Ctrl-K group jump are never under the toolbar"

### TC-008: Add box and Add apps from the toolbar

**Precondition:** Admin, arranging.
**Steps:**
1. Press Add box, type "Games", press Create.
2. Press Add apps, then close the Library.
**Expected Result:** Step 1 adds a "Games" box. Step 2 opens the App Library; closing it puts focus back on Add apps.
**Screenshot Checkpoint:** none
**Maps to:** `edit-mode-controls.spec.ts` › "toolbar › Add box and Add apps open their dialogs; focus comes back to the button"; `arrange-toolbar.test.tsx` › the two AC-021 cases

### TC-009: The icons, every density and theme

**Precondition:** Admin, arranging, one favourite and one non-favourite tile.
**Steps:**
1. View the grid at Large, Compact and List, light and dark.
2. Press a tile's star twice.
3. Open a tile's edit dialog for an app with no icon.
**Expected Result:** Step 1: grips, pencils and stars are SVG icons; no control's text is `⠿ ✎ ☆ ★`; every icon meets 3:1. Step 2: the star goes outline → filled → outline, recoloured in place; its box doesn't change. Step 3: the empty preview shows the icon and "No icon set"; no `▢`.
**Screenshot Checkpoint:** step 6 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "the star toggles in place, recoloured, same box (AC-030, AC-032)", "no control draws a text glyph, and every icon-only control has a name"; `tests/infra/edit-mode-glyphs.test.ts`; `src/components/local/icons.test.tsx`

### TC-010: Member arranging

**Precondition:** Member, 390.
**Steps:**
1. Gear → Arrange apps.
2. Pin an app.
**Expected Result:** Step 1: tiles show the star toggle only; no `⋯`, grip, pencil, Add apps or Add box. The toolbar shows a short label and Done. Step 2 pins it; it shows in Favorites.
**Screenshot Checkpoint:** step 7 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "member at 390: stars only, a toolbar with a short label and Done"; `arrange-toolbar.test.tsx` › "the arrange toolbar — member (AC-036, Q2 = A)"

### TC-011: Kid on the iPad

**Precondition:** Kid, iPad-sized touch context.
**Steps:**
1. Tap "Pick favorites" in the header.
2. Tap a tile's star. Tap "Pick favorites" again.
**Expected Result:** No toolbar shows. The header toggle and the tile stars are the new star icon. The star fills when pinned. The second toggle tap ends the mode.
**Screenshot Checkpoint:** step 8 of §6.3
**Maps to:** `edit-mode-controls.spec.ts` › "kid on an iPad: no toolbar, the star icon, Pick favorites in and out"; `src/app/kid-shell.test.tsx` › "picking favorites shows no toolbar and no box menu; the stars are the shared star icon"

### TC-012: Nothing moves

**Precondition:** Admin, arranging, 1440 and 390.
**Steps:**
1. Record the boxes of `⋯`, the box header and each toolbar button.
2. Hover, focus and open `⋯`; open and close the rename row on another box; open and close Add box.
**Expected Result:** Each recorded box is the same after every step.
**Screenshot Checkpoint:** none
**Maps to:** `edit-mode-controls.spec.ts` › "nothing moves, 1440 / 390: `⋯`, the header and the toolbar keep their boxes"

### TC-013: Screen reader names

**Precondition:** Admin, arranging.
**Steps:**
1. Read the accessibility tree of one box and one tile.
**Expected Result:** The box header has "Reorder Media", the heading "Media", the count and status, and "Manage Media" (menu button). The tile has its link, "Pin {app} to favorites" (pressed false), "Edit tile: {app}" (#955) and "Reorder {app}". No icon has a name of its own.
**Screenshot Checkpoint:** none
**Maps to:** `box-menu.test.tsx` › "TC-013 — the names a screen reader reads in a box header and a tile; no icon has a name of its own"

## 8. Edge cases

| Case | Expected behaviour |
|---|---|
| A box title of 80 characters | Ellipsis in the header; the full name in the menu's name ("Manage …") and the title's `title` attribute, as today. |
| The menu is open and a poll changes the box's status | The menu stays open and anchored; the header doesn't move (the status badge already keeps its slot). |
| A drag starts while a menu is open | The menu closes first (Base UI closes on outside pointerdown). |
| Arrange mode ends while a menu, rename row or confirm is open (Ctrl-K "Done arranging") | They close with no save. Focus follows Done's rule. |
| The rename row is open and the user picks Delete box… from the menu | The rename row closes without saving; the confirm opens (AC-015). |
| Only one category box | `⋯` and its menu work as usual; after a delete, focus goes to Done. |
| The menu chunk fails to load | The chunk-error card shows, as for the Gear menu; `⋯` keeps focus. |
| A role change while arranging (admin made member) | On the next load the person gets the member view. No extra handling. |
| Demo mode | Same as an admin in the demo; writes go where they go today. |
| Ultrawide (2560+) | The toolbar spans the content width, like the banner today. |

## 9. Dependencies and infrastructure

- **UX artifact required before build:** `specs/ux/edit-mode-controls-ux.md` via `/add:ux`. It decides the toolbar's words and layout per width, the `⋯` and toolbar look in both themes, and confirms the icon sizes. Approved 2026-12-07.
- SPEC-design-system-v2-migration §3.1 (one shape, no movement), §4.6 (glass only on the top bar), §5 (registry `dropdown-menu`) and §11.1 (the tile ★, pencil and grips stay local buttons; this spec keeps them local and changes only what they draw).
- SPEC-favorites-recents (the Favorites box), SPEC-remove-tile (Remove app stays in the dialog), SPEC-group-header-collapse (the header group), SPEC-command-palette-actions D-11 (focus after "Arrange apps").
- **M5 (non-admin arrange) boundary.** M5 will let members drag their own tiles. This spec does not. The member toolbar (Q2 = A) is the place M5's controls would join, so M5 should build on it. This spec gives members no grip, no `⋯` and nothing that writes the shared catalog.

| Category | Requirement |
|----------|-------------|
| Environment variables | N/A |
| Registry images | N/A |
| Cloud quotas | N/A |
| Network reachability | N/A |
| CI status | Browser gate and e2e green; `Design system` workflow green |
| External secrets | N/A |
| Database migrations | None |

**Verification before implementation:** done 2026-12-07 at `73cbdfd`: §12 answered, UX approved, the §2 claims re-read against the code before the plan.

## 10. Superseded and changed specs

| Spec | What changes |
|---|---|
| `SPEC-149-quick-exit-edit-mode.md` | Done moves from the banner to the sticky toolbar. The banner goes. |
| `SPEC-app-grid.md` AC-014 and the #241 box controls | The width selector, Rename and Delete move into the box menu. Same gate (admin, arrange mode, real category box). The "+ Add box" grid row is removed; Add box lives in the toolbar only (Q3 = A). |
| `v19-a11y-touch-pass.md` §4.5 | The shared-catalog warning moves from the banner into the toolbar's label. |
| `v28-tile-drag-reorder.md` §8.1, §8.2 | The tile grip draws an SVG icon instead of `⠿`. Size, place and hit area unchanged. |
| `v21-tile-edit-modal.md` §8.1 | The pencil draws an SVG icon instead of `✎`. |
| `v22-icon-light-dark-tabs.md` §8.3 | The empty icon state draws an SVG icon instead of `▢`. |
| `v20-fav-star-a11y.md`, `v29-favorite-star-arrange-only.md` | The star draws an SVG icon instead of `☆`/`★`. Names, `aria-pressed` and the arrange-only rule unchanged. |
| `SPEC-kid-accounts.md` | The kid star toggle uses the shared star icon. No toolbar for kids. |
| `SPEC-design-system-v2-migration.md` §11.1 | The tile ★, pencil and grips stay local buttons, now drawing icons from `icons.tsx`. The width selector's inner-box selected state goes away with it. |

## 11. Non-goals

- Multi-select of tiles, bulk favourite or bulk move (#723's optional phase 2).
- Member tile drag, and anything else in M5.
- A menu on tiles. The pencil and the tile edit dialog stay as they are, with Remove app inside.
- Changing the status symbols `✓︎ ▲︎ ✕︎ ?︎` (D-7). If they should be SVG, that is a design-system issue.
- Redrawing `src/app/menuIcons.tsx`. Those are already SVG; moving them to the module is a later tidy-up.
- A page-level Escape to leave arrange mode (D-9).
- Saving arrange mode across reloads.
- Any API or database change.
- A registry tooltip component (D-11).

## 12. Questions — answered by Caleb 2026-12-07

Caleb took A on all three.

| # | Question | Answer | Why |
|---|---|---|---|
| Q1 | Where does box width go? A: in the `⋯` menu, as four choices. B: its own small button beside `⋯` showing the current width ("½"), opening a picker. | **A: in the `⋯` menu** (Caleb). | One button per header always fits one line at 360, and width is set rarely once a dashboard is laid out. |
| Q2 | Do members get the sticky toolbar with Done while arranging? A: yes, a short label and Done only. B: no, members keep leaving through the Gear. | **A: yes, label and Done** (Caleb). | Today a member has no visible way out of the mode at all, and M5 will add member controls that need the same bar. |
| Q3 | "+ Add box" at the end of the grid shows to admins even outside arrange mode. A: move it into the toolbar and remove the grid row. B: keep the grid row as well. | **A: toolbar only** (Caleb). | Every shared-catalog box change then happens in one mode, under the "for everyone" label, and view mode loses a control nobody else has. |

## 13. Notes from the build (2026-12-07)

- **Three more text glyphs than §2 lists.** AC-034's source test found a `✕` close button in `src/grid/IframeOverlay.tsx`, a `✕︎` close button in `src/grid/StatusPanel.tsx` (18.16.0), and a `✎` "staged" mark in `src/library/ServerSettingRow.tsx`. §2 said every other close button already used the lucide `X`. They draw icons from `icons.tsx` now, like the rest, so AC-034 holds as written.
- **The resting star is full strength.** v20 §8.3 kept the unpinned ☆ at opacity 0.5 at rest. At 0.5 the outline star is under 3:1 on a tile, which AC-031 forbids, so it rests at full strength. Its colour (`--muted-foreground`) and its hover, pressed and favourite colours are unchanged.
- **The tile grip still sits over the app icon's corner** in Compact and List (as `⠿` did; checked against `73cbdfd`). §10 keeps its place, so this spec doesn't move it. Fixed in 18.18.3 by AC-048 (#943).

## 14. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-12-07 | 0.1.0 | Claude | First draft for M12 from #723: checked against 18.16.0, 47 ACs, 13 test cases, three questions for Caleb. |
| 2026-12-07 | 0.2.0 | Caleb Dunn (via Claude) | §12 answered: Q1 A (width in the `⋯` menu), Q2 A (members get label and Done), Q3 A (Add box in the toolbar only). Next: UX artifact. |
| 2026-12-07 | 0.3.0 | Caleb Dunn (via Claude) | UX approved (`ux/edit-mode-controls-ux.md`). §6.2 toolbar copy filled in. |
| 2026-12-07 | 0.4.0 | Claude (build agent) | Implemented. Each TC's "Maps to" filled in; §13 notes from the build; the revision history moves to §14. |
| 2026-12-19 | 0.5.0 | Claude | 18.18.3: AC-048, the Compact and List grip moves into the tile's left padding, off the icon (#943). The tile pencil is named "Edit tile: {app}" (#955). 48 ACs. |
