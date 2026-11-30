# Spec: Favorites and Recently opened on the dashboard

**Spec ID:** SPEC-favorites-recents
**Version:** 0.2.0
**Created:** 2026-11-30
**Author:** Claude (Caleb asked for the spec #717 needs first)
**Status:** Approved (Caleb, 2026-11-30: all 13 answers in §13 as recommended). Kare's design sign-off (§14) is open.
**Repo:** `Code/homepad` (web app only; no API change, no migration)
**Issues:** #717 (a personal Favorites and Recents layer on the dashboard). Related: #240 (the ★ restored as a control), #206 (the old Recently Opened shape), #721 (⌘K "Recent" section, builds on §4.6), #726 item 1 (saved views, can reuse §4.1 later).
**Target version:** 18.12.0 (minor: additive UI, no API or data change)
**Milestone:** none yet

---

## 1. Overview

Each person can star apps. The star is saved on the server, per person. But today the only place a star shows up is the ⌘K launcher's "Favorites" section. On the dashboard, a starred app looks almost the same as any other.

This spec adds one thing and fixes another:

1. **A Favorites box.** The first box on the grid holds the apps you starred, in the order you see them on the page. It is yours only. It shows only when you have at least one favorite. It never changes the shared catalog.
2. **Recently opened, done properly.** The row already exists (cap3, 16.5.0). This spec keeps it, makes it per person, clears it on sign-out, counts opens from ⌘K too, and leaves out apps that are already in Favorites.

No new API, no migration and no new setting.

## 2. What exists today, and how #717 builds on it

Caleb asked for this first. In short: **the data for both already exists. #717 is mostly about where it shows.**

- **Favorites** are server-side, per person, and already in backups. #717 adds no data. It adds one new place they show: a box at the top of the grid.
- **Recently opened** is already on the dashboard, above the grid. It is not new, and #717 does not build a second one. #717 fixes who it belongs to (today it is per browser, not per person), adds ⌘K opens, and stops it repeating apps that are in Favorites.

### 2.1 Checked against the code

Checked at `8a8b635` (gitea/main, 18.11.0, 2026-11-30).

| Claim | What the code says |
|---|---|
| **#717: "Recently opened" was dropped with the Catalog; only retired CSS is left (`src/index.css:2675`)** | **Not true.** cap3 rebuilt it on the App Grid and it shipped in 16.5.0 (`specs/cap3-recently-opened.md` §8). It is live: `RecentlyOpenedRow` (`src/grid/AppGrid.tsx:1914-1982`), mounted above the grid (`:948-950`), with live CSS (`src/index.css:330-433`). What #717 saw was the retired v14 rail (`.recently-opened-rail`, `-chips`, `-chip`). #736 deleted that CSS in 18.7.0, and `tests/infra/retired-css.test.ts:24-26` keeps it deleted. `index.css:2675` is now account-list CSS. |
| #717: the old key was `homepad.openLog` | That was v14's usage-priority log. It went with the Catalog in #412 (`6bfb171`). Nothing reads it. The live key is `homepad.recentlyOpened` (`src/lib/recentlyOpened.ts:12`). |
| How a recent open is stored | A list of service ids, newest first, at most 8 (`RECENT_MAX`, `recentlyOpened.ts:14`). `recordOpened` moves an id to the front and drops duplicates (`:47-52`). Ids no longer in the list are dropped when drawn (`resolveRecent`, `:65-68`). A `homepad:opened` window event tells the row to re-read (`:13`, `:38-44`, `:72-80`). No timestamps. |
| What records an open | A tile press, for every click action: new tab, same tab and the in-app overlay (`AppGrid.tsx:2049-2063`). A press in the row itself (`:1939-1951`). **Not ⌘K.** A launcher result is a plain `<a target="_blank">` with no handler (`src/launcher/CommandLauncher.tsx:349-362`); Enter clicks that anchor (`:167-173`). cap3 §5 left the launcher out of scope. |
| The row is per browser, not per person | True. The key has no user id. Sign-out clears the grid's skeleton shape (`src/app/App.tsx:136-142`, `:466-479`) but not this list. So on a shared browser the next adult sees the last adult's recent apps. A kid sees only the ones on its own list, because `resolveRecent` checks against the kid's served apps. |
| When the row shows | Not while loading, not in an admin's arrange mode, not while "Show only these" is on, not on an empty dashboard (`recentMounted`, `AppGrid.tsx:418`). A member or kid who is arranging still sees it. It hides itself when nothing resolves (`:1926-1931`). It has a Clear button (`:1972-1979`). |
| The row's space is held while loading | True. The skeleton shape has a `recent` flag (`src/grid/gridShapeCache.ts:9-15`). The skeleton draws a row of the same height when it is set (`AppGrid.tsx:1110-1121`). The shape is per user and removed on sign-out (`gridShapeCache.ts:53-69`, `:137-144`). |
| Favorites are per person, on the server | True. Table `favorites (user_id, service_id, created_at)` with both keys cascading (`api/migrations/0001_init.up.sql:29-34`). `POST`/`DELETE /api/favorites/{id}` (`api/internal/api/server.go:361-362`, handlers `api/internal/api/favorites.go:14-51`). No admin check; a kid gets 404 for an app off its list. `GET /api/services` sets `favorite` for the viewer (`api/internal/api/services.go:101`, `:131`). |
| Where favorites show today | Two places. The launcher's empty-query "Favorites" section (`CommandLauncher.tsx:56-66`). The ranker uses a favorite to break ties (`src/lib/ranker.ts:108-110`). On the grid, a starred tile shows a small ★ (`AppGrid.tsx:2192-2205`). It stays in its own box. Nothing is pinned. |
| The ★ is a control only while arranging | True since v29 (`specs/v29-favorite-star-arrange-only.md`). While arranging it is a `<button data-testid="tile-favorite" aria-pressed>` (`AppGrid.tsx:2178-2191`). Otherwise a starred tile shows an inert `role="img"` ★ (`:2192-2205`). Adults arrange from the Gear. Kids get a "Pick favorites" button instead (`src/app/AppHeader.tsx:378-400`, `:469`). The toggle is optimistic and rolls back on failure, with no message (`AppGrid.tsx:754-770`). |
| A pinned Favorites section was the plan once | True. v4 Q3 chose "show in both": the app stays in its box and also sits in a pinned Favorites row (`specs/DECISIONS.md:169-171`). v5 Q2 kept that row always open, never folded (`DECISIONS.md:111-115`). The 2026-06-11 note says starred tiles "still pin to the top section" (`:149-151`). The kid UX drew a "★ Favorites" row at the top of the kid board (`specs/ux/kid-accounts-ux.md:126-150`). The App Grid rewrite dropped the row, and nothing put it back. So #717 restores an old decision. It is not a new idea. |
| The order you see | `GET /api/services` sorts by your own saved order, then by name (`ListServices`, `api/internal/storage/storage.go:403-414`). Admins set it by dragging tiles (`PUT /api/layout`, `AppGrid.tsx:828-846`). Boxes go in the household's box order, and each box keeps the list's order (`boxesFromData`, `src/grid/appGridLayout.ts:119-144`). Uncategorized comes last. |
| A poll doesn't change favorites | True. `mergeStatuses` copies status, checks, widget and latency, not `favorite` (SPEC-health-triage §5). A star set on another device shows after a reload. |
| Synthetic boxes | Uncategorized has `id: ''`. It can't fold, be managed or be dragged, because each of those checks `b.id !== ''`: `foldable` (`AppGrid.tsx:426`), `sortableBoxes` and `uncatBox` (`:924-925`), `canManage` (`:1253`). A second synthetic box needs its own id and one shared test for "is this a real box" (§4.1). |
| Folds are saved only for real boxes | True. `PUT /api/me/collapsed-categories` drops ids that aren't a live category (`api/internal/api/collapse.go:44-48`). A Favorites fold could not be saved. |
| Tile lookups take the first match | `findTileWrap` returns the first `.app-grid-tool-wrap[data-service-id]` in the grid (`src/lib/focusKeep.ts:9-12`). Health locate, focus recovery and the remove-app focus plan all use it (`AppGrid.tsx:514`, `:566`, `:623`, `:733`). A copy of the tile in a Favorites box at the top would win every time. So copies must not match (§4.1). |
| Backups | Favorites travel, for adults and kids, by app slug (`api/internal/transfer/backup.go:128-145`; restore adds them, `api/internal/transfer/plan.go:871-996`). Recently opened is on the device only and never in a backup. A Replace restore makes new app rows with new ids (`api/internal/storage/transfer.go:384`, `:431`), so old recent ids stop resolving. |
| Demo | `HOMEPAD_DEMO` runs one shared admin account (SPEC-demo-mode). Its favorites are server state, so every visitor shares them until the next reset or cold start. The demo seed sets no favorites (`api/internal/storage/seed_demo.go`). Recently opened is per browser, so each visitor sees only their own. |
| Kids | Kids use the same `AppGrid` with `isKid` (`App.tsx:636-661`). The kid UX kept favorites and Recently Opened (`kid-accounts-ux.md:126-130`). The #717 review comment asks for no recording in the kid shell. |
| Budgets | Entry CSS is close to its cap: 20,350 of 20,500 B gzip after 18.10.0 (`tests/infra/bundle-budget.test.ts:160-170`). The Favorites box reuses the box CSS, so it should add almost nothing. |

### 2.2 What #717 adds, reuses, changes and keeps

| | |
|---|---|
| **Adds** | A Favorites box at the top of the grid (§4.1). Opens from ⌘K count as recent (§4.6). An announcement when you star or unstar, and a message when the save fails (§4.3). |
| **Reuses** | The `favorite` flag, its API and its table, unchanged. The ★ and the v29 rule that it is a control only while arranging. The box card, header, count, status bar and "N down" badge (SPEC-group-header-collapse). The pane-fill layout rules. The skeleton shape cache, which holds the new box's space with no new field. The Recently opened row, its look, its Clear button, its cap and its event. |
| **Changes** | Recently opened belongs to one person: the stored list carries the user id, and sign-out removes it (§4.5). It leaves out apps that are in the Favorites box (§4.6). Kids get no Recently opened (OQ-9). `findTileWrap` skips Favorites copies (§4.1). After Clear, focus stays on the page (§4.7). |
| **Keeps** | Each app stays in its own box too ("show in both", v4 Q3). The launcher's Favorites section. Backups and their format. The shared catalog, box order and box widths. Health triage's chips, locate and filter. Device-only storage for recents. |
| **Replaces** | Nothing. No feature goes away. The old `homepad.recentlyOpened` key is replaced by a per-person one (§4.5). |

## 3. Scope

### In scope

- The Favorites box: what is in it, its order, where it sits, how it behaves in each mode.
- Recently opened: a per-person store, cleared on sign-out; ⌘K opens recorded; apps in Favorites left out; no row for kids.
- Announcements, error message, focus and layout-shift rules for both.

### Not in scope

- **A ⌘K "Recent" section.** That is #721. It reads the store this spec defines (§4.6).
- **Saved views** (#726 item 1). The Favorites box is the first personal box. Views can reuse the pattern later.
- **Dragging tiles inside the Favorites box**, or a separate favorites order. Non-admin tile drag is still v29 §3.3.
- **Folding or hiding the Favorites box** (OQ-10).
- **Syncing recents across devices.** They stay on the device (cap3 §5).
- **⌘K honouring an app's click action.** A launcher result always opens a new tab (`CommandLauncher.tsx:358-360`), even for a same-tab or overlay app. That is a separate bug to file.
- Any API, migration, backup format or setting.

## 4. Design

### 4.1 The Favorites box

**What is in it.** Every app in the served list with `favorite === true`. For a kid that list is already only its own apps.

**Order** (OQ-3). The order you see them on the page: by box order, then the order inside each box, with Uncategorized last. So the box reads like a short copy of the grid. No new data.

**Where it sits.** First in the grid, before every category box. Above it, as today: the widgets, then the Recently opened row.

**Shown only when it has apps.** No favorites, no box. Never an empty Favorites box. On an empty dashboard there is no box.

**What it looks like.** A normal box card:

- Title "Favorites" (OQ-2), with a ★ before it that is hidden from screen readers.
- The header count, status bar and "N down" badge, as on every box (SPEC-group-header-collapse).
- No chevron. It never folds (OQ-10).
- No grip, width selector, rename, delete or empty-box button, for anyone.
- Tiles are the same tiles: icon, name, status, widget line, uptime, click action.

**How wide** (OQ-4). Like Uncategorized: half the row as its floor (`DEFAULT_WIDTH`, span 6), growing to fit its apps by the pane-fill rules. It shares the first row with the next box when they fit.

| Width | What you see |
|---|---|
| Phone (640px and below) | Every box is full width (`index.css:5147-5159`). Favorites is the first box, two tiles per row. |
| 1024–1439px | Starts at half the row. Grows to fit its apps. The next box joins its row if there is room. |
| 1440px and wider | The same, with more tiles per row. At 1671px and wider, a row that can't grow is centred, as today. |

**How it is built.** A `Box` gets an optional `kind: 'favorites'` and the id `__favorites__` (the name v5 Q2 used). It goes in the box list ahead of the category boxes, so the layout and the skeleton see it. One helper, `isCategoryBox(b)`, answers "is this a real box" (`b.id !== ''` and no `kind`). `foldable`, `canManage`, `sortableBoxes` and the empty-box button all use it. A test renders the Favorites box in every mode and checks none of those controls appear and no catalog write is sent (AC-005), so a later check that forgets the helper fails.

**Copies don't steal lookups.** A tile in the Favorites box carries `data-favorite-copy`. `findTileWrap` and `closestTileWrap` skip it. So health locate, focus recovery, the remove-app focus plan and the Library's focus return always find the tile in its own box. The box itself has `data-testid="favorites-box"` and no `data-box-id`, so code and tests that count or find category boxes are not affected.

### 4.2 Modes

| Mode | Favorites box | Recently opened |
|---|---|---|
| Normal | Shows (if any favorites). Copies have the inert ★. | Shows (if any, adults only). |
| Arranging, member | Shows. Copies have the ★ control (§4.3). | Shows, as today. |
| Arranging, admin | Shows, before the sortable boxes and outside the drag area. Copies have the ★ control, no grip and no pencil. | Hidden, as today. |
| "Pick favorites", kid | Shows. Copies have the ★ control. | None (kids). |
| "Show only these" on | **Hidden**, so a down app shows once, in its own box. | Hidden, as today. |
| Loading | Its space is held by the skeleton (§4.8). | As today. |
| Empty dashboard | None. | None, as today. |

The arrange banner says "Editing the shared catalog — changes affect all users". The Favorites box is not shared. Kare may want a small "Only you see this" line in its header while an admin arranges. That is a design call (§14), not a rule here.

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

### 4.5 The recents store

One entry per device, for one person, like the skeleton shape:

`homepad.recent` = `{ v: 1, user: "<id>", ids: ["<service id>", …] }`

- Newest first, no duplicates, at most 8 (OQ-7). No timestamps (OQ-8).
- **Whose list.** Home tells the store who is signed in (`setRecentOwner(user.id)`). A kid sets no owner, so nothing is recorded and nothing is read (OQ-9). With no owner (isolated tests), recording does nothing.
- **Another person's entry is ignored.** It is read only when `user` matches. The first open by the new person replaces it.
- **Sign-out removes it.** In the same two places that clear the skeleton shape (`App.tsx:136-142` and `:466-479`): Sign out, a 401 on a poll, and "Sign out and continue" on a link screen.
- **Upgrade** (OQ-11). On the first load of 18.12.0, if the old `homepad.recentlyOpened` list exists and the signed-in person is an adult, it becomes that person's list. Then the old key is removed. A kid's first load just removes it. The dead `homepad.openLog` key is removed too.
- A storage read or write that throws means an empty list. Nothing breaks.
- Removed apps drop out when drawn, as today.

### 4.6 What counts as an open, and what the row shows

**Recorded:**

- A tile press, in any box, with any click action (as today). A press on a Favorites copy counts the same.
- A press in the Recently opened row (as today).
- **New:** opening an app from ⌘K, by click, tap or Enter. The record goes on the launcher row's link, so Enter (which clicks the link) counts too.

**Not recorded:** the ⌘K web-search row, a right-click "open in new tab", a middle click, and anything a kid does.

**What the row shows** (OQ-6): the stored list, minus apps in the Favorites box, still newest first. The store keeps every open. Only the row leaves the favorites out. So unstarring an app can bring it back into the row. The row's look, label, Clear button and rules are as today.

**For #721 later:** the ⌘K "Recent" section reads the same store. Whether it also leaves out favorites is #721's call.

### 4.7 Clear and focus

"Clear" removes this person's list and hides the row, as today. Today focus drops to `<body>` when the row goes. Now it moves to the first tile link on the grid (the Favorites box's first tile if it shows). The button's name becomes "Clear recently opened", so it makes sense out of context. The visible word stays "Clear".

### 4.8 Loading and layout shift (#745)

Nothing may move on a normal load.

- **The Favorites box is a box in the skeleton shape.** Its width and app count go in the shape like any other box (`shapeOf`, `gridShapeCache.ts:74-87`). No new field and no version change. The skeleton draws it first, at the right height.
- **Recently opened** keeps its `recent` flag. The flag now reflects the row after favorites are left out, because the row reports what it drew (`onDrawn`).
- **The shape is not written while arranging or filtered**, as today. Starring in arrange mode changes the shape. It is written once you press Done.
- **The first load after upgrading** draws an old shape with no Favorites box. A person with favorites sees the page move once. The next load matches. Keeping the old recents list (OQ-11) means the Recently opened row doesn't also vanish on that load.
- **Starring and unstarring move the page.** That is your own action, not a load jump.
- No spinner, no empty box and no placeholder text.

### 4.9 Accessibility

- The Favorites box is a `<section>` named by its "Favorites" heading, like every box. The ★ before the title is `aria-hidden`.
- Copies have the same names as the tiles ("Sonarr"). The section name tells a screen-reader user where they are.
- Two ★ controls for one app (copy and tile) do the same thing and have the same name ("Unpin Sonarr from favorites"). That is fine: same name, same action.
- The Recently opened list gets a name: `<ul aria-label="Recently opened">`. The visible label stays.
- Every target is at least 44×44px, as today. jest-axe finds nothing new.
- Tab order is page order: widgets, Recently opened, Favorites, then the boxes.

### 4.10 Kids

- **Favorites box: yes.** It is what the kid UX drew. A kid stars from "Pick favorites".
- **Recently opened: no** (OQ-9). Nothing is recorded and no row shows. The kid board stays one simple view. Favorites cover a kid's few apps.
- A kid's favorites are only its own apps. An app taken off the kid's list leaves the box on the next poll, as it leaves the grid.

### 4.11 Demo mode

- The web app doesn't know it is a demo. Nothing special is built.
- The demo has one shared account. A visitor who stars an app changes the Favorites box for every visitor, until the next reset or cold start. That is the same as any edit on the demo (SPEC-demo-mode §6.4 accepts it).
- Recently opened is per browser, so each visitor sees only their own.
- The demo seed has no favorites, so a new visitor sees no Favorites box. OQ-13 asks whether to seed a few.

### 4.12 Backups and restore

- **Favorites already travel.** No change to the file, `schemaVersion` or restore.
- After a restore or import, the grid remounts (`App.tsx:641`) and the Favorites box is worked out again from the restored stars.
- **Recently opened is not in backups**, and doesn't go in. It is device state. After a Replace restore the apps have new ids, so the row comes back empty and hides. It fills again as you open apps.

## 5. User stories

- **US-1.** As a member, I star my four daily apps and they sit at the top of the dashboard.
- **US-2.** As a member, I open Grafana from ⌘K and it shows in Recently opened.
- **US-3.** As an adult on a shared laptop, I sign out and the next person doesn't see what I opened.
- **US-4.** As a kid, my starred apps are at the top of my board, and nothing else changed.
- **US-5.** As an admin during an outage, "Show only these" shows each broken app once.
- **US-6.** As a screen-reader user, I hear when an app is added to or removed from Favorites.

## 6. UI states

| State | Favorites box | Recently opened |
|---|---|---|
| No favorites, no recents | None | None |
| Favorites, no recents | First box | None |
| Recents only | None | Row |
| Both, overlapping | First box | Row without the favorites; hidden if nothing is left |
| Loading, cached shape has both | Skeleton box | Skeleton row |
| Arranging | Shows, ★ controls on copies | Members yes, admins no |
| Filter on | Hidden | Hidden |
| Kid | Shows | None |
| Save failed | Rolls back, toast | — |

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

### Recently opened

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-013 | Opens are stored under `homepad.recent` as `{ v: 1, user, ids }`, newest first, no duplicates, at most 8. An entry for another user is ignored. | Must |
| AC-014 | Opening an app from ⌘K, by click or Enter, records it. The web-search row does not. | Must |
| AC-015 | Sign out, a 401 on a poll and "Sign out and continue" remove `homepad.recent`. A second user on the same browser sees no row until they open something. | Must |
| AC-016 | The row shows the stored apps minus those in the Favorites box, newest first. Hidden when that leaves none. | Must |
| AC-017 | Kids: nothing is recorded and no row is drawn. | Must |
| AC-018 | On the first load after upgrade, an adult adopts the old `homepad.recentlyOpened` list. The old key and `homepad.openLog` are then removed. A kid's load removes them without adopting. | Must |
| AC-019 | After Clear, focus is on the first tile link in `app-grid`. The button's accessible name is "Clear recently opened". The list is named "Recently opened". | Must |
| AC-020 | A storage throw on read or write gives an empty row and no error. | Must |

### Loading and layout

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-021 | With a warm cache, the summed `layout-shift` from first paint to loaded is under 0.01 with a Favorites box and a Recently opened row, for admin, member and kid, at 390, 1024, 1440 and 1920px. | Must |
| AC-022 | The skeleton shape includes the Favorites box as a normal box. It is not written while arranging or filtered. | Must |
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
| AC-028 | Existing tests stay green. Tests that find a tile or ★ by test id may need scoping to the app's own box (`AppGrid.test.tsx:518`, `:540`, `fav-edit-hit-areas-513.spec.ts`, `app-grid-fav-arrange-gate.test.tsx`, `fav-star-arrange-gate-v29.spec.ts`); none may lose an assertion. | Must |
| AC-029 | jest-axe finds no violations in each §6 state. | Must |

## 8. Test cases

Each test fails before its change.

| TC | Covers | Test | Where | Kind |
|---|---|---|---|---|
| TC-001 | AC-001, AC-002, AC-003 | Three boxes, favorites in boxes 3 and 1 and Uncategorized: the Favorites box is first, in page order; each app still in its own box. No favorites: no box. | `src/grid/app-grid-favorites.test.tsx` (new) | Unit |
| TC-002 | AC-005 | Render as admin arranging, member arranging, kid picking, normal, filtered: no forbidden control in `favorites-box`; spy on `fetch` and assert no catalog, fold or layout write. | `app-grid-favorites.test.tsx` | Unit |
| TC-003 | AC-006, AC-024 | A favorite app: `findTileWrap` returns the tile in its own box. A health locate press marks that tile, not the copy. | `src/lib/focusKeep.test.ts`; `app-grid-locate.test.tsx` | Unit |
| TC-004 | AC-007 | Filter on: no `favorites-box`. Arranging: present. | `app-grid-favorites.test.tsx`; `app-grid-attention-filter.test.tsx` | Unit |
| TC-005 | AC-008, AC-009, AC-010 | Star from a tile: box appears before `setFavorite` resolves; announcement text. Unstar from the copy: copy and tile ★ both off. | `app-grid-favorites.test.tsx` | Unit |
| TC-006 | AC-011 | `setFavorite` resolves false: rolled back, toast text. | `app-grid-favorites.test.tsx` | Unit |
| TC-007 | AC-012 | Focus on a copy's ★, unstar: focus on the next copy's ★; last copy: focus on the tile's ★. | `app-grid-favorites.test.tsx` | Unit |
| TC-008 | AC-013, AC-018, AC-020 | Store: record, dedupe, cap 8, owner mismatch ignored, no owner records nothing, old key adopted once for an adult and removed, removed without adopting for a kid, `openLog` removed, throwing storage. | `src/lib/recentlyOpened.test.ts` | Unit |
| TC-009 | AC-014 | Click and Enter on a launcher result record it; the web row doesn't. | `src/launcher/CommandLauncher.test.tsx` | Unit |
| TC-010 | AC-015 | Each sign-out path removes `homepad.recent`. Sign in as a second user: no row. | `src/app/App.test.tsx` or a new `App.recents.test.tsx` | Unit |
| TC-011 | AC-016 | Stored [A, B, C], B starred: the row shows A, C. Unstar B: A, B, C. All starred: no row. | `src/grid/recently-opened.test.tsx` | Unit |
| TC-012 | AC-017 | Kid: a tile press writes nothing; no row. | `recently-opened.test.tsx`; `tests/browser-gate/kid-board-ipad.spec.ts` | Unit, gate |
| TC-013 | AC-019 | Clear with focus on it: focus on the first `tool-link`; names checked. | `recently-opened.test.tsx` | Unit |
| TC-014 | AC-021, AC-022 | Extend the warm-cache CLS matrix with a fleet that has favorites and recents, per role and width. Arranging then Done writes the shape once. | `tests/browser-gate/app-grid-skeleton.spec.ts`, `widget-area.spec.ts` | Gate |
| TC-015 | AC-004, AC-023 | Box first, floor span 6, full width at 390; no horizontal scroll across the width × count × long-name matrix. | `tests/browser-gate/favorites-box.spec.ts` (new) | Gate |
| TC-016 | AC-025 | Restore a v2 backup with favorites: after the remount the box holds them. | `tests/e2e/backup-import.spec.ts` | e2e |
| TC-017 | AC-029 | jest-axe in each §6 state. | `app-grid-favorites.test.tsx` | Unit |
| TC-018 | US-1, US-2 | Journey: arrange, star two apps, Done, open one from ⌘K, reload: Favorites box and the row as expected, no layout shift. | `tests/e2e/favorites-recents.spec.ts` (new) | e2e |
| TC-019 | AC-026, AC-027, AC-028 | `go test ./...` untouched; `bundle-budget.test.ts` and `frame-headers.test.ts` unchanged; named suites green. | as named | Unit, gate |

Gates: `npm run lint`, `npm run build`, `npx vitest run`, `npm run test:gate`, `npm run test:e2e`.

## 9. File plan

| File | Change |
|---|---|
| `src/grid/appGridLayout.ts` | `Box.kind?: 'favorites'`; `FAVORITES_BOX_ID`; `favoritesBox(boxes)` (page order); `isCategoryBox(b)`. |
| `src/grid/AppGrid.tsx` | Put the Favorites box first (outside the drag area while editing); use `isCategoryBox` everywhere `b.id !== ''` is checked; hide it under `attentionOnly`; copies get `data-favorite-copy`, no pencil or grip; star announcements, error toast, focus after unstar; the row leaves out favorites; no row for kids; focus after Clear. |
| `src/lib/focusKeep.ts` | `TILE_WRAP` skips `[data-favorite-copy]`. |
| `src/lib/recentlyOpened.ts` | Per-person entry, `setRecentOwner`, `clearRecent` for sign-out, one-time adoption of the old key, removal of `homepad.openLog`. |
| `src/app/App.tsx` | Set the owner (none for kids); clear recents beside `clearShapeCache` in both places. |
| `src/launcher/CommandLauncher.tsx` | Record an open on a result's link. |
| `src/index.css` | The ★ before the Favorites title, if Kare wants more than text. Little or nothing else. |
| Tests | As §8. |
| `CHANGELOG.md`, `docs/`, cap3 and kid UX notes | At build time, not in this spec PR. |

**One build PR.** Web only, no API, no migration. About 2 days, most of it tests. If review wants it smaller, it splits cleanly: (1) the Favorites box, (2) the recents store and ⌘K. If OQ-13 is yes, the demo seed is a second, small API PR (a few favorites in `seed_demo.go` and its reset test). It doesn't block the web PR.

## 10. Risks

- **Two copies of an app on the page.** Some code may assume one tile per app. `findTileWrap` is the known one and is fixed (§4.1). AC-006 and TC-003 guard it. Tests that use `getByTestId` on a starred tile may need scoping (AC-028).
- **A second synthetic box.** Every "is this a real box" check must use `isCategoryBox`. TC-002 checks every mode, so a missed one fails a test, not production.
- **Shared demo favorites.** One visitor's stars show to the next. Bounded by resets and cold starts, like every demo edit.
- **Recents lost on sign-out.** By design (US-3). People who never sign out keep theirs.
- **Budget.** Entry CSS has about 150 B of room. The box reuses `.app-grid-box`. The gate fails if it doesn't fit.

## 11. What this changes in other specs

- **cap3-recently-opened:** the key, per-person scope, sign-out, ⌘K recording (its §5 left that out), leaving out favorites, no row for kids, focus after Clear. Note it in cap3 §8 when this ships.
- **kid-accounts UX §5:** kids keep favorites and gain the Favorites row it drew; they lose Recently Opened (OQ-9).
- **DECISIONS.md v4 Q3 and v5 Q2:** built again: "show in both", never folded.
- **SPEC-dashboard-empty-loading:** the shape gains a box; no format change.
- **SPEC-health-triage §4.4:** the filter hides the Favorites box too.

## 12. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-30 | 0.1.0 | Claude | First draft from #717, its review comment, and the code at `8a8b635`. |

## 13. Open questions

Resolved 2026-11-30: Caleb approved every recommended answer below as written.

| # | Question | Recommended answer |
|---|---|---|
| OQ-1 | A Favorites box at the top, or an "All / Favorites" switch? | **A box.** The #717 review prefers it. It makes the star do something you can see, and it is what v4 Q3 chose ("show in both"). A switch hides the rest of the grid. |
| OQ-2 | Call it "Favorites" or "Pinned"? | **Favorites.** The ★'s label, the ⌘K section and the kid's "Pick favorites" all say favorites. A second word for the same thing confuses. |
| OQ-3 | Order in the box: as on the page, or the order you starred them? | **As on the page.** No new data. Star order would need `created_at` sent from the API. |
| OQ-4 | How wide is the box? | **Half the row as a floor, growing to fit**, like Uncategorized. Full width leaves a big gap with a few favorites (#206). |
| OQ-5 | Show the box while arranging? | **Yes.** That is when you star, so you see the effect at once. Copies get the ★ so you can tidy from the box. |
| OQ-6 | Should Recently opened leave out apps in Favorites? | **Yes.** They are already one tap away at the top. The row then shows the other apps you use. |
| OQ-7 | Keep the cap at 8, or 6 as #717 says? | **8.** It is what shipped and is tested. The row scrolls on a phone and fits one line elsewhere. |
| OQ-8 | Store a time with each open, as #717 asks? | **No.** Nothing shows the time, and #721 needs only the order. Add it when something uses it. |
| OQ-9 | Recently opened for kids? | **No.** As the #717 review asks. This reverses kid UX §5, which kept it. Kids get the Favorites box, which covers their few apps. |
| OQ-10 | Fold or hide the Favorites box? | **No.** The fold API can't save it (`collapse.go:44-48`), and v5 Q2 kept it always open. Unstarring is the way to shrink it. A hide switch can come later as a hidden-widgets key, with no migration. |
| OQ-11 | On upgrade, keep the old per-browser recents list? | **Yes, once, for the first adult who loads 18.12.0 on that browser.** It is what that person sees today, so nothing new leaks. It also stops the row vanishing on that load. Then the old key goes. |
| OQ-12 | Say so when a star fails to save? | **Yes, a toast.** The change is now visible at the top, so a silent rollback looks like a bug. |
| OQ-13 | Seed a few favorites on the demo board? | **Yes, four**, in a small separate API PR. Otherwise a demo visitor never sees the box. The 6-hour reset re-seeds them. |

## 14. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Approved 2026-11-30 — all §13 answers as recommended |
| Design | Kare | Pending — the box title and ★, an "Only you see this" line while an admin arranges (§4.2), the row after favorites are left out |
| Implementation | Claude | Not started |
