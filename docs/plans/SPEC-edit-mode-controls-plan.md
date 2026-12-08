# Implementation Plan: Edit-mode controls (#723, M12)

**Spec:** [`specs/SPEC-edit-mode-controls.md`](../../specs/SPEC-edit-mode-controls.md) v0.3.0 (APPROVED 2026-12-07: Q1 A, Q2 A, Q3 A)
**UX:** [`specs/ux/edit-mode-controls-ux.md`](../../specs/ux/edit-mode-controls-ux.md) (APPROVED 2026-12-07)
**Created:** 2026-12-07
**Team:** one build agent, in its own worktree, branch `feat/edit-mode-controls` from `gitea/main` `73cbdfd`
**Estimated effort:** 22h of task time + 15% contingency ≈ **25h** for one agent
**Target:** 18.17.0. Web only, no API change, no migration. No version bump and no CHANGELOG section in the feature PR (the release PR cuts 18.17.0).
**Maturity:** GA. Every gate blocking, strict TDD, 90% coverage on `src`.

---

## Overview

Three changes to arrange mode:

1. **A box menu.** One `⋯` button on each category box header (admins, arranging) holds Rename…, a Width radio group (Quarter, Third, Half, Full) and Delete box…. The Rename and Delete buttons and the width selector leave the header, so the header is one line at every width.
2. **A sticky toolbar.** A solid bar under the top bar while arranging: "Editing for everyone · Add apps · Add box · Done" for admins ("For everyone · + Apps · + Box · Done" below 640px, same accessible names), "Picking favorites · Done" for members, nothing for kids. It replaces the arrange banner. The "+ Add box" grid row goes (Q3 = A).
3. **One icon set.** `src/components/local/icons.tsx` wraps the lucide icons the grid uses (one stroke, `aria-hidden`, `focusable="false"`). The grips, pencil, stars, chevron, the tile dialog's empty icon and three text `✕` close buttons draw from it. Status symbols stay text (D-7).

## Findings from reading the code (`73cbdfd`)

