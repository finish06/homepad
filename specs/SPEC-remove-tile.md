# Spec: Remove an app tile

**Spec ID:** SPEC-remove-tile
**Version:** 0.1.2
**Created:** 2026-11-29
**Author:** Claude (Caleb reported #801 on 2026-11-29; this is the spec it needs first)
**Status:** Shipped in 18.11.0 (2026-11-30), #804. Built with this spec in one PR (#801). §13's open choices take the recommended answer unless Caleb vetoes them on the PR. Kare's design sign-off (§14) is open.
**Repo:** `Code/homepad` (web app only; no API change)
**Issues:** #801 (no way to delete an app tile in the UI; duplicates piled up)
**Target version:** next minor (additive UI, no API or data change)
**Milestone:** none

---

## 1. Overview

An admin can add an app but cannot remove one. The API has had `DELETE /api/services/{id}` for a long time, and the web client has `deleteService`, but nothing on screen calls it. On 2026-11-29 prod had five duplicate tiles, all added twice from the App Library. They were removed by hand in SQL.

This spec adds two things:

1. **Remove app.** A "Remove app" button in the tile's edit dialog. It asks first and names the app. The tile goes at once and comes back if the server says no.
2. **A duplicate guard in the App Library.** An app that is already on the dashboard, by library offer or by address, no longer adds a second copy on one press. The press asks first.

## 2. Checked against the code

Checked at `859f62d` (gitea/main, 18.10.0, 2026-11-29). #801 names paths in the archived `homepad-api` repo; the API is now in `api/` here.

| Claim in #801 | What the code says |
|---|---|
| `DELETE /api/services/{id}` exists | True. `api/internal/api/server.go:351`, route class `classCatalogWrite`, handler `handleDeleteService` (`api/internal/api/services.go:366-383`). |
| It is owner-scoped; another user's id 404s | **No longer true.** Since SPEC-household-catalog-owner (migration `0021_household_catalog`) apps have no owner: `services.user_id` was dropped. The catalog is the household's. The handler calls `requireAdmin` (403 for a member) and `classCatalogWrite` puts `requireNotKid` in front (403 for a kid). Any admin may remove any app; an unknown or already-removed id is 404. The doc comment on `deleteService` in `src/api.ts:436-439` still says "owner-scoped", which is stale. |
| Uploaded icons cascade | True, and more: `Store.DeleteService` (`api/internal/storage/storage.go:597-613`) says favorites, layout, icons, the widget and kid allow-list rows all cascade. |
| `deleteService(id)` exists and returns a boolean | True. `src/api.ts:440-442`, `boolRequest(..., 204, { method: 'DELETE' })`. |
| No UI calls it | True. Only `src/api.ts` and `src/api.test.ts` reference it. |
| Duplicates came from "add from library" | Consistent with the code. `LibraryBrowse` shows an added offer as "✓ Added" (`src/library/LibraryBrowse.tsx:340-350`), and one press of that button adds **another** copy at once, with no question. v9 D6 (`specs/archive/v9-per-user-dashboards.md:494`) chose this: two copies can be wanted, so the server never dedupes. |
| What "added" means | `ListLibrary` (`api/internal/storage/library.go:45-69`) sets `added` when any app has the offer as its `source_library_id`. An app added by hand or imported with the same address does not count. `GET /api/services` sends `sourceLibraryId` (`api/internal/api/services.go:27-29`), but the web `Service` type doesn't declare it. |
| Server tests for who may delete | Already there. Member 403: `shared_catalog_test.go:132` (AC-011). Kid 403: `kid_writelock_test.go:66`. A second admin 204: `second_admin_test.go:116`. Admin 204 then 404 on a repeat: `catalog_test.go:75-99`. #801 asks for "another user's tile returns 404"; with no owners, the 403 and second-admin tests are its equivalent. |
| Where the edit dialog opens | An admin in "Arrange apps" sees a pencil on each tile (`AppGrid.tsx:2076-2090`, `editing = isAdmin && editMode`). It opens `TileEditModal`, a lazy chunk. Members and kids have no pencil. |
| A poll can't bring a removed tile back | True for adults. `mergeStatuses` (`src/services.tsx:94-131`) merges status into the current list by id and never adds members. A kid's shell adopts new members (`syncMembership`), but kids can't remove. |
| Recently opened forgets a removed app | True. `useRecentlyOpened` resolves stored ids against the live list (`src/lib/recentlyOpened.ts:72-80`). |
| Budgets | Entry CSS is 20,350 of 20,500 B gzip after #797. `TileEditModal` and `LibraryBrowse` are lazy, so their new CSS can ship in a lazy file. |

## 3. Scope

### In scope

- "Remove app" in the tile edit dialog, with an inline confirm that names the app.
- Optimistic removal from the grid, the launcher and Recently opened, with rollback and an error toast when `deleteService` returns false.
- Focus after removal and after a rollback.
- The App Library duplicate guard, by `sourceLibraryId` or by address.

### Not in scope

- Any API change. The server already enforces who may remove (§4.1).
- A tile context menu. There is none today; the edit dialog is the one place an admin manages a tile (OQ-1).
- Undo after a successful remove. The cascade removes favorites, layout and icons too; undo would have to rebuild them (OQ-4).
- Removing many apps at once.
- A server-side dedupe. v9 D6 stays: two copies are allowed when asked for (OQ-2).
- Finding duplicates already on the board. The SQL clean-up on 2026-11-29 removed them.

## 4. Design

### 4.1 Who may remove what

This matches the server exactly. The UI hides what the server would refuse.

| Role | May remove | What the UI shows |
|---|---|---|
| Admin (any admin, the first or a later one) | Any app in the household catalog | "Remove app" in the tile edit dialog, reached from the pencil in "Arrange apps" |
| Member | Nothing (403) | No pencil, so no Remove. Unchanged. |
| Kid | Nothing (403, `requireNotKid`) | No pencil, no Gear. Unchanged. |

Removing an app removes it **for everyone in the household**: every member's and kid's dashboard, favorites, saved order, uploaded icons, its widget and kid allow-lists. The confirm says so.

### 4.2 The Remove button

In the dialog's footer, on the left, apart from Cancel and Save: a text button "Remove app" in the danger colour (`tile-edit-btn-text is-danger`, 44px tall). It is in the footer, not the body, so it is always in reach (the footer is sticky) and never next to the icon's own "Remove light icon".

It is disabled while a save is in flight, and so is the confirm's "Remove app". One question at a time: "Remove app" closes the icon's own "Remove {tab} icon?" confirm, and "Remove {tab} icon" closes the app's strip (#811). While the confirm is up the form doesn't save (Enter in a field does nothing), and close or the scrim drops the confirm first, then asks about unsaved edits as usual.

### 4.3 The confirm

Pressing it swaps the footer for an inline confirm, the same way "Discard changes?" does (never a native `confirm()`):

> **Remove Sonarr?** It goes from every dashboard in the household.
> [Keep] [Remove app]

- The app's name is the **saved** name (`service.name`), not an unsaved edit in the Title field, so the confirm names the tile you see on the grid.
- "Keep" takes focus when the strip appears, so Enter keeps the app.
- Escape while the strip is up means Keep. It doesn't close the dialog.
- Keep (or Escape) puts the footer back and focus on "Remove app".
- The strip has `role="alertdialog"` with an accessible name of "Remove Sonarr".
- The three footer rows (actions, discard, remove) have distinct React keys, so a press never lands on a button morphed into Save (#322).
- If the form is dirty, removing doesn't ask about the unsaved edits too. The app is going; its edits go with it.

### 4.4 Removing

On "Remove app":

1. The dialog closes.
2. The tile leaves the grid at once (`updateSvcs`, the shared array), so the launcher and Recently opened lose it too.
3. `deleteService(id)` runs.
4. **Success:** a toast says "Sonarr removed." Nothing else changes.
5. **Failure** (403, 5xx, network): the app goes back at the place it had in the list (before the app that followed it), and an error toast says "Couldn't remove Sonarr. It's back on the dashboard." The rollback runs even if the grid has unmounted meanwhile, so the launcher and Favorites get it back too.
6. **A 404** means another admin removed it first. It counts as removed: `deleteService` returns true for 204 and 404, so no ghost tile comes back (OQ-5).

**Focus.** The pencil that opened the dialog is gone with the tile, so focus moves to the next tile's pencil in the same box (by the box's list, not DOM order), else the previous one, else the box's title. If no box draws the tile when Remove is pressed, focus goes to any control left in the grid, never to the Uncategorized title by mistake (#811). On a rollback focus goes to the restored tile's pencil, if focus is still where that removal left it (or on `<body>`). Each removal keeps its own "where focus was left", so with two slow removals at once the first one's rollback never takes focus from what the second one did (#811). That is decided once, in the commit that draws the tile back; if the tile isn't drawn then, focus is left alone.

**What comes back.** The rollback restores the list's entry as it was when Remove was pressed, so an icon changed in the dialog comes back too. Status catches up on the next poll.

A poll during the request merges status by id into the current list. It never adds the removed app back.

### 4.5 The duplicate guard

An offer counts as **on the dashboard** when either is true:

- an app on the dashboard has `sourceLibraryId` equal to the offer's id, or the server's `added` hint is true;
- an app on the dashboard has the same address as the offer. An address with no scheme (`sonarr.lan:8989`) reads as `http://`, as the address bar would. Two addresses are the same when they parse to the same scheme, host and port, path without trailing slashes, and query. The host and scheme compare case-blind. The key is built from scheme and host, not `origin`, which is "null" for schemes like `smb://`. An address that has no host (a bare `sonarr.lan:8989`) or doesn't parse compares as trimmed, lower-case text without trailing slashes. A root-relative path (`/grafana`) is on the dashboard's own site, so it never gets `http://` put in front and never matches an offer's host (#811). It follows the same path and query rules as a full address: trailing slashes go (also before `?` or `#`), the fragment never counts, and the path and query keep their case (#813).

The `Added` / `Not added` filter uses the same rule.

For an offer on the dashboard, the row's button still reads "✓ Added". Pressing it no longer adds. It swaps the row's button for an inline question:

> Already on the dashboard. [Cancel] [Add another]

- Cancel takes focus, so Enter does nothing harmful. Escape closes the App Library as today.
- "Add another" adds a copy (v9 D6 is kept), and the row goes back to "✓ Added".
- Only one row asks at a time. Opening another row's question closes the first, and a new search or filter closes it.
- After "Add another", focus goes back to the row's "✓ Added", which stays focusable (`aria-disabled`) while the add is in flight.
- Every button is 44px tall.

An offer not on the dashboard adds on one press, as today.

The dashboard's apps come from the shared services array App.tsx already holds. LibraryBrowse makes no new request.

## 5. User stories

- **US-1.** As an admin, I added Mylar twice by mistake. I open one copy's edit dialog, press "Remove app", read "Remove Mylar?", and confirm. The extra tile is gone.
- **US-2.** As an admin on a phone, I can reach and press Remove and its confirm with my thumb: every target is 44px.
- **US-3.** As an admin using the keyboard, I tab to "Remove app", press Enter, and Enter again on "Keep" does nothing harmful.
- **US-4.** As an admin, I browse the App Library and press "✓ Added" on Sonarr out of habit. It asks first, so I don't get a second Sonarr.
- **US-5.** As a member, nothing changes: I can't remove apps, and I don't see a control that would fail.

## 6. UI states

| State | Footer / row |
|---|---|
| Dialog open | "Remove app" left; Cancel, Save right |
| Saving | "Remove app" disabled |
| Remove confirm | "Remove {name}? It goes from every dashboard in the household." Keep (focused), Remove app |
| Discard confirm | Unchanged. Remove is not shown in it. |
| After remove, success | Tile gone; toast "{name} removed." |
| After remove, failure | Tile back in place; error toast "Couldn't remove {name}. It's back on the dashboard." |
| Library row, not on dashboard | Add |
| Library row, on dashboard | ✓ Added |
| Library row, asking | "Already on the dashboard." Cancel (focused), Add another |

## 7. Acceptance criteria

### Remove

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | An admin's tile edit dialog has a "Remove app" button in the footer. It is a `<button type="button">`, keyboard reachable in tab order, at least 44px tall, and disabled while a save is in flight. | Must |
| AC-002 | Pressing it shows an inline confirm (`role="alertdialog"`, name "Remove {name}") reading "Remove {name}? It goes from every dashboard in the household." `{name}` is the saved name. "Keep" has focus. No request is sent. | Must |
| AC-003 | Keep, or Escape while the confirm is up, closes the confirm without a request; the dialog stays open and focus returns to "Remove app". | Must |
| AC-004 | Pressing "Remove app" in the confirm closes the dialog, removes the tile from the grid before the request settles, and sends one `DELETE /api/services/{id}`. On success a toast says "{name} removed." | Must |
| AC-005 | When `deleteService` returns false (403, 5xx, network), the tile comes back in its place in the list, and an error toast says "Couldn't remove {name}. It's back on the dashboard." A 404 counts as removed. | Must |
| AC-006 | After removal, focus is on the next tile's pencil in the same box, else the previous one, else the box title; never `<body>`. After a rollback, focus is on the restored tile's pencil unless it has moved somewhere else. | Must |
| AC-007 | Keep does not submit the form or save the tile (the #322 morph). The remove, discard and action rows have distinct keys. | Must |
| AC-008 | Members and kids have no pencil and so no Remove (unchanged). The server refuses them with 403 (covered by `shared_catalog_test.go` AC-011 and `kid_writelock_test.go`), and a second admin may remove (`second_admin_test.go`). | Must |

### Duplicate guard

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-009 | An offer is "on the dashboard" when an app has its id as `sourceLibraryId`, the server says `added`, or an app has the same address (§4.5). The Added / Not added filter uses this. | Must |
| AC-010 | Pressing "✓ Added" sends no request. It shows "Already on the dashboard." with Cancel (focused) and "Add another". Cancel puts the row back. "Add another" sends one `POST /api/library/{id}/add`. | Must |
| AC-011 | An offer not on the dashboard adds on one press, as today. | Must |
| AC-012 | Every new button is at least 44px tall and has a visible focus ring. jest-axe finds no violations in the confirm and the asking row. | Must |

### Gates

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-013 | No API change; every Go test passes untouched. Entry JS and CSS budgets are not raised; the new CSS is in a lazy file. | Must |

## 8. Test cases

Each test fails before its change.

| TC | Covers | Test | Where | Kind |
|---|---|---|---|---|
| TC-001 | AC-001, AC-002 | Dialog has "Remove app"; press → confirm names the saved name (not an edited title), Keep focused, no `deleteService` call. | `src/grid/TileEditModal.remove.test.tsx` (new) | Unit |
| TC-002 | AC-003 | Keep and Escape each close the confirm, no call, focus back on "Remove app", dialog still open. | same | Unit |
| TC-003 | AC-004, AC-006 | In AppGrid: remove Plex → Plex's tile gone before `deleteService` resolves; one call with its id; success toast; focus on the next tile's pencil. Last tile in a box → focus on the box title. | `src/grid/app-grid-remove-tile.test.tsx` (new) | Unit |
| TC-004 | AC-005, AC-006 | `deleteService` resolves false → Plex back in its place, error toast, focus on Plex's pencil. | same | Unit |
| TC-005 | AC-009 – AC-011 | LibraryBrowse with services: offer matched by `sourceLibraryId` and one matched by address show "✓ Added"; press → question, no call; Cancel → back; "Add another" → one call. A new offer adds at once. Filter "Not added" hides both matched offers. | `src/library/LibraryBrowse.test.tsx` | Unit |
| TC-006 | AC-012 | jest-axe on the confirm and the asking row. | the two unit files above | Unit |
| TC-007 | AC-001, AC-007, AC-012 | Real browser: Remove, confirm and Keep are 44px tall; Keep fires no PATCH and no DELETE; Remove app sends one DELETE and the tile leaves; a 500 brings it back. | `tests/browser-gate/tile-remove-801.spec.ts` (new) | Gate |
| TC-008 | AC-008, AC-013 | `go test ./...` and the bundle budget unchanged. | as named | Gate |

Gates: `npm run lint`, `npm run typecheck`, `npx vitest run`, `npm run test:gate`, `npm run test:e2e`.

## 9. File plan

| File | Change |
|---|---|
| `src/api.ts` | `Service.sourceLibraryId?: string \| null`; `deleteService` treats 404 as gone; fix its stale "owner-scoped" comment. |
| `src/grid/TileEditModal.tsx` | "Remove app", its confirm strip, Escape = Keep. New prop `onRemove(service)`. |
| `src/grid/AppGrid.tsx` | `removeService`: close the dialog, optimistic removal, `deleteService`, rollback, toasts, focus. |
| `src/library/LibraryBrowse.tsx` | `services` prop; the "on the dashboard" rule; the asking row. |
| `src/lib/sameAddress.ts` | New. The address compare of §4.5. Pure. |
| `src/app/App.tsx` | Pass `services.items` to LibraryBrowse. |
| `src/grid/tile-remove.css` | New, lazy (imported by `TileEditModal`): footer placement and the confirm text. |
| Tests | As §8. |

## 10. Risks

- **One press removes for the whole household.** The confirm says so in words. There is no undo (OQ-4).
- **Address matching can be wrong both ways.** `http://x` and `https://x` are different origins, so they don't match; two apps on one host with different paths don't match either. That is on purpose: it only asks, it never blocks.

## 11. What this changes in other specs

- **v9 D6** (`specs/archive/v9-per-user-dashboards.md`): "Add again" stays, behind one question instead of one press.
- **v21 tile edit modal**: the footer gains "Remove app" on the left.

## 12. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-29 | 0.1.0 | Claude | First draft from #801 and the code at `859f62d`. Built in the same PR. |
| 2026-11-30 | 0.1.1 | Claude | #811, the four edge cases left from #804's last review: one confirm at a time both ways, a per-removal focus record, no `''` box id for an undrawn tile, root-relative addresses compare as text. |
| 2026-11-30 | 0.1.2 | Claude | #813 review: root-relative addresses use the same path and query rules as full addresses, not a text compare. |

## 13. Open questions

Each has a recommended answer. The build takes it unless Caleb vetoes on the PR.

| # | Question | Recommended answer |
|---|---|---|
| OQ-1 | Where does Remove live: the edit dialog, a tile context menu, or both? | **The edit dialog only.** There is no tile context menu today, and adding one is a bigger design. The dialog is already the admin's one place to manage a tile. |
| OQ-2 | On a duplicate in the App Library: warn and allow, or disable "Add"? | **Warn and allow** ("Add another" behind one question). Two copies can be wanted (v9 D6), and a disabled button would leave no way to do it. The question stops the one-press mistake that made the prod duplicates. |
| OQ-3 | May any admin remove any app, or only the one who added it? | **Any admin.** That is what the server does: the catalog has no owner since SPEC-household-catalog-owner. A per-adder rule would need a new column. |
| OQ-4 | Undo after a successful remove? | **No.** The cascade drops favorites, order, icons and the widget; an honest undo would have to rebuild them. The confirm is the guard. |
| OQ-5 | On a 404 (another admin removed it first), roll back or keep it gone? | **Keep it gone.** The app no longer exists; rolling back would show a ghost tile that fails every edit until a reload. `deleteService` treats 404 as done. (The first draft said roll back; the PR review changed it.) |

## 14. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Pending — §13 on the PR |
| Design | Kare | Pending — the footer placement and the two inline confirms |
| Implementation | Claude | Built in the #801 PR |
