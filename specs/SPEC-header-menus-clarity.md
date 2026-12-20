# Header menus: one meaning per icon

**Status:** APPROVED 2026-12-11. Caleb: "The gear icon and the my settings under the avatar have always confused me", then "write up / update spec as needed and get it done. this is a patch iteration." UX: [`ux/header-menus-clarity-ux.md`](./ux/header-menus-clarity-ux.md) (approved).
**Spec ID:** SPEC-header-menus-clarity
**Release:** patch (18.18.2). Web only. No API change. Follow-ups in 18.18.3 (§8, #955).
**Amends:** [`v18-gear-edit-menu.md`](./v18-gear-edit-menu.md) (the Gear's icon, name and sections), [`SPEC-health-bar-visibility-toggle.md`](./SPEC-health-bar-visibility-toggle.md) OQ-1 (a) (where "My settings" sits: it stays in the avatar menu, without the "My Dashboard" heading).

## 1. Problem

The header has two menus, and their names don't match what they hold.

| | Gear (`settings-gear`) | Avatar (`user-menu-trigger`) |
|---|---|---|
| "My Dashboard" heading | Add apps (admin), Arrange apps | Go to my dashboard, My settings |
| Admin heading | "Admin editing": Add custom app | "Administration": Admin settings, Accounts |
| Other | — | Appearance, Log out |

- A gear means "settings" almost everywhere. This one holds no settings; it holds the editing actions.
- Both menus have a "My Dashboard" heading.
- Admin items sit in both menus under two different names.
- "Add apps" sits under "My Dashboard", but it changes the catalog everyone shares.
- "Go to my dashboard" shows while you are already on your dashboard.

## 2. Goal

Each header icon means one thing.

- **Pencil: change the page.** Arrange apps, Add apps, Add custom app.
- **Avatar: you and the household.** Appearance, My settings, Admin settings, Accounts, Log out.

## 3. Decisions

| # | Decision | Why |
|---|---|---|
| D-1 | The gear glyph becomes a pencil (lucide `Pencil`, SVG, same 20px slot). The trigger and menu are named "Edit dashboard". | A pencil means edit. The name says what the menu does. |
| D-2 | The edit menu has no "My Dashboard" heading. Arrange apps is first, for everyone. | The heading duplicated the avatar's and added nothing. |
| D-3 | Admin items in the edit menu (Add apps, Add custom app) sit under the shield heading **"Administration"**, the same word and amber colour the avatar menu uses. | The shield means one thing, global state (v12 D3/D4). One word for it in both menus. Add apps changes the shared catalog, so it moves under the shield. |
| D-4 | A member's edit menu holds Arrange apps and, under it, the note that used to sit in the avatar menu ("These tiles and categories are the shared homelab catalog…"). | The note explains what arranging can and can't change, so it belongs next to Arrange. |
| D-5 | The avatar menu drops "Go to my dashboard" and the "My Dashboard" heading. "My settings" stays, with its "personal" word, directly after Appearance. | Nothing in the avatar menu is about the dashboard any more. Ctrl-K keeps its "Go to my dashboard" action (unchanged). |
| D-6 | Kids: unchanged. No pencil, as there was no gear. Their avatar menu is unchanged. | — |
| D-7 | `data-testid`s stay as they are (`settings-gear`, `gear-menu`, `gear-*`, `menu-*`), except the removed `menu-go-dashboard`, `menu-my-dashboard-section`, `menu-dashboard-note` and `gear-menu-section-personal`. `gear-menu-section-admin` stays as the testid of the edit menu's "Administration" heading. The note gets `gear-menu-note`. | Test ids are not user-facing; renaming them only churns tests. |
| D-8 | The pencil is highlighted while arranging, as the gear was (whole control recoloured). | Same "editing is on" signal (v18 D7), same shape rule. |

## 4. Acceptance criteria

| ID | Criterion | Priority |
|---|---|---|
| AC-001 | The edit trigger shows a pencil SVG, not the gear. Its accessible name is "Edit dashboard". Its loading placeholder shows the same pencil. | Must |
| AC-002 | The edit menu's accessible name is "Edit dashboard". It has no "My Dashboard" label. | Must |
| AC-003 | Admin: the edit menu shows, in order, Arrange apps; a separator; the shield heading "Administration"; Add apps; Add custom app. | Must |
| AC-004 | Member: the edit menu shows Arrange apps and then the shared-catalog note (`gear-menu-note`). No Administration heading, no Add items. | Must |
| AC-005 | Every edit-menu action does what it does today: Arrange toggles arranging and keeps its checkbox state; Add apps opens the Library; Add custom app opens the custom-app form; focus rules (#831, #869, #898) hold. | Must |
| AC-006 | The pencil trigger is recoloured as a whole while arranging (`data-active`), and not otherwise. | Must |
| AC-007 | The avatar menu (admin and member) has no "Go to my dashboard" item and no "My Dashboard" label. The member note is gone from it. | Must |
| AC-008 | The avatar menu shows, in order: identity; Appearance; My settings (personal); for admins, the shield "Administration" with Admin settings and Accounts; Log out. | Must |
| AC-009 | A kid's header has no edit trigger, and the kid's avatar menu is unchanged. | Must |
| AC-010 | Ctrl-K's "Go to my dashboard", "My settings", "Arrange apps", "Add apps" and "Add custom app" actions still work. | Must |
| AC-011 | Arrow keys, Home/End, Escape and outside-click work in both menus as today (registry dropdown). jest-axe passes on both open menus. | Must |
| AC-012 | The header does not overlap or wrap at 360, 390, 768 and 1440 wide (existing #774 gate). | Must |
| AC-013 | User docs that name "the gear" name the pencil instead (`docs/widgets.md` "Open **Arrange apps** from the gear" → "from the pencil (Edit dashboard)"). CHANGELOG and `src/changelog.json` carry the change. | Must |

## 5. Test cases

- **TC-001 (admin):** sign in as admin, open the pencil. See Arrange apps, then "Administration" with Add apps and Add custom app. Pick Arrange apps: arranging starts and the pencil is highlighted. Open it again, untick: arranging stops, focus returns to the pencil.
- **TC-002 (member):** sign in as member, open the pencil. See Arrange apps and the note, nothing else.
- **TC-003 (avatar):** open the avatar as admin and as member. No "Go to my dashboard", no "My Dashboard". My settings opens personal settings.
- **TC-004 (kid):** sign in as kid. No pencil. Avatar shows name, Appearance, Sign out.
- **TC-005 (phones):** 360 and 390 wide: header on one row, both menus open inside the viewport.

## 6. Out of scope

- Moving Admin settings or Accounts out of the avatar menu.
- Renaming internal test ids or component files (`GearMenu.tsx` may keep its name; a comment says it is the pencil now).
- Ctrl-K labels.

## 7. Files

`src/app/GearMenu.tsx`, `src/app/UserMenu.tsx`, `src/app/AppHeader.tsx` (placeholder glyph, `onGoToDashboard` prop no longer passed to UserMenu), `src/app/menuIcons.tsx` (pencil icon), the tests that assert the old labels, `docs/widgets.md`, `CHANGELOG.md`, `src/changelog.json`, `specs/README.md`, `specs/v18-gear-edit-menu.md` (a "Superseded in part by" line).

## 8. Follow-ups from the #952 review (#955, 18.18.3)

The last review of #952 left six notes. None blocked the release. Items 1 to 5 are done in 18.18.3; item 6 is a note.

| # | Note | What changed |
|---|---|---|
| 1 | The header pencil is "Edit dashboard"; a tile named "Dashboard" got a pencil named "Edit Dashboard". | **D-9:** a tile's pencil is named **"Edit tile: {app}"** (its tooltip stays "Edit tile"). The header pencil keeps "Edit dashboard". The two names can no longer match for any app name. |
| 2 | The member note relies on `DropdownMenuCheckboxItem` forwarding `aria-describedby`. | A test renders the registry parts (`CheckboxItem`, `Group`, `Item`, `RadioItem`) on their own and checks the attribute and the accessible description reach the DOM, so a registry update that stops spreading props fails there (`src/components/local/registry-aria-forwarding.test.tsx`). |
| 3 | At 320 an adult's controls are `min-w-fit`; one more control would scroll the page sideways. Let the search pill collapse first. | Below 640 the pill is already its 44px icon (v8 §9), so it has nothing more to give. The widest case today, both menus failed (two reload buttons and Sign out), fits at 320 and 360: one row, nothing over the pill, no sideways scroll. A browser test now holds that case. A future control in that row must still fit it. |
| 4 | `MenuLoadFailed` had two near-copies of the Sign out button. | One button. It is named "Sign out" either way; an adult's draws the icon below 640 and the word from 640 up, a kid's draws the word at every width. |
| 5 | A tile's status button was placed before the grid packed (`useStatusOverlay` ran before `useBoxPack`). | The grid re-places every mounted status button after any pack that moved or resized a box, or remounted one (`useBoxPack`'s `onPacked`, in AppGrid). That runs in the grid's own layout effect, after the tiles', so the button is on its line by the end of the commit, in whatever later commit the pack happens. A browser test reads at the end of the commit, on the first draw and on leaving arrange mode. `health-triage.spec.ts` keeps its two-frame wait as a guard. |
| 6 | The touch path to "Go to my dashboard" is only Ctrl-K, and only after typing. | Unchanged, by D-5. Noted here in case someone asks: on a touch device the dashboard is the page itself, and the launcher's search finds the action. |

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-014 | A tile's pencil is named "Edit tile: {app}". No tile control is named "Edit dashboard", whatever the app is called. | Must |
| AC-015 | The registry dropdown parts pass `aria-describedby` to the DOM, checked on the parts themselves. | Must |
| AC-016 | At 320 and 360 with both header menus failed to load, the header is one row, the search pill is its 44px icon, nothing overlaps it and the page doesn't scroll sideways. | Must |
| AC-017 | A failed account menu offers one Sign out button, named "Sign out". | Must |
| AC-018 | In the commit that draws the grid, each Compact or List status button is already on its status line: nothing waits for a frame. | Must |