- **Box header** (`src/grid/AppGrid.tsx` `BoxCard`): `.app-grid-box-meta` (grip, chevron, title, count, status) never wraps (#718); `.app-grid-box-actions` (Rename, Delete) and `WidthSelector` follow it, and `.app-grid-box-header` is `flex-wrap: wrap`, which is the wrap the spec removes.
- **Rename / Delete flows** are local state in `BoxCard` (`renaming`, `confirming`). Neither moves focus when it closes; the confirm has no Escape. `onDeleteBox` (AppGrid) is optimistic with rollback, and has no focus plan.
- **Width** is `changeWidth` (optimistic, rollback), with no announcement.
- **Add box** is `addOpen` state in AppGrid plus the dashed `.app-grid-add` row, also reserved in `GridSkeleton`. The dialog is `AddBoxModal` on the shared `Modal` shell (no focus restore).
- **The banner** is in `App.tsx` (the `edit-mode-banner` Alert with Done, `exit-edit-mode`), admins only. `arrangeFocusTarget` (`src/lib/focusKeep.ts`) finds Done, else the first box title, so members today land on a box title; with the member toolbar they land on Done.
- **The Gear menu** is a lazy chunk (`GearMenu.tsx`) on the registry `dropdown-menu` with `useMenuCloseFocus`; the header prefetches it for adults. A box menu chunk that imports the same `dropdown-menu` shares Base UI's menu chunk with it, so it costs only its own few hundred bytes.
- **The top bar** is `<header class="sticky top-0 z-20 pt-2 sm:pt-4">` around a 44px-button glass bar. The page sets no `scroll-padding-top`.
- **lucide-react 1.82** is a dependency and already in the entry chunk (`toastSurface`, the alerts). It sets `aria-hidden="true"` itself when an icon has no accessible prop. Each extra icon is a small path array.
- **Budgets** (baseline build of `73cbdfd`, node zlib gzip): entry JS **148,917 B** of 152,000 (3,083 B headroom); entry CSS **21,299 B** of 21,500 (**201 B** headroom). CSS is the tight one: the toolbar's rules must be paid for by deleting the width selector's and the Add box row's rules.

## Acceptance criteria analysis

| AC group | Tasks | Complexity | Notes |
|---|---|---|---|
| AC-001–009 (box menu) | TASK-001, 006, 007 | Medium | Lazy chunk (D-8), keyboard via Base UI, focus return on width |
| AC-010–016 (rename, delete) | TASK-002, 008 | Medium | Focus after close, Escape, one-at-a-time, focus after delete and rollback |
| AC-017–026 (toolbar) | TASK-003, 009 | Medium | Sticky offset, `scroll-padding-top`, focus to Gear on Done, Add box lifted to App |
| AC-027–034 (icons) | TASK-004, 010 | Simple | Module + swaps; the source test |
| AC-035–038 (roles) | TASK-003, 005 | Simple | Member toolbar (Q2 A), kid none |
| AC-039–041 (one shape, no movement, motion) | TASK-012 | Medium | Same-box checks in the browser gate |
| AC-042–045 (browser gate, screenshots) | TASK-011, 012, 013 | Complex | New gate file, classic scrollbars (#518) |
| AC-046 (budget) | TASK-014 | Medium | CSS headroom is 201 B |
| AC-047 (existing drag and density tests) | TASK-005 | Simple | Only selectors that open the menu first change |

## Phase 1: RED, failing tests first (7h)

| Task | Test (file → name) | AC | Effort |
|---|---|---|---|
| TASK-001 | `src/grid/box-menu.test.tsx`: "admin arranging gets one Manage button per category box", "no Manage on Favorites, Uncategorized, members, kids or outside arranging", "the menu lists Rename…, Width (four radios, current checked), Delete box…", "picking a width saves it, announces it and returns focus", "a failed width save rolls back", "the menu is a lazy chunk" | AC-001–005, 009 | 2h |
| TASK-002 | same file: "Rename… opens the row with the input focused", "rename closes back to Manage" (save, Cancel, Escape), "Delete box… opens the confirm on Cancel", "Escape cancels the confirm and returns to Manage", "after a delete focus goes to the next box's Manage, else the previous, else Done", "a failed delete brings the box back with focus on its Manage", "rename and delete never open together" | AC-010–015 | 2h |
| TASK-003 | `src/app/arrange-toolbar.test.tsx`: "admin toolbar has the label, Add apps, Add box and Done", "member toolbar has Picking favorites and Done only", "kid gets no toolbar", "no arrange banner", "Done leaves and focuses the Gear", "Add box opens the dialog and focus comes back to it", "Add apps opens the Library and focus comes back", "entering from the Gear or Ctrl-K focuses Done", "toolbar and Show only these never together", axe | AC-017–021, 025, 026, 036–038 | 1.5h |
| TASK-004 | `src/components/local/icons.test.tsx` (aria-hidden, focusable, currentColor, sizes, outline vs filled star) and `tests/infra/edit-mode-glyphs.test.ts` (no `⠿ ✎ ☆ ★ ▢` in JSX text under `src/grid`, `src/app`, `src/library`; no `✕` as a button's text) | AC-027–030, 034 | 1h |
| TASK-005 | Update existing tests: clicks on `box-rename`, `box-delete`, `width-btn-*` open the menu first; the two star-text assertions in `app-grid-fav-arrange-gate.test.tsx`; tests of the removed `add-box` row and `edit-mode-banner`; member arrange focus now goes to Done. Drag and density tests unchanged. | AC-047 | 0.5h |

## Phase 2: GREEN, the implementation (8h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-006 | `src/components/local/icons.tsx`: `GripIcon`, `PencilIcon`, `StarIcon` (`filled`), `ChevronDownIcon`, `MenuDotsIcon` (Ellipsis), `ImageOffIcon`, `TrashIcon`, `CloseIcon`, `PlusIcon`; sizes 16 / 18; stroke 2. | 0.5h | TASK-004 |
| TASK-007 | `src/grid/BoxMenu.tsx` (lazy, prefetched when an admin starts arranging): registry `DropdownMenu` + `useMenuCloseFocus` (returns focus after a width pick), `DropdownMenuRadioGroup` for width, destructive Delete. `BoxCard` renders it after the meta group, with a same-size inert placeholder while the chunk loads and the chunk-error button if it fails. Header `flex-wrap: nowrap`. Width announcement in `changeWidth`. | 2.5h | TASK-001 |
| TASK-008 | Rename / delete focus: return to `⋯` after the row or confirm closes; confirm focuses Cancel and handles Escape; one at a time; AppGrid focus plan after a delete and after a rollback (like `removeFocus`). | 1.5h | TASK-002 |
| TASK-009 | `src/app/ArrangeToolbar.tsx` (entry chunk, small): `role="toolbar"` named "Arrange mode", Left/Right/Home/End move between its buttons; sticky under the top bar (`--hp-topbar-h`), solid `--card` + `--border`; Done → leave and focus the Gear; Add apps → `openBrowse`, focus back on close; Add box → AppGrid's `addBoxOpen` prop (lifted), focus back on close. `html:has(.arrange-toolbar)` sets `scroll-padding-top` to the top bar plus the toolbar. Banner and `.app-grid-add` row (and its skeleton reserve) removed. | 2.5h | TASK-003 |
| TASK-010 | Icon swaps: box grip, tile grip, pencil, ★ toggle and indicator, Favorites title star, kid toggle star, chevron, `TileEditModal` empty icon, three `✕` close buttons. CSS sizes the SVG inside today's painted boxes. | 1h | TASK-006 |

## Phase 3: Browser gate and screenshots (5h)

`tests/browser-gate/edit-mode-controls.spec.ts`, built app, mocked API, classic scrollbars (`ignoreDefaultArgs: ['--hide-scrollbars']`, #518).

| Task | Test | AC |
|---|---|---|
| TASK-011 | "box menu by mouse", "box menu by keyboard" (Enter, ↑ wraps, Home, End, Escape, Space, Tab), "box menu by touch at 390 and on an iPad", "rename, width and delete through the menu" (incl. failure rollbacks), "toolbar sticks after a long scroll", "Done focuses the Gear", "Add box and Add apps from the toolbar", "a Tab-focused tile is never under the toolbar", "member and kid views" | AC-001–026, 035–038, 042 |
| TASK-012 | "one line at 360, 390, 820, 1440, light and dark" (header and toolbar, no horizontal scroll, 44px targets on touch), "nothing moves" (boxes of `⋯`, header and toolbar buttons through hover, focus, open, rename, Add box), "no glyph text on controls, every icon-only control named", "reduced motion: no running animation after the menu opens" | AC-007, 022, 024, 039–041, 043, 044 |
| TASK-013 | `tests/browser-gate/edit-mode-controls-shots.spec.ts`: the §6.3 checkpoints into `tests/screenshots/edit-mode-controls/`, with axe (`color-contrast` = 0, no serious or critical) on each. Look at every image. | AC-045 |

## Phase 4: Verify and polish (2h)

| Task | Description | Effort |
|---|---|---|
| TASK-014 | Build and measure entry JS and CSS against `bundle-budget.test.ts`. Raise a budget only with the measurement and the reason (AC-046). | 0.5h |
| TASK-015 | Spec: each TC's "Maps to:" filled with the real test names; Status notes implemented. | 0.5h |
| TASK-016 | `npm run lint`, `npm run typecheck`, `npx vitest run --coverage`, `npm run build`, `npm run test:gate`, `npm run test:e2e`. PR body: controls checked against the one-shape rule and their same-box tests, changed test expectations, deviations. | 1h |

## Effort summary

| Phase | Hours |
|---|---|
| 1 RED | 7 |
| 2 GREEN | 8 |
| 3 Browser gate | 5 |
| 4 Verify | 2 |
| **Total** | **22h + 15% ≈ 25h** |

Critical path: TASK-001 → 007 → 011. The icons (004, 006, 010) and the toolbar (003, 009) run beside it.

## Risks

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| **Entry CSS budget** (201 B headroom) | High | Medium | The toolbar uses classes the entry already has where it can; its own rules are paid for by deleting `.app-grid-width*` (≈ 1 kB raw) and `.app-grid-add`. Measure in TASK-014; raise only with the measurement. |
| **Entry JS budget** (3,083 B headroom) | Medium | Medium | The menu is a lazy chunk sharing Base UI's menu chunk with the Gear (D-8); the toolbar and icons are small. The width selector's code leaves the entry. |
| The `⋯` placeholder shows while the chunk loads | Low | Low | Prefetched when arranging starts (and the Gear already loaded the shared Base UI chunk); the placeholder is the same size, so nothing moves. |
| Browsers don't apply `scroll-padding-top` when focus scrolls an element into view | Medium | Medium | TC-007 in the gate checks it in Chromium; if it fails, a focus handler nudges the page, as `locate` does. |
| Base UI keyboard details (↓ opens, Tab closes) differ from AC-004 | Low | Medium | The Gear's tests already rely on them; the gate checks each key. |
| Existing tests depend on the banner, the grid's Add box row or member focus on a box title | High | Low | Updated in TASK-005; each changed expectation listed in the PR. |

## Deliverables

One PR `feat(web): edit-mode controls: box menu, sticky toolbar, one icon set (#723, M12)` into `main`.

## Plan history

- 2026-12-07: created from spec 0.3.0 (approved) and the approved UX.
