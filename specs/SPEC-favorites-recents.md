# Spec: Favorites on the dashboard

**Spec ID:** SPEC-favorites-recents
**Version:** 0.3.0
**Created:** 2026-11-30
**Author:** Claude (Caleb asked for the spec #717 needs first)
**Status:** Approved (Caleb, 2026-11-30: all 13 answers in §13 as recommended; 2026-11-30: the Recently opened row is removed, see the change note). Kare's design sign-off is given with changes (§14), folded in below.
**Answered by SPEC-command-palette-actions (#721, 18.16.0):** no Ctrl-K Recent section (Caleb, 2026-12-05). Recently opened stays removed everywhere; the palette records nothing.
**Repo:** `Code/homepad` (web app only; no API change, no migration)
**Issues:** #717 (a personal Favorites layer on the dashboard), #822 (light-mode tile ★ contrast, lands with this build). Related: #240 (the ★ restored as a control), #206 (the old Recently Opened shape), #721 (⌘K "Recent" section, can come later on its own), #726 item 1 (saved views, can reuse §4.1 later).
**Target version:** 18.12.0 (minor: additive UI, one row removed, no API or data change)
**Milestone:** none yet

---

> **Change note (Caleb, 2026-11-30, version 0.3.0).** The Recently opened row
> is **removed from the dashboard**, not moved to per person. 18.12.0 ships the
> Favorites box only. Everything 0.2.0 said about a per-person recents store,
> sign-out clearing, ⌘K recording, leaving favorites out of the row and the
> kids rule is dropped. OQ-6, OQ-7, OQ-8, OQ-9 and OQ-11 are moot (§13). On
> upgrade, the old `homepad.recentlyOpened` key is removed once (§4.5). If a
> ⌘K "Recent" section is wanted later, it can come under #721 with its own
> store; nothing here blocks or builds it.

## 1. Overview

Each person can star apps. The star is saved on the server, per person. But today the only place a star shows up is the ⌘K launcher's "Favorites" section. On the dashboard, a starred app looks almost the same as any other.

This spec does two things:

1. **A Favorites box.** The first box on the grid holds the apps you starred, in the order you see them on the page. It is yours only. It shows only when you have at least one favorite. It never changes the shared catalog.
2. **The Recently opened row goes.** The row above the grid (cap3, 16.5.0) is removed, with its code and its stored list. The Favorites box takes its place as the quick way back to the apps you use.

No new API, no migration and no new setting.

## 2. What exists today, and how #717 builds on it

Caleb asked for this first. In short: **the data for favorites already exists. #717 is mostly about where it shows.**

- **Favorites** are server-side, per person, and already in backups. #717 adds no data. It adds one new place they show: a box at the top of the grid.
- **Recently opened** is on the dashboard today, above the grid. It is per browser, not per person. #717 removes it.

### 2.1 Checked against the code

Checked at `8a8b635` (gitea/main, 18.11.0, 2026-11-30).

| Claim | What the code says |
|---|---|
| **#717: "Recently opened" was dropped with the Catalog; only retired CSS is left (`src/index.css:2675`)** | **Not true.** cap3 rebuilt it on the App Grid and it shipped in 16.5.0 (`specs/cap3-recently-opened.md` §8). It is live: `RecentlyOpenedRow` (`src/grid/AppGrid.tsx`), mounted above the grid, with live CSS (`src/index.css:330-433`). What #717 saw was the retired v14 rail (`.recently-opened-rail`, `-chips`, `-chip`). #736 deleted that CSS in 18.7.0, and `tests/infra/retired-css.test.ts` keeps it deleted. This spec removes the live row too (§4.5). |
| The stored keys | The live key is `homepad.recentlyOpened` (`src/lib/recentlyOpened.ts:12`), a list of service ids. `homepad.openLog` was v14's usage-priority log. It went with the Catalog in #412 (`6bfb171`) and nothing reads it. Both are removed on upgrade (§4.5). |
| What uses the row's code | `src/lib/recentlyOpened.ts` (store, event, hook). In `AppGrid.tsx`: `RecentlyOpenedRow`, its mount and `recentMounted`, the skeleton row, and `recordOpened` on a tile press. `src/lib/focusKeep.ts`: the `recent` focus spot. `src/grid/gridShapeCache.ts`: the shape's `recent` flag. `src/index.css:330-433`. Tests: `recentlyOpened.test.ts`, `recently-opened.test.tsx`, and row cases in `AppGrid.test.tsx`, `app-grid-attention-filter.test.tsx`, `app-grid-locate.test.tsx` and `tests/browser-gate/app-grid-skeleton.spec.ts`. |
| Favorites are per person, on the server | True. Table `favorites (user_id, service_id, created_at)` with both keys cascading (`api/migrations/0001_init.up.sql:29-34`). `POST`/`DELETE /api/favorites/{id}` (`api/internal/api/server.go:361-362`, handlers `api/internal/api/favorites.go:14-51`). No admin check; a kid gets 404 for an app off its list. `GET /api/services` sets `favorite` for the viewer (`api/internal/api/services.go:101`, `:131`). |
| Where favorites show today | Two places. The launcher's empty-query "Favorites" section (`CommandLauncher.tsx:56-66`). The ranker uses a favorite to break ties (`src/lib/ranker.ts:108-110`). On the grid, a starred tile shows a small ★ (`AppGrid.tsx`). It stays in its own box. Nothing is pinned. |
| The ★ is a control only while arranging | True since v29 (`specs/v29-favorite-star-arrange-only.md`). While arranging it is a `<button data-testid="tile-favorite" aria-pressed>`. Otherwise a starred tile shows an inert `role="img"` ★. Adults arrange from the Gear. Kids get a "Pick favorites" button instead (`src/app/AppHeader.tsx`). The toggle is optimistic and rolls back on failure, with no message. |
| A pinned Favorites section was the plan once | True. v4 Q3 chose "show in both": the app stays in its box and also sits in a pinned Favorites row (`specs/DECISIONS.md:169-171`). v5 Q2 kept that row always open, never folded (`DECISIONS.md:111-115`). The kid UX drew a "★ Favorites" row at the top of the kid board (`specs/ux/kid-accounts-ux.md:126-150`). The App Grid rewrite dropped the row, and nothing put it back. So #717 restores an old decision. |
| The order you see | `GET /api/services` sorts by your own saved order, then by name (`ListServices`, `api/internal/storage/storage.go:403-414`). Admins set it by dragging tiles (`PUT /api/layout`). Boxes go in the household's box order, and each box keeps the list's order (`boxesFromData`, `src/grid/appGridLayout.ts`). Uncategorized comes last. |
| A poll doesn't change favorites | True. `mergeStatuses` copies status, checks, widget and latency, not `favorite` (SPEC-health-triage §5). A star set on another device shows after a reload. |
| Synthetic boxes | Uncategorized has `id: ''`. It can't fold, be managed or be dragged, because each of those checks `b.id !== ''`. A second synthetic box needs its own id and one shared test for "is this a real box" (§4.1). |
| Folds are saved only for real boxes | True. `PUT /api/me/collapsed-categories` drops ids that aren't a live category (`api/internal/api/collapse.go:44-48`). A Favorites fold could not be saved. |
| Tile lookups take the first match | `findTileWrap` returns the first `.app-grid-tool-wrap[data-service-id]` in the grid (`src/lib/focusKeep.ts:9-12`). Health locate, focus recovery and the remove-app focus plan all use it. A copy of the tile in a Favorites box at the top would win every time. So copies must not match (§4.1). |
| The box chevron's slot | `.app-grid-box-chevron` is 24×24 with `margin: 0 -4px 0 -6px`, and 44×44 with `margin: -10px -8px -10px -16px` on a coarse pointer or Large density (`src/index.css:3213-3239`). The Favorites box has no chevron, so its ★ takes this slot (§4.1, Kare 1.1). |
| The tile ★ colour | `.app-grid-tool-fav.is-favorite` is `#f59e0b` in light (`src/index.css:3854-3857`): 2.15:1 on white, below the 3:1 floor (#822). Dark is `#fbbf24` (`:3880`), 9.89:1. |
| Backups | Favorites travel, for adults and kids, by app slug (`api/internal/transfer/backup.go:128-145`; restore adds them, `api/internal/transfer/plan.go:871-996`). |
| Demo | `HOMEPAD_DEMO` runs one shared admin account (SPEC-demo-mode). Its favorites are server state, so every visitor shares them until the next reset or cold start. The demo seed sets no favorites (`api/internal/storage/seed_demo.go`). |
| Kids | Kids use the same `AppGrid` with `isKid` (`App.tsx`). The kid UX kept favorites (`kid-accounts-ux.md:126-130`). |
| Budgets | Entry CSS is close to its cap: 20,350 of 20,500 B gzip after 18.10.0 (`tests/infra/bundle-budget.test.ts`). Removing the row's CSS frees room for the box's few new rules. |

### 2.2 What #717 adds, reuses, changes, keeps and removes

| | |
|---|---|
| **Adds** | A Favorites box at the top of the grid (§4.1). An "Only you see this" line on it while an admin arranges (§4.2). An announcement when you star or unstar, and a message when the save fails (§4.3). |
| **Reuses** | The `favorite` flag, its API and its table, unchanged. The ★ and the v29 rule that it is a control only while arranging. The box card, header, count, status bar and "N down" badge (SPEC-group-header-collapse). The pane-fill layout rules. The skeleton shape cache, which holds the new box's space with no new field. |
| **Changes** | `findTileWrap` skips Favorites copies (§4.1). The light-mode favorited ★ becomes `#ab6401` (#822, §4.1). The skeleton shape drops its `recent` flag (§4.6). |
| **Keeps** | Each app stays in its own box too ("show in both", v4 Q3). The launcher's Favorites section. Backups and their format. The shared catalog, box order and box widths. Health triage's chips, locate and filter. |
| **Removes** | The Recently opened row, `src/lib/recentlyOpened.ts`, its CSS and tests, and the `homepad.recentlyOpened` and `homepad.openLog` keys (§4.5). |

## 3. Scope

### In scope

- The Favorites box: what is in it, its order, where it sits, how it looks and how it behaves in each mode.
- Kare's sign-off changes 1.1–1.4 and 2.1–2.5 (§14), and #822.
- Removing the Recently opened row, its code and its stored key.
- Announcements, error message, focus and layout-shift rules for the box.

### Not in scope

- **A ⌘K "Recent" section.** That is #721, and it can come later if it's wanted. It would need its own store, since this spec removes the old one.
- **Saved views** (#726 item 1). The Favorites box is the first personal box. Views can reuse the pattern later.
- **Dragging tiles inside the Favorites box**, or a separate favorites order. Non-admin tile drag is still v29 §3.3.
- **Folding or hiding the Favorites box** (OQ-10).
- **⌘K honouring an app's click action.** A separate bug to file.
- Any API, migration, backup format or setting.

## 4. Design

### 4.1 The Favorites box

**What is in it.** Every app in the served list with `favorite === true`. For a kid that list is already only its own apps.

**Order** (OQ-3). The order you see them on the page: by box order, then the order inside each box, with Uncategorized last. So the box reads like a short copy of the grid. No new data.

**Where it sits.** First in the grid, before every category box. Above it, as today: the widgets.

**Shown only when it has apps.** No favorites, no box. Never an empty Favorites box. On an empty dashboard there is no box.

**What it looks like.** A normal box card:

- Title "Favorites" (OQ-2), with a ★ before it that is hidden from screen readers. The heading's name stays "Favorites".
- The header count, status bar and "N down" badge, as on every box (SPEC-group-header-collapse).
- No chevron. It never folds (OQ-10).
- No grip, width selector, rename, delete or empty-box button, for anyone.
- Tiles are the same tiles: icon, name, status, widget line, uptime, click action.

**The title ★** (Kare 1.1–1.4):

1. **It sits in the chevron's slot.** The ★ gets the same box the chevron has: 24×24 with `margin: 0 -4px 0 -6px` on a fine pointer, and 44×44 with `margin: -10px -8px -10px -16px` on a coarse pointer or Large density. So "Favorites" starts at exactly the same x as every category title (Δ 0px; 56px at 390 and 64px at 1440 in Kare's mock).
2. **One star, one colour.** It is painted with the same value as the tile's favorited ★: **`#ab6401`** in light (v2 `--warning`; 4.61:1 on white, 4.38:1 on `--background`) and **`#fbbf24`** in dark (9.89:1). The tile ★ changes to the same light value in this build (#822), so the two match from day one.
3. **Size.** An 18×18 glyph next to the 16px/700 title. It must not be taller than the title line: the header height stays as the skeleton holds it (§4.6).
4. **It is not a control.** No hover background, `cursor: default`, `pointer-events: none` and no `::before` hit area, the same as the inert tile indicator (`.is-indicator`, v29 §3.2). The ★ controls live on the copies, while arranging.

**How wide** (OQ-4). Like Uncategorized: half the row as its floor (`DEFAULT_WIDTH`, span 6), growing to fit its apps by the pane-fill rules. It shares the first row with the next box when they fit.

| Width | What you see |
|---|---|
| Phone (640px and below) | Every box is full width. Favorites is the first box, two tiles per row. |
| 1024–1439px | Starts at half the row. Grows to fit its apps. The next box joins its row if there is room. |
| 1440px and wider | The same, with more tiles per row. At 1671px and wider, a row that can't grow is centred, as today. |

**How it is built.** A `Box` gets an optional `kind: 'favorites'` and the id `__favorites__` (the name v5 Q2 used). It goes in the box list ahead of the category boxes, so the layout and the skeleton see it. One helper, `isCategoryBox(b)`, answers "is this a real box" (`b.id !== ''` and no `kind`). `foldable`, `canManage`, `sortableBoxes` and the empty-box button all use it. A test renders the Favorites box in every mode and checks none of those controls appear and no catalog write is sent (AC-005), so a later check that forgets the helper fails.

**Copies don't steal lookups.** A tile in the Favorites box carries `data-favorite-copy`. `findTileWrap` and `closestTileWrap` skip it. So health locate, focus recovery, the remove-app focus plan and the Library's focus return always find the tile in its own box. The box itself has `data-testid="favorites-box"` and no `data-box-id`, so code and tests that count or find category boxes are not affected.

### 4.2 Modes

| Mode | Favorites box |
|---|---|
| Normal | Shows (if any favorites). Copies have the inert ★. |
| Arranging, member | Shows. Copies have the ★ control (§4.3). |
| Arranging, admin | Shows, before the sortable boxes and outside the drag area. Copies have the ★ control, no grip and no pencil. Shows "Only you see this" (below). |
| "Pick favorites", kid | Shows. Copies have the ★ control. |
| "Show only these" on | **Hidden**, so a down app shows once, in its own box. |
| Loading | Its space is held by the skeleton (§4.6). |
| Empty dashboard | None. |

**"Only you see this"** (Kare 2.1–2.5). The arrange banner says "Editing the shared catalog — changes affect all users". The Favorites box is the one box that is not shared, so it says so:

1. **When:** only while `isAdmin && editMode`, the same condition as `edit-mode-banner`. Not for a member arranging and not for a kid in "Pick favorites": neither sees the shared-catalog banner.
2. **Copy:** `Only you see this`, exactly. Sentence case, no full stop, no icon.
3. **Where:** on its own line under the title row, not in the header row. The text starts at the title's x: **Δ 0 to the title** is the rule. The indent is the ★ slot's laid-out width plus the 8px gap. Kare's note gives 32px / 40px (fine / coarse), counting the slot's full 24px / 44px box; with the slot's negative margins the laid-out indent is 22px on a fine pointer and 28px on a coarse pointer or Large density. The build uses whichever gives Δ 0, and the gate measures it. **4px** below the title row.
4. **Type and contrast:** 14px/20px, regular weight. Light: **`#475569`** (the `.app-grid-box-count` colour, ≥7:1). Dark: `--v-muted` (5.33–5.71:1).
5. **Markup:** a `<p id="favorites-only-you">`, and the box `<section>` has `aria-describedby="favorites-only-you"` while it shows. Not `role="status"`. It adds 24px only after the admin presses Edit, and the shape isn't written while arranging (§4.6), so there is no load shift.

While arranging, category headers gain a grip and their titles move right; the Favorites title doesn't. That is correct: the box that can't be dragged is the one with no grip.

### 4.3 Starring and unstarring

The ★ stays as v29 made it: a control only while arranging.

- **Star an app:** the Favorites box appears (or gains the app) at once, before the save answers.
- **Unstar:** the app leaves the box at once. The last one gone, the box goes.
- **The ★ on a copy works too.** Unstarring from the Favorites box is the quickest way to tidy it.
- **Announce it.** The grid's live region (`app-grid-announce`) says "Sonarr added to Favorites." or "Sonarr removed from Favorites." The box is at the top, so the change is often off screen.
- **If the save fails**, the change rolls back, as today, and a toast says "Couldn't save your favorite. Try again." (OQ-12). Today the rollback is silent.

**Focus.**

- Unstar from the app's own tile: focus stays on that ★. The tile doesn't move.
- Unstar from a copy: the copy goes. Focus moves to the next copy's ★, else the one before. If the box is gone, it moves to the ★ on the app's own tile. Never to `<body>`.
- Star or unstar never scrolls the page.

### 4.4 Health triage

- "Show only these" hides the Favorites box (§4.2), so each down app shows once.
- Health locate scrolls to the app's own tile, never the copy (§4.1). A folded box opens first, as today.
- Health chips count apps, not tiles. Nothing changes there.
- The Favorites box header's "N down" badge counts its own apps, like every box.

### 4.5 Removing Recently opened

- **The row is gone** in every mode, for every role. Nothing above the grid but the widgets.
- **The code is gone:** `src/lib/recentlyOpened.ts` and its test, `RecentlyOpenedRow`, `recentMounted`, the skeleton's row, `recordOpened` on a tile press, the `recent` focus spot in `focusKeep.ts`, the shape's `recent` flag, the row's CSS (`.recently-opened-*`) and `recently-opened.test.tsx`. Tests elsewhere lose only their row cases. `tests/infra/retired-css.test.ts` adds the removed selectors so they stay removed.
- **A tile press stores nothing.** No open is recorded anywhere on the device.
- **Upgrade.** Once per page load, at start-up, the web app removes `homepad.recentlyOpened` and the dead `homepad.openLog`. After the first load of 18.12.0 the keys are gone, so later loads remove nothing. A storage call that throws is ignored. Nothing is adopted or moved.
- **No sign-out change.** Sign-out still clears the skeleton shape as today. There is no recents list left to clear.

### 4.6 Loading and layout shift (#745)

Nothing may move on a normal load.

- **The Favorites box is a box in the skeleton shape.** Its width and app count go in the shape like any other box (`shapeOf`). The skeleton draws it first, at the right height, with the title ★ in its slot.
- **The shape drops its `recent` flag.** New entries don't write it. An old entry that still has it is read as before (same version, the flag is ignored), and the skeleton never draws a Recently opened row. So the first load after upgrade doesn't draw a row that then vanishes.
- **The shape is not written while arranging or filtered**, as today. Starring in arrange mode changes the shape. It is written once you press Done.
- **The first load after upgrading** draws an old shape with no Favorites box. A person with favorites sees the page move once. The next load matches.
- **Starring and unstarring move the page.** That is your own action, not a load jump.
- No spinner, no empty box and no placeholder text.

### 4.7 Accessibility

- The Favorites box is a `<section>` named by its "Favorites" heading, like every box. The ★ before the title is `aria-hidden`.
- While an admin arranges, the section is described by "Only you see this" (§4.2).
- Copies have the same names as the tiles ("Sonarr"). The section name tells a screen-reader user where they are.
- Two ★ controls for one app (copy and tile) do the same thing and have the same name ("Unpin Sonarr from favorites"). That is fine: same name, same action.
- The favorited ★ meets 3:1 in both themes (#822).
- Every target is at least 44×44px, as today. jest-axe finds nothing new.
- Tab order is page order: widgets, Favorites, then the boxes.

### 4.8 Kids

- **Favorites box: yes.** It is what the kid UX drew. A kid stars from "Pick favorites".
- No "Only you see this" for a kid (§4.2).
- A kid's favorites are only its own apps. An app taken off the kid's list leaves the box on the next poll, as it leaves the grid.

### 4.9 Demo mode

- The web app doesn't know it is a demo. Nothing special is built.
- The demo has one shared account. A visitor who stars an app changes the Favorites box for every visitor, until the next reset or cold start. That is the same as any edit on the demo (SPEC-demo-mode §6.4 accepts it).
- The demo seed has no favorites, so a new visitor sees no Favorites box. OQ-13 seeds a few, in a separate small API PR.

### 4.10 Backups and restore

- **Favorites already travel.** No change to the file, `schemaVersion` or restore.
- After a restore or import, the grid remounts and the Favorites box is worked out again from the restored stars.

## 5. User stories

- **US-1.** As a member, I star my four daily apps and they sit at the top of the dashboard.
- **US-2.** As an admin arranging, I can tell that starring changes only my own dashboard.
- **US-3.** As a kid, my starred apps are at the top of my board, and nothing else changed.
- **US-4.** As an admin during an outage, "Show only these" shows each broken app once.
- **US-5.** As a screen-reader user, I hear when an app is added to or removed from Favorites.

## 6. UI states

| State | Favorites box |
|---|---|
| No favorites | None |
| Favorites | First box |
| Loading, cached shape has it | Skeleton box |
| Arranging, admin | Shows, ★ controls on copies, "Only you see this" |
| Arranging, member | Shows, ★ controls on copies |
| Filter on | Hidden |
| Kid | Shows |
| Save failed | Rolls back, toast |

No state draws a Recently opened row.

## 7. Acceptance criteria

### Favorites box

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | When the served list has at least one app with `favorite: true`, a box titled "Favorites" (`data-testid="favorites-box"`) is the first box in `app-grid`. With none, there is no such box. | Must |
| AC-002 | It holds exactly the favorite apps, in page order: box order, then order inside the box, Uncategorized last. | Must |
| AC-003 | Each app also stays in its own box. | Must |
| AC-004 | Its floor is span 6. Its width follows the pane-fill rules like any box. At 640px and below it is full width. | Must |
| AC-005 | In every mode and for every role, the Favorites box has no chevron, grip, width selector, rename, delete or empty-box button. Its copies have no pencil and no tile grip. Nothing done in it sends `PUT /api/categories/order`, `PATCH /api/categories/{id}`, `PUT /api/me/collapsed-categories` or `PUT /api/layout`. | Must |
| AC-006 | Copies carry `data-favorite-copy`. `findTileWrap` and `closestTileWrap` never return one. The box has no `data-box-id`. | Must |
| AC-007 | It shows while arranging (both roles) and in "Pick favorites". It is hidden while "Show only these" is on. | Must |

### Starring

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-008 | Starring an app adds it to the Favorites box (creating the box if needed) in the same render, before the save answers. Unstarring removes it; the last one removes the box. | Must |
| AC-009 | The ★ on a copy toggles the same favorite as the ★ on the tile. | Must |
| AC-010 | `app-grid-announce` says "{name} added to Favorites." or "{name} removed from Favorites." on each toggle. | Must |
| AC-011 | A failed save rolls back and shows "Couldn't save your favorite. Try again." | Should |
| AC-012 | Unstarring from a copy moves focus to the next copy's ★, else the one before, else the ★ on the app's own tile. Focus never lands on `<body>`. | Must |

### Title ★ and "Only you see this" (Kare 1.x, 2.x, #822)

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-013 | The title ★ (`data-testid="favorites-box-star"`, `aria-hidden="true"`) sits where a chevron sits: 24×24 with margins `0 -4px 0 -6px` on a fine pointer; 44×44 with `-10px -8px -10px -16px` on a coarse pointer or Large density. The "Favorites" title's left x equals a category title's left x (Δ 0px) at 390 and 1440. The heading's accessible name is "Favorites". | Must |
| AC-014 | The title ★ and the tile's favorited ★ have the same computed colour: `#ab6401` in light, `#fbbf24` in dark. The light tile ★ is at least 3:1 on white. | Must |
| AC-015 | The ★ glyph is 18×18 and the box header is no taller than a category box header. The ★ has `cursor: default`, `pointer-events: none`, no hover background and no `::before` hit area. | Must |
| AC-016 | "Only you see this" (`<p id="favorites-only-you">`) shows only while an admin arranges; not for a member arranging, a kid picking, or anyone not arranging. While it shows, the section has `aria-describedby="favorites-only-you"`; otherwise it has no `aria-describedby`. It is not `role="status"`. | Must |
| AC-017 | The line sits on its own row 4px below the title row, its text's left x equals the title's left x (Δ 0px) at fine and coarse pointers, in 14px/20px regular, coloured `#475569` in light and `--v-muted` in dark. | Must |

### Recently opened removed

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-018 | No Recently opened row is drawn in any mode or role, and the skeleton draws none. `src/lib/recentlyOpened.ts` is deleted, no source references it, and no `.recently-opened` CSS is left (`retired-css.test.ts`). | Must |
| AC-019 | A tile press writes nothing to `localStorage`. | Must |
| AC-020 | On start-up the web app removes `homepad.recentlyOpened` and `homepad.openLog`. A storage call that throws breaks nothing. | Must |

### Loading and layout

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-021 | With a warm cache, the summed `layout-shift` from first paint to loaded is under 0.01 with a Favorites box, for admin, member and kid, at 390, 1024, 1440 and 1920px. | Must |
| AC-022 | The skeleton shape includes the Favorites box as a normal box. It is not written while arranging or filtered. New entries have no `recent` field; an old entry with `recent` still reads. | Must |
| AC-023 | No horizontal page scroll at 390, 1024, 1280, 1440 and 1920px, with 1, 4 and 12 favorites and 40-character names. | Must |

### Health, backups, demo

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-024 | Health locate on a favorite app focuses and marks the tile in its own box, not the copy. | Must |
| AC-025 | No backup or restore change: the transfer tests pass untouched. After a restore, the Favorites box matches the restored favorites. | Must |

### Gates

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-026 | No API change: `go test ./...` and `routes_test.go` pass untouched. No migration. | Must |
| AC-027 | Entry budgets are not raised and pass. The CSP is unchanged. | Must |
| AC-028 | Existing tests stay green. Tests that find a tile or ★ by test id may need scoping to the app's own box; none may lose an assertion except the removed row's. | Must |
| AC-029 | jest-axe finds no violations in each §6 state. | Must |

## 8. Test cases

Each test fails before its change.

| TC | Covers | Test | Where | Kind |
|---|---|---|---|---|
| TC-001 | AC-001, AC-002, AC-003 | Three boxes, favorites in boxes 3 and 1 and Uncategorized: the Favorites box is first, in page order; each app still in its own box. No favorites: no box. | `src/grid/app-grid-favorites.test.tsx` (new) | Unit |
| TC-002 | AC-005 | Render as admin arranging, member arranging, kid picking, normal, filtered: no forbidden control in `favorites-box`; spy on `fetch` and assert no catalog, fold or layout write. | `app-grid-favorites.test.tsx` | Unit |
| TC-003 | AC-006, AC-024 | A favorite app: `findTileWrap` returns the tile in its own box. A health locate press marks that tile, not the copy. | `src/lib/focusKeep.test.ts`; `app-grid-locate.test.tsx` | Unit |
| TC-004 | AC-007 | Filter on: no `favorites-box`. Arranging: present. | `app-grid-favorites.test.tsx` | Unit |
| TC-005 | AC-008, AC-009, AC-010 | Star from a tile: box appears before `setFavorite` resolves; announcement text. Unstar from the copy: copy and tile ★ both off. | `app-grid-favorites.test.tsx` | Unit |
| TC-006 | AC-011 | `setFavorite` resolves false: rolled back, toast text. | `app-grid-favorites.test.tsx` | Unit |
| TC-007 | AC-012 | Focus on a copy's ★, unstar: focus on the next copy's ★; last copy: focus on the tile's ★. | `app-grid-favorites.test.tsx` | Unit |
| TC-008 | AC-013, AC-014, AC-015, AC-017 | Title ★ and title x against a category title at 390 and 1440, fine and coarse; ★ and tile ★ colours in both themes; header height; "Only you see this" x, gap and type. | `tests/browser-gate/favorites-box.spec.ts` (new); CSS source contract in `tests/infra/` | Gate, unit |
| TC-009 | AC-016 | Admin arranging: the line and `aria-describedby`; member arranging, kid picking, normal: neither. | `app-grid-favorites.test.tsx` | Unit |
| TC-010 | AC-018, AC-019 | No row in any mode; a tile press leaves `localStorage` unchanged; retired selectors absent from CSS. | `app-grid-favorites.test.tsx`; `tests/infra/retired-css.test.ts` | Unit |
| TC-011 | AC-020 | Both keys set: after start-up both are gone; a throwing `removeItem` doesn't break the load. | `src/lib/legacyKeys.test.ts` (new) | Unit |
| TC-012 | AC-021, AC-022 | Extend the warm-cache CLS matrix with a fleet that has favorites, per role and width. Arranging then Done writes the shape once. Old shape with `recent: true` reads. | `tests/browser-gate/app-grid-skeleton.spec.ts`; `src/grid/gridShapeCache.test.ts` | Gate, unit |
| TC-013 | AC-004, AC-023 | Box first, floor span 6, full width at 390; no horizontal scroll across the width × count × long-name matrix. | `tests/browser-gate/favorites-box.spec.ts` | Gate |
| TC-014 | AC-025 | After an import remount, the box holds the restored favorites. | `app-grid-favorites.test.tsx` (the box is derived from the served list) | Unit |
| TC-015 | AC-029 | jest-axe in each §6 state. | `app-grid-favorites.test.tsx` | Unit |
| TC-016 | AC-026, AC-027, AC-028 | `go test ./...` untouched; `bundle-budget.test.ts` and `frame-headers.test.ts` unchanged; named suites green. | as named | Unit, gate |

Gates: `npm run lint`, `npm run build`, `npx vitest run`, `npm run test:gate`, `npm run test:e2e`.

## 9. File plan

| File | Change |
|---|---|
| `src/grid/appGridLayout.ts` | `Box.kind?: 'favorites'`; `FAVORITES_BOX_ID`; `favoritesBox(boxes)` (page order); `isCategoryBox(b)`. |
| `src/grid/AppGrid.tsx` | Put the Favorites box first (outside the drag area while editing); use `isCategoryBox` everywhere `b.id !== ''` is checked; hide it under `attentionOnly`; copies get `data-favorite-copy`, no pencil or grip; title ★; "Only you see this"; star announcements, error toast, focus after unstar. Remove `RecentlyOpenedRow`, `recentMounted`, the skeleton row and `recordOpened`. |
| `src/lib/focusKeep.ts` | `TILE_WRAP` skips `[data-favorite-copy]`. Remove the `recent` focus spot. |
| `src/lib/recentlyOpened.ts` | Deleted, with its test. |
| `src/lib/legacyKeys.ts` | New: removes `homepad.recentlyOpened` and `homepad.openLog` once at start-up. |
| `src/grid/gridShapeCache.ts` | Drop the `recent` flag; still read old entries. |
| `src/index.css` | The title ★ and "Only you see this"; tile ★ `#ab6401` in light (#822); remove `.recently-opened-*`. |
| Tests | As §8. |
| `CHANGELOG.md` | In the release PR. |

**One build PR.** Web only, no API, no migration. If OQ-13 is yes, the demo seed is a second, small API PR. It doesn't block the web PR.

## 10. Risks

- **Two copies of an app on the page.** Some code may assume one tile per app. `findTileWrap` is the known one and is fixed (§4.1). AC-006 and TC-003 guard it. Tests that use `getByTestId` on a starred tile may need scoping (AC-028).
- **A second synthetic box.** Every "is this a real box" check must use `isCategoryBox`. TC-002 checks every mode, so a missed one fails a test, not production.
- **Shared demo favorites.** One visitor's stars show to the next. Bounded by resets and cold starts, like every demo edit.
- **People who used Recently opened lose it.** By decision (Caleb, 2026-11-30). Favorites are the replacement; a ⌘K "Recent" section can come under #721 if it's missed.
- **Budget.** Entry CSS has little room. Removing the row's CSS frees more than the box adds. The gate fails if it doesn't fit.

## 11. What this changes in other specs

- **cap3-recently-opened:** retired. The row is removed in 18.12.0. Note it in cap3's status when this ships.
- **kid-accounts UX §5:** kids keep favorites and gain the Favorites row it drew; Recently Opened is gone for everyone.
- **DECISIONS.md v4 Q3 and v5 Q2:** built again: "show in both", never folded.
- **SPEC-dashboard-empty-loading:** the shape gains a box and loses its `recent` flag; same version.
- **SPEC-health-triage §4.4:** the filter hides the Favorites box too.

## 12. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-30 | 0.1.0 | Claude | First draft from #717, its review comment, and the code at `8a8b635`. |
| 2026-11-30 | 0.2.0 | Claude | Caleb approved all 13 §13 answers. |
| 2026-11-30 | 0.3.0 | Claude | Caleb: Recently opened is removed from the dashboard, not moved to per person. Recents store, ⌘K recording, sign-out clearing and the kids rule dropped; OQ-6, 7, 8, 9 and 11 moot; old key removed once on upgrade. Kare's sign-off changes 1.1–1.4 and 2.1–2.5 folded in (§4.1, §4.2, AC-013–AC-017); 3.x moot. #822's light ★ colour folded in. |

## 13. Open questions

Resolved 2026-11-30: Caleb approved every recommended answer below as written. Later the same day he removed the Recently opened row, which makes OQ-6, OQ-7, OQ-8, OQ-9 and OQ-11 moot. The other answers stand.

| # | Question | Recommended answer |
|---|---|---|
| OQ-1 | A Favorites box at the top, or an "All / Favorites" switch? | **A box.** The #717 review prefers it. It makes the star do something you can see, and it is what v4 Q3 chose ("show in both"). A switch hides the rest of the grid. |
| OQ-2 | Call it "Favorites" or "Pinned"? | **Favorites.** The ★'s label, the ⌘K section and the kid's "Pick favorites" all say favorites. A second word for the same thing confuses. |
| OQ-3 | Order in the box: as on the page, or the order you starred them? | **As on the page.** No new data. Star order would need `created_at` sent from the API. |
| OQ-4 | How wide is the box? | **Half the row as a floor, growing to fit**, like Uncategorized. Full width leaves a big gap with a few favorites (#206). |
| OQ-5 | Show the box while arranging? | **Yes.** That is when you star, so you see the effect at once. Copies get the ★ so you can tidy from the box. |
| OQ-6 | Should Recently opened leave out apps in Favorites? | **Moot** (0.3.0): the row was dropped. |
| OQ-7 | Keep the cap at 8, or 6 as #717 says? | **Moot** (0.3.0): the row was dropped. |
| OQ-8 | Store a time with each open, as #717 asks? | **Moot** (0.3.0): the row was dropped. |
| OQ-9 | Recently opened for kids? | **Moot** (0.3.0): the row was dropped for everyone. |
| OQ-10 | Fold or hide the Favorites box? | **No.** The fold API can't save it (`collapse.go:44-48`), and v5 Q2 kept it always open. Unstarring is the way to shrink it. A hide switch can come later as a hidden-widgets key, with no migration. |
| OQ-11 | On upgrade, keep the old per-browser recents list? | **Moot** (0.3.0): the row was dropped. The old key is removed once instead (§4.5). |
| OQ-12 | Say so when a star fails to save? | **Yes, a toast.** The change is now visible at the top, so a silent rollback looks like a bug. |
| OQ-13 | Seed a few favorites on the demo board? | **Yes, four**, in a small separate API PR. Otherwise a demo visitor never sees the box. The 6-hour reset re-seeds them. |

## 14. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Approved 2026-11-30 — all §13 answers as recommended; Recently opened removed (0.3.0) |
| Design | Kare | **Given with changes**, 2026-11-30 (#717, comment 21515 ("SIGN-OFF WITH CHANGES")). 1.1–1.4 and 2.1–2.5 are folded into §4.1, §4.2 and AC-013–AC-017. 3.1–3.3 (Recently opened) are moot. Kare re-measures 1.1, 1.2, 2.3 and 2.4 on the build PR at 390, 1024 and 1440, both themes, before the built-UI GO. |
| Implementation | Claude | Not started |
