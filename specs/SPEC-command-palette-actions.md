# Spec: Smarter search (Ctrl-K): actions, groups and filters

**Spec ID:** SPEC-command-palette-actions
**Version:** 0.2.0
**Created:** 2026-12-05
**Author:** Claude (spec agent for M14). Caleb picked this feature for M14 on 2026-12-05.
**Status:** Shipped in 18.16.0 (built in PR #902; AC-036's bundle budget raised to 152,000 B gzip, see the PR). Approved (Caleb, 2026-12-05: no Recent; empty box as today; picking a group jumps to it; §11). UX approved the same day: [`ux/command-palette-actions-ux.md`](./ux/command-palette-actions-ux.md). Plan: [`docs/plans/command-palette-actions-plan.md`](../docs/plans/command-palette-actions-plan.md). Mock: [`docs/mocks/m14/command-palette.html`](../docs/mocks/m14/command-palette.html).
**Built:** PR #902 (2026-12-06), for 18.16.0. Two notes from the build: the groups Ctrl-K offers are the boxes the page draws (so a rename, a reorder or "Show only these" is what it lists), and the entry JS budget rose by the palette's shell (+1,904 B gzip; the parser, filters, groups and actions are a lazy chunk, AC-036).
**PRD reference:** `docs/prd.md`
**Issue:** #721 (closed when it moved to the roadmap; the text is still readable). Its two dependencies have shipped: #717 (Favorites, 18.12.0) and #720 (health triage, 18.10.0).
**Milestone:** M14, target 18.16.0
**Repo:** `Code/homepad`, web app only. **No API change.**

---

## 1. Overview

Ctrl-K (⌘K on a Mac, `/` anywhere you're not typing) finds apps. It can't do anything else. To change the theme, open settings, refresh status or jump to a group, you go through the menus.

This spec makes Ctrl-K do three more things, without changing how it finds apps:

1. **Actions.** "Theme: Dark", "Refresh status", "My settings", "Admin settings", "Log out" and the rest of what the menus offer, for your role only. Admin actions never show to adults or kids.
2. **Groups.** Type a group's name and jump to it.
3. **Filters.** `status:down`, `status:slow`, `group:media`, `is:favorite`, mixed with a name. `>` at the start shows actions only.

It keeps the combobox model (`aria-activedescendant`), the announced result count and the same keys.

### User stories

- As **Caleb at the desk**, I want to press Ctrl-K, type `>dark` and Enter, without touching the mouse.
- As **an adult on the iPad**, I want to type `status:down` and see every app that's down, wherever it is on the page.
- As **an admin**, I want "Accounts" and "Admin settings" two keystrokes away.
- As **a member or a kid**, I want to never see an action I can't use.

## 2. Checked against the code

Checked at `24cc324` (gitea/main, 18.15.1) on 2026-12-05.

| Claim | What the code says |
|---|---|
| Ctrl-K only searches apps | True. `buildSections` (`src/launcher/CommandLauncher.tsx:61-81`) works on `services` only. Empty box: Favorites, then every app under its group's name. With text: one ranked list from `rankServices` (`src/lib/ranker.ts`: name 1.0, group 0.6, description 0.4, then favourites, then A–Z). |
| Web search is the last row | True (SPEC-status-widgets AC-030). With text and web search on, "Search the web for …" is the last row, and the only row when no app matches. |
| The accessibility model | Combobox input with `aria-activedescendant`, a `role="listbox"` named "Services", `role="group"` per section, options are `<a role="option">` (`CommandLauncher.tsx:262-341`). A polite `role="status"` says "N results" or "No services match q." (`:131-136`). |
| Keys | ↑ ↓ wrap, Home, End, Enter activates the selected row's link, Escape closes, Tab is trapped in the dialog (`:173-215`). ⌘K / Ctrl-K / `/` are global and do nothing while a registry modal dialog is open (`src/launcher/launcher.tsx:62-82`). Focus returns to where it was on close. |
| How it looks | The legacy `Modal` shell with `.launcher-panel` on v2 tokens (R10): `min(640px, 100vw − 32px)` wide, at most `min(60vh, 520px)` tall, 12vh from the top. The selected row is recoloured as a whole (`--accent`) and the ⏎ hint sits in a slot every row reserves. The key hints footer is hidden on phones and coarse pointers (#127, R10). |
| Status in a row | **Drifted from the status words.** Each row shows a coloured dot (`statusDotClass`) and an sr-only "status up", "status degraded", "status not_monitored" (`CommandLauncher.tsx:395-404`), the raw API values. Tiles say Online, Slow, Down, Not monitored, Unknown. |
| Placeholder | "Search services…" (or "Search apps and the web"). The rest of the app says "apps". |
| Kids have Ctrl-K | True. The kid header is the wordmark, Ctrl-K and the kid's menu (`src/app/AppHeader.tsx:281-314`). |
| What the menus offer, by role | Gear (`src/app/GearMenu.tsx`): Add apps (admin), Arrange apps (adults), Add custom app (admin). Account menu (`src/app/UserMenu.tsx`): Appearance System / Light / Dark (everyone), Go to my dashboard and My settings (adults), Admin settings and Accounts (admin), Log out (everyone). A kid's menu is Appearance and Log out. The bell (alert history) is adults' only (`App.tsx:764-768`). The footer's version button opens the changelog for everyone, kids included (`App.tsx:819-833`); the palette offers "What's new" to adults only (D-13 follows the kid's menu). |
| Refresh status | `POST /api/status/refresh` (`src/api.ts:697-722`). The API refuses it to a kid (`classKidForbidden`, `api/internal/api/server.go:375`). The Health card's "Retry now" uses it. |
| Recently opened was removed | True. SPEC-favorites-recents 0.3.0 (Caleb, 2026-11-30) removed the row and its store in 18.12.0, and `removeLegacyKeys` deletes `homepad.recentlyOpened` and `homepad.openLog` at start-up. That spec says a Ctrl-K "Recent" can come under #721 "if it's missed", with its own store. Caleb decided on 2026-12-05 that it stays gone (Q1), so this spec adds no Recent. |
| Groups on the page | Each group's heading is focusable by script (`tabIndex={-1}`) and has a collapse button for adults; folds are saved per person; kids have no folds (SPEC-group-header-collapse). The Favorites box is a group too, and it's first. |
| "Show only these" exists | True (SPEC-health-triage). A session-only grid filter for Down and Slow apps, with a bar above the grid and "Show all apps". |

## 3. Decisions made in this spec

| ID | Decision | Why |
|---|---|---|
| D-1 | **One list of actions**, `src/launcher/actions.ts`, each with `id`, words, keywords, the roles that may see it, and what it runs. The menus keep their own markup; a test checks that every action the palette offers for a role is one that role's menus offer (except the four extras in §4.3, which are named). | The palette must never offer more than a role can do, and must not drift from the menus. |
| D-2 | **Hidden, not disabled.** An action a role can't use is not in the list, the DOM or the result count for that role, whatever is typed. | #721 review: "hidden from non-admins and from the kid shell, not just disabled". |
| D-3 | **Section order with text: Apps, Groups, Actions, then the web row.** Enter on the first row opens the best app, as today. | Finding apps is still the main job; nobody's muscle memory breaks. |
| D-4 | **Filters are plain text in the box, not chips.** A chip inside the search field is a shape inside a control, which Caleb's rule forbids. A one-line **hint line** under the field says what the filters mean ("Showing: Down, in Media"). | One shape per control. |
| D-5 | **The hint line always takes its space.** Empty box: a tip. Filters: what they mean. `>`: "Actions only". A bad filter: what went wrong. One line, the same height in every case. | Nothing moves when a filter is recognised. |
| D-6 | **The panel keeps one height while open**: `min(60vh, 520px)`. Results scroll inside it. | Today the panel's bottom edge and footer jump as results narrow. Caleb's rule says no. |
| D-7 | **Status in a row is the tile's words**: "✕︎ Down", "▲︎ Slow", "✓︎ Online", "?︎ Not monitored", "?︎ Unknown", as text in the tier's colour, in a slot every row reserves. The dot and the sr-only raw value go. | The current status words, and no dot inside a row. |
| D-8 | **Only three filter keys:** `status:`, `group:`, `is:`. Anything else with a colon is ordinary text, so a name like "a:b" still matches. | Don't break search. |
| D-9 | **Typing `status:` or `group:` with nothing after it lists the values** as rows ("status:down · 2 apps"). Enter or a tap fills the value in. | Phones have no autocomplete; this is how you learn the filters. |
| D-10 | **The palette stays a dialog near the top on phones**, not a bottom sheet. | The on-screen keyboard covers the bottom half. A sheet would put the results under it. |
| D-11 | **Picking an action closes the palette, then runs it.** Focus goes where the action puts it (a dialog it opens, or the group heading), or back where it was. | One rule for every action. |
| D-12 | **No new animation.** The existing open fade stays; under reduced motion it's instant. | The motion rule. |
| D-13 | **Kids' actions are the kid menu's**: Theme (System, Light, Dark) and Log out. Kids get groups and filters too: they only find apps the kid can already see. | Parity with the kid menu. |

## 4. Acceptance criteria

### 4.1 Model and keys (kept)

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | The input stays a combobox with `aria-activedescendant`, `aria-controls`, `aria-expanded`. The listbox is named "Results". Each section is a `role="group"` with its label. Apps stay `<a role="option">`; groups, actions and filter values are `<div role="option">`. | Must |
| AC-002 | ↑ and ↓ move across all sections as one list and wrap; Home and End go to the first and last row; Enter activates; Escape closes; Tab stays in the dialog. ⌘K, Ctrl-K and `/` open it as today. | Must |
| AC-003 | The live region announces the count on every change, with the split when there's more than one kind: "7 results: 4 apps, 1 group, 2 actions". With filters: "2 apps are Down". No results: the no-results title (§6.2). | Must |
| AC-004 | Every existing test in `src/launcher/` passes, changed only where this spec changes the words (listbox name, placeholder, status words, no-results copy). Each changed expectation is listed in the build PR. | Must |
| AC-005 | Web search keeps AC-030 of SPEC-status-widgets: the last row when there is text and no filter, the only row when nothing else matches. It is hidden while a filter or `>` is in use. | Must |

### 4.2 Search with text

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-006 | With text, results show in sections in this order: **Apps** (ranked as today), **Groups** (names that match, ranked the same way), **Actions** (words or keywords that match). A section with no rows isn't drawn. | Must |
| AC-007 | Rank 0 is selected after each keystroke, as today. | Must |
| AC-008 | An app row shows the icon, name, group name and the status words (D-7), with the ⏎ slot. Its accessible name is "{name}, {group}, {status word}". | Must |

### 4.3 Actions

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-009 | The actions, and who sees them: | Must |

| Action (words in the row) | Keywords | Admin | Adult (member) | Kid | Runs |
|---|---|---|---|---|---|
| Theme: System / Theme: Light / Theme: Dark | appearance, dark mode, light mode | ✓ | ✓ | ✓ | `setThemePref` with its rollback; the current one says "Current" and does nothing |
| Log out | sign out, logout | ✓ | ✓ | ✓ | the menu's Log out |
| Arrange apps (or "Done arranging" while arranging) | edit, reorder, move, favorites | ✓ | ✓ | — | toggles arrange mode |
| Go to my dashboard | home, top | ✓ | ✓ | — | scrolls to the top |
| My settings | preferences, density, widgets | ✓ | ✓ | — | opens My settings |
| Refresh status *(extra)* | reload, check, retry | ✓ | ✓ | — | `refreshStatus()`; the outcome is announced in the Health card's words |
| Alert history *(extra)* | bell, alerts, notifications | ✓ | ✓ | — | opens the alert history |
| What's new *(extra)* | changelog, version, release | ✓ | ✓ | — | opens the changelog |
| Show only apps that need attention *(extra)* | triage, down, slow | ✓ | ✓ | — | turns on "Show only these"; shown only when something is Down or Slow and not arranging |
| Add apps | library, install | ✓ | — | — | opens the App Library |
| Add custom app | new app | ✓ | — | — | opens the custom app form |
| Admin settings | server, system, sign-in | ✓ | — | — | opens Admin settings |
| Accounts | people, users, kids, adults, invite | ✓ | — | — | opens Accounts |

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-010 | For a member and for a kid, no admin action is in the DOM or the count for any query, including "admin", "accounts", "add", `>` and `>admin`. Tested for each role. | Must |
| AC-011 | A kid's session never calls a kid-forbidden route from the palette: the kid 403 recorder (`kidMocks.ts`) stays empty after every kid action and `>` query. | Must |
| AC-012 | An action row shows an icon in the 28px icon slot, the words, a scope word in the secondary slot ("Admin" for admin actions, "Current" for the current theme, nothing otherwise) as plain text, and the ⏎ slot. No badge. | Must |
| AC-013 | Actions run without a page reload. After Enter, the palette closes, then the action runs, then focus goes to what the action opened, or back to where it was. | Must |
| AC-014 | Every action in the palette is offered by that role's menus, except the four marked *extra*, which are named in the parity test (D-1). | Must |

### 4.4 Groups

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-015 | A group row reads "{group}" with "{N} apps" and the group's status words ("✕︎ 1 down", "▲︎ 2 slow" or "✓︎ 6 up", the group header's own words) in the secondary slot. The Favorites box is a group named "Favorites" when it exists. | Must |
| AC-016 | Picking a group jumps to it (Q3): the palette closes, the page scrolls the group's heading into view and focuses it. A folded group stays folded; its collapse button is the next Tab stop. Nothing is saved. | Must |

### 4.5 Filters and `>`

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-017 | `status:` takes `down`, `slow`, `online`, `unmonitored` and `unknown`, with `degraded` = slow, `up` = online, `not-monitored` = unmonitored. Case doesn't matter. Two `status:` tokens mean either one. | Must |
| AC-018 | `group:` matches group names that start with the value, ignoring case. A name with spaces is quoted (`group:"home media"`) or matched by its first word. Two `group:` tokens mean either one. | Must |
| AC-019 | `is:favorite` (also `is:fav`, `is:starred`) keeps your favourites only. | Must |
| AC-020 | Different keys combine (all must match); the rest of the text ranks within what's left. With filters and no text, matching apps are listed under their group names, in page order. | Must |
| AC-021 | While any filter is in use, only apps are listed: no groups, actions or web row. | Must |
| AC-022 | A bad value (`status:sleepy`, `group:xyz` with no such group, `is:pinned`) shows the honest no-results state for that filter (§6.2), not an empty list and not other results. | Must |
| AC-023 | `>` as the first character shows actions only: all of your role's actions with nothing after it, the matching ones with text after it. Filters aren't read after `>`. Deleting the `>` goes back to normal search. | Must |
| AC-024 | `status:` and `group:` with no value list their values (D-9): statuses with how many apps have each, groups in page order. Enter or a tap fills the value in and adds a space, and the caret stays in the field. | Should |
| AC-025 | The hint line (D-4, D-5) shows: empty box: "Tip: > for actions · status:down · group:media · is:favorite"; filters: "Showing: {Down, Slow}, in {Media}, favorites only"; `>`: "Actions only. Delete > to search apps."; a bad filter: the error in plain words. It is one line tall in every case and truncates with an ellipsis on a phone. It is `aria-hidden`; the live region carries the same news. | Must |

### 4.6 Empty box

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-026 | The empty box is today's list: Favorites, then every app under its group name (Q1, Q2). No Recent section and no actions until you type or use `>`. The hint line's tip says how. | Must |
| AC-027 | No recents store: the palette records nothing about what you pick, writes no `localStorage` key, and `homepad.recentlyOpened` stays removed (`removeLegacyKeys` unchanged). A test asserts that picking an app, a group and an action writes no storage key. | Must |

AC-028 and AC-029 (the Recent store and de-duplication) were removed with Caleb's Q1 answer; the IDs are not reused.

### 4.7 Look, control rule and sizes

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-030 | One shape per control: rows are recoloured as a whole when selected (`--accent` / `--accent-foreground` on every part), and nothing in a row is a badge or pill (status, scope words, counts are text). | Must |
| AC-031 | Nothing moves: the panel's box is the same for any query, any mode (`>`, filters, no results) and any selection, at 390, 820, 1440, light and dark. Each row's box is the same selected or not. The hint line's box never changes. A browser test checks each. | Must |
| AC-032 | Rows are at least 44px tall (today's `min-h-11`) on every pointer. The footer's key hints add "> actions" and stay hidden on phones and coarse pointers. | Must |
| AC-033 | The placeholder is "Search apps, groups and actions" (or "… and the web" with web search). A kid's is "Search your apps". | Must |
| AC-034 | axe shows no serious or critical issues and `color-contrast` is 0 in every state in the mock, light and dark, at 390, 820, 1440. Status words in a selected row still meet 4.5:1. | Must |
| AC-035 | Under `prefers-reduced-motion: reduce` nothing new animates. | Must |
| AC-036 | The launcher's code stays out of the entry chunk's budget growth: entry JS and CSS stay inside `bundle-budget.test.ts`. The actions list loads with the palette. | Must |

## 5. Data model and API

### 5.1 The query

A pure parser, unit-tested on its own:

```ts
// src/launcher/parseQuery.ts
type StatusKey = 'down' | 'slow' | 'online' | 'unmonitored' | 'unknown';
type ParsedQuery = {
  mode: 'search' | 'actions';            // 'actions' when the query starts with '>'
  text: string;                          // what's left to rank, trimmed
  status: StatusKey[];                   // OR within
  groups: string[];                      // prefixes, lower case; OR within
  favorite: boolean;
  completing: 'status' | 'group' | null; // a bare "status:" / "group:" being typed (AC-024)
  errors: { token: string; kind: 'status' | 'group' | 'is' }[];
};
```

`status` maps to the API values: down → `DOWN`, slow → `DEGRADED`, online → `UP`, unmonitored → `NOT_MONITORED`, unknown → `UNKNOWN`.

### 5.2 Rows

```ts
type Row =
  | { kind: 'app'; service: Service }
  | { kind: 'group'; id: string; name: string; count: number; status: string }
  | { kind: 'action'; action: PaletteAction }
  | { kind: 'value'; insert: string; label: string; count?: number }
  | { kind: 'web'; url: string; name: string };

type PaletteAction = {
  id: string;                    // 'theme.dark', 'admin.settings', …
  label: string;                 // words in the row
  keywords: string[];
  roles: ('admin' | 'member' | 'kid')[];
  scope?: 'Admin';
  icon: LucideIcon;
  available?: (ctx: AppActions) => boolean; // e.g. attention > 0
  run: (ctx: AppActions) => void | Promise<void>;
};
```

`AppActions` is the set of callbacks `App.tsx` already passes to the header and menus (open settings, toggle arrange, log out, …), passed to the palette as one prop. The palette never calls the API itself, except through those callbacks.

### 5.3 API

**None.** Everything is in the browser already.

## 6. UI behaviour

### 6.1 States

- **Loading:** the palette opens on the apps already loaded. If they haven't loaded yet, it shows actions and groups only, and the hint line says "Loading apps…". No spinner.
- **Empty box:** today's list: Favorites, then apps by group.
- **No results:** honest copy for each case (§6.2), in the results area, at its fixed height.
- **Error:** an action that fails (theme save, refresh) uses its existing failure path (the theme's rollback toast; the Health card's "couldn't reach Gatus"). The palette is already closed.
- **Success:** sections as §4.2–4.5.

### 6.2 Copy

| Case | Title | Line under it |
|---|---|---|
| No match for text | No apps, groups or actions match "plex". | Try part of a name, a group, or > for actions. |
| `status:down`, none down | Nothing is down. | Every monitored app answered its last check. |
| `status:slow`, none slow | Nothing is slow. | |
| `is:favorite`, no favourites | You have no favourites yet. | Use Arrange apps to star the apps you use most. |
| Filters plus text, nothing left | No Down apps match "plex". | |
| `status:sleepy` | homepad doesn't know the status "sleepy". | Use down, slow, online, unmonitored or unknown. |
| `group:xyz` | There's no group called "xyz". | Type group: to see your groups. |
| `is:pinned` | homepad doesn't know "is:pinned". | Use is:favorite. |
| `>xyz` | No actions match "xyz". | |

### 6.3 Screenshot checkpoints

| Step | Description | Path |
|------|-------------|------|
| 1 | Empty box (Favorites, then apps by group), 1440 light, admin | `tests/screenshots/command-palette/step-01-empty-1440-light.png` |
| 2 | "dark" typed, apps then actions, 820 dark | `tests/screenshots/command-palette/step-02-mixed-820-dark.png` |
| 3 | `status:down`, 390 light | `tests/screenshots/command-palette/step-03-status-down-390-light.png` |
| 4 | `>` as a member, 1440 dark | `tests/screenshots/command-palette/step-04-actions-member-1440-dark.png` |
| 5 | `group:xyz` no results, 390 dark | `tests/screenshots/command-palette/step-05-bad-group-390-dark.png` |

## 7. User test cases

### TC-001: Change the theme from the keyboard

**Precondition:** Adult, theme Light, 1440.
**Steps:**
1. Press Ctrl-K, type `>dark`.
2. Press Enter.
**Expected Result:** Step 1 shows one row, "Theme: Dark", selected; the hint line says "Actions only. Delete > to search apps."; the live region says "1 result". Enter closes the palette and the page turns dark; focus is back where it was.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/command-palette.spec.ts` → "> actions: theme dark"

### TC-002: Mixed sections and keyboard order

**Precondition:** Admin; apps include "Darktable"; 820.
**Steps:**
1. Type `dark`.
2. Press ↓ until the selection wraps.
**Expected Result:** Apps (Darktable) come first, then Actions (Theme: Dark). ↓ moves through all rows across sections and wraps to the first. The live region says "2 results: 1 app, 1 action".
**Screenshot Checkpoint:** `step-02`
**Maps to:** `src/launcher/CommandLauncher.test.tsx` → "sections in order and one keyboard list"

### TC-003: Admin actions never show to a member or a kid

**Precondition:** Three sessions: admin, member, kid.
**Steps:**
1. In each, type `>`, then `admin`, `accounts`, `add`, `>admin`.
**Expected Result:** The admin sees Add apps, Add custom app, Admin settings, Accounts. The member sees none of them in the DOM. The kid sees only Theme and Log out. The kid 403 recorder is empty.
**Screenshot Checkpoint:** `step-04`
**Maps to:** `src/launcher/actions.test.ts` → "role filter"; `tests/browser-gate/command-palette.spec.ts` → "role-aware actions"

### TC-004: Status filter

**Precondition:** Sonarr DOWN, Immich DEGRADED, others UP; 390.
**Steps:**
1. Type `status:down`.
2. Add `status:slow`.
3. Add ` son`.
**Expected Result:** Step 1: Sonarr only, under its group; hint "Showing: Down"; "1 app is Down". Step 2: Sonarr and Immich; "Showing: Down, Slow". Step 3: Sonarr only. No groups, actions or web row at any step.
**Screenshot Checkpoint:** `step-03`
**Maps to:** `src/launcher/parseQuery.test.ts`; `tests/browser-gate/command-palette.spec.ts` → "status filter"

### TC-005: Group filter and completion

**Precondition:** Groups "Media", "Home media", "Network".
**Steps:**
1. Type `group:`.
2. Press ↓ to "group:Network" and Enter.
3. Clear and type `group:"home media"`.
**Expected Result:** Step 1 lists the three groups as value rows. Step 2 fills `group:network ` and lists Network's apps. Step 3 lists Home media only.
**Screenshot Checkpoint:** none
**Maps to:** `src/launcher/parseQuery.test.ts` → "quoted group"; `tests/browser-gate/command-palette.spec.ts` → "group completion"

### TC-006: Honest no-results

**Precondition:** Any.
**Steps:**
1. Type `status:sleepy`, then `group:xyz`, then `is:pinned`, then `zzzz`.
**Expected Result:** Each shows its §6.2 copy and the live region says the title. The panel's box doesn't change.
**Screenshot Checkpoint:** `step-05`
**Maps to:** `src/launcher/CommandLauncher.test.tsx` → "no-results copy per case"

### TC-007: Jump to a group

**Precondition:** Adult, the "Network" group is folded and below the fold.
**Steps:**
1. Type `netw`, select the Network group row, press Enter.
**Expected Result:** The palette closes, the page scrolls Network's heading into view and focuses it. It stays folded. No request is made.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/command-palette.spec.ts` → "jump to a group"

### TC-008: Empty box, and nothing is recorded

**Precondition:** Adult with two favourites; `localStorage` empty.
**Steps:**
1. Open Ctrl-K.
2. Open Sonarr from it; reopen; run "My settings" from it; reopen.
**Expected Result:** Step 1 shows Favorites, then apps by group, and no Recent or Actions section. After step 2 the empty box is unchanged and no storage key was written.
**Screenshot Checkpoint:** `step-01`
**Maps to:** `src/launcher/CommandLauncher.test.tsx` → "empty box is favorites then groups, no recent"; `tests/browser-gate/command-palette.spec.ts` → "nothing recorded"

### TC-009: Nothing moves

**Precondition:** 390, 820, 1440, light and dark.
**Steps:**
1. Measure the panel, the hint line and the first row.
2. Type `s`, `status:down`, `>`, `zzzz`; move the selection.
**Expected Result:** The panel's box and the hint line's box are unchanged at every step; each row's box is the same selected or not.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/command-palette.spec.ts` → "same boxes in every mode"

### TC-010: Refresh status from Ctrl-K

**Precondition:** Adult; the mock refresh returns "unreachable".
**Steps:**
1. Run "Refresh status".
**Expected Result:** The palette closes; the Health card shows its existing "couldn't reach" message; the same words are announced politely.
**Screenshot Checkpoint:** none
**Maps to:** `src/launcher/actions.test.ts` → "refresh status outcome"

### TC-011: Status words in rows

**Precondition:** One app per state.
**Steps:**
1. Open Ctrl-K with an empty box.
**Expected Result:** Each row shows "✓︎ Online", "▲︎ Slow", "✕︎ Down", "?︎ Not monitored" or "?︎ Unknown" as text. No dot. The accessible name ends with the word, not the API value.
**Screenshot Checkpoint:** none
**Maps to:** `src/launcher/not-monitored.test.tsx` (updated); `src/launcher/launcher-a11y.test.tsx`

## 8. Edge cases

| Case | Expected behaviour |
|---|---|
| An app named "status:down" | Typing it is read as a filter. Quote it (`"status:down"`) to search the name. |
| A group and an app with the same name | Both rows show, in their sections. |
| `>` in the middle ("plex > 2") | Plain text; only a leading `>` switches mode. |
| Only spaces after a filter key (`status: `) | Treated as the bare key: the value rows show. |
| Arrange mode on | "Done arranging" replaces "Arrange apps"; "Show only apps that need attention" is hidden. |
| A registry dialog is open | Ctrl-K does nothing, as today. |
| Role changes while the page is open (admin made member) | The next open of the palette lists only the new role's actions. |
| Demo mode | Actions behave as their menu items do in the demo. |
| 200 apps | Filtering stays under one frame; the ranker is unchanged. |

## 9. Dependencies and infrastructure

- SPEC-favorites-recents (the Favorites box; Recently opened stays removed).
- SPEC-health-triage ("Show only these", the refresh outcome words).
- SPEC-design-system-v2-migration R10 (the launcher on v2 tokens) and §3.1.

| Category | Requirement |
|----------|-------------|
| Environment variables | N/A |
| Registry images | N/A |
| Cloud quotas | N/A |
| Network reachability | N/A |
| CI status | Browser gate and e2e green |
| External secrets | N/A |
| Database migrations | None |

**Verification before implementation:** done 2026-12-05. Caleb's answers are in §11 and the UX is approved.

## 10. Superseded and changed specs

| Spec | What changes |
|---|---|
| `archive/v8-command-launcher.md` | §6 (the ranker scores services only) still holds for apps; groups and actions are ranked the same way in their own sections. §7 (the empty-query list) is unchanged: Favorites, then apps by group. §8 (a11y): the listbox's name becomes "Results", the count message gains the split, and the status is the tile's word. The footer gains "> actions". |
| `SPEC-mobile-launcher-ux.md` | Key hints stay hidden on phones and coarse pointers. The new hint line is text, not keys, and shows on phones too. The 44px rows are unchanged. |
| `v1-launcher.md` | Nothing to change: it only deferred Cmd-K ("v2"). Listed because it's the foundation spec. |
| `SPEC-favorites-recents.md` | Its note "a Ctrl-K Recent section can come under #721 with its own store" is answered: no (Caleb, 2026-12-05). Recently opened stays removed everywhere. |
| `SPEC-status-widgets.md` AC-030 | The web row is hidden while a filter or `>` is in use (AC-005). |
| `not-monitored-state.md` | In Ctrl-K, a not-monitored app reads "?︎ Not monitored" (was a dashed dot and "status not_monitored"). |
| `SPEC-design-system-v2-migration.md` R10 | The status dot in a row becomes words (D-7); the panel's height is fixed (D-6). |
| `SPEC-kid-accounts.md` UX §5 | Kids keep Ctrl-K and gain Theme and Log out in it (D-13). |

## 11. Decisions for Caleb

**Decided by Caleb on 2026-12-05.**

| # | Question | Decision (2026-12-05) | Options that were offered |
|---|---|---|---|
| Q1 | Recent: where is it kept? | **C: no Recent at all.** He removed Recently opened on 11-30 and wants it to stay gone. | A: on this device, per person (was recommended). B: on the server, per person. |
| Q2 | What shows when the box is empty? | **Today's list: Favorites, then apps by group.** Actions show once you type or use `>`. (The "Recent on top" part of option A is void because of Q1.) | B: also a short Actions section at the bottom. |
| Q3 | Picking a group: jump or filter? | **A: jump.** The page scrolls to the group and focuses its heading. Nothing is hidden or saved. | B: filter the page to that group. |

## 12. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-12-05 | 0.1.0 | Claude | First draft for M14: checked against 18.15.1, 36 ACs, 11 test cases, three decisions for Caleb. |
| 2026-12-05 | 0.2.0 | Claude | Approved: Caleb chose no Recent (Q1 = C), today's empty box (Q2) and jump to a group (Q3 = A), and approved the UX. Recent removed: AC-026 rewritten, AC-027 now "nothing is recorded", AC-028 and AC-029 removed, TC-008 replaced, §5.3 has no API option. |
