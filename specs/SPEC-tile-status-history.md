# Spec: Status history on a tile

**Spec ID:** SPEC-tile-status-history
**Version:** 0.2.0
**Created:** 2026-12-05
**Author:** Claude (spec agent for M14). Caleb picked this feature for M14 on 2026-12-05.
**Status:** Implemented in PR #903 (ships in 18.16.0; the release PR records it in `specs/README.md`). Build notes there: AC-030's status button keeps its box through every control state, and through a status change keeps the edge it is placed by (its words' width changes, as in 18.15.1); AC-034's budgets are now 147,500 / 21,500 B. Approved (Caleb, 2026-12-05: Q1 = A, Q2 = A, Q3 = A, Q4 = A; §11). UX approved the same day: [`ux/tile-status-history-ux.md`](./ux/tile-status-history-ux.md). Plan: [`docs/plans/tile-status-history-plan.md`](../docs/plans/tile-status-history-plan.md). Mock: [`docs/mocks/m14/status-history.html`](../docs/mocks/m14/status-history.html).
**PRD reference:** `docs/prd.md` (its Out of Scope line was changed with this approval, §2.1)
**Issue:** #719 (closed when it moved to the roadmap; the text is still readable). Also closes the gap #477 left open.
**Milestone:** M14, target 18.16.0
**Repo:** `Code/homepad`. Web app, plus one small additive API change (§5.2, Q4).

---

## 1. Overview

A tile says an app is Online, Slow, Down or Not monitored. It doesn't say why, or for how long, or how it has been lately. The numbers are already on the page, but most people can't reach them. On Compact and List tiles, the 24h / 7d / 30d line is hidden. There is no keyboard route to a single check.

This spec makes the tile's **status** a button. Pressing it opens a small **status panel** for that app:

- the status now, in words, with how long it has been that way;
- uptime over the last 24 hours, 7 days and 30 days;
- the latest response time and when the last check ran;
- the last 20 checks, as a strip and as a list you can read;
- **Open app**. ("Open in Gatus" is not in 18.16.0, Q3.)

On iPad and desktop it is a popover next to the tile. On a phone it is a sheet from the bottom, like Add app.

Pressing anywhere else on the tile still opens the app, exactly as today.

### User stories

- As **an adult on the iPad**, I want to tap "Down" on a tile and see how long it has been down and whether it was flapping before, so I know whether to look into it now.
- As **an admin at the desk**, I want 30-day uptime and recent response times for one app without opening Gatus, and with the keyboard.
- As **someone using a screen reader**, I want each recent check as text I can move through, not only coloured cells.
- As **a kid**, I want my tiles to work as they do today. (Q2: kids get no panel.)

## 2. Checked against the code

Checked at `24cc324` (gitea/main, 18.15.1) on 2026-12-05.

| Claim | What the code says |
|---|---|
| The data is already on each app | True. `Service` has `uptimeChecks` (≤ 20, oldest first, `{ success, timestamp }`), `uptimeWindows` (`{ "24h", "7d", "30d" }`, fractions 0–1, a window Gatus didn't answer is left out), `responseTimeMs` (latest check, whole ms, left out when unknown) and `gatus_key` (`src/api.ts:83-115`; `api/internal/api/services.go:44-57`). |
| `responseTimeMs` is sent today | **True, but two comments say it isn't.** `responseTimeMsFor` (`services.go:507-523`) fills it from the latest check. `src/api.ts:109-115` and the header of `src/grid/tileStatus.ts` still say "NOT returned by GET /api/services today". Both comments are stale. |
| Per-check response time exists, but only on the server | True. The poller keeps each check's `Duration` (`api/internal/gatus/poller.go:26-34`, `:181-187`). The wire view of a check carries `success` and `timestamp` only (`services.go:489-505`). So the browser can't tell which past checks were slow. §5.2 and Q4. |
| Polls refresh some fields, not all | **Partly.** `mergeStatuses` (`src/services.tsx:94-133`) copies `status`, `uptimeChecks`, `widget` and `responseTimeMs` on each poll. It does **not** copy `uptimeWindows`, so the 24h / 7d / 30d numbers stay at the first load's values until the page reloads. AC-012 fixes this. |
| The status mark on a tile | A `role="img"` span, a sibling of the tile link (not inside it), `pointer-events: none`, top-left on Large, visually hidden on Compact and List because their status line starts with the same symbol and word (`src/grid/AppGrid.tsx:2075-2098`; `src/index.css:2087-2119`). Being outside the `<a>` is what lets it become a button (#719 review, 2026-11-25). |
| The check strip | `UptimeSparkline` (`AppGrid.tsx:1919-1977`) draws the local `StatusMeter` `history` variant **inside** the tile link, so its cells can't take focus (#477). Hover-only tooltip; no tooltip on touch. Shown only while the viewer's "Show uptime display" is on (`AppGrid.tsx:2168-2173`). |
| Compact and List hide the long numbers | True. `.app-grid-tool-uptime` and `.uptime-label` are `display: none` at Compact and List (`index.css:2323-2338`; cap6 #476 decided this on purpose). Compact is the default density. |
| The status words | Tiles: Online, Slow, Down, Not monitored, and "Unknown" for UNKNOWN (`tileStatusParts`, `tileStatus.ts:70-99`). The meter legend says "No status" for both Not monitored and Unknown (`status-meter.tsx:20-29`). This spec uses the tile's words. |
| The "Slow" threshold is public | True. `GET /api/system/config` returns `statusDegradedMs` (default 1000) to every signed-in person (`src/api.ts:202-205`, `:343-371`). |
| No popover in the registry | True. The pinned registry tag v2.1.0 ships 20 components and no `popover` (`design-system.lock.json`; SPEC-design-system-v2-migration §5). The milestone's "registry popover" doesn't exist yet. §3 D-2. |
| A bottom sheet on phones already exists | True. `FormDialog` (`src/components/local/form-dialog.tsx`) is one Base UI dialog: a bottom sheet below 640px with a pinned footer, a centred dialog from 640px (R6, U-4). |
| Gatus is never reachable from a browser | True, and tested. `specs/v1-launcher.md` A11 ("Gatus is never exposed externally"), `api/internal/api/security_test.go` `TestNoGatusURLInAnyResponse`, `tests/e2e/no-gatus-leak.spec.ts`. The PRD lists "Direct browser access to Gatus" as out of scope. This is why "Open in Gatus" is Q3, not a given. |
| Kids | Kids see the same tile at Large density (`App.tsx:695`), with the status symbol. Their kid board shows no edit controls (SPEC-kid-accounts). |

### 2.1 The PRD says no to history pages

`docs/prd.md` Out of Scope: "Per-service metrics dashboards … Charts, lists, history and detail pages stay out; the one line of numbers per tile above is the whole of it." This feature is a small history panel, so it crosses that line. Caleb chose #719 for M14, which is the decision. With this spec's approval (2026-12-05) the PRD line now reads:

> Per-service metrics dashboards. homepad links out; it is a launcher, not a monitoring UI. One line of numbers per tile, and a small status panel per app (the last 20 checks, 24h / 7d / 30d uptime, the latest response time), are the whole of it. No charts over time, no detail pages.

## 3. Decisions made in this spec

These are design calls inside the feature. Caleb's product calls are in §11.

| ID | Decision | Why |
|---|---|---|
| D-1 | **Phone (< 640px): a bottom sheet. iPad and desktop (≥ 640px): a popover anchored to the status.** One component restyled at 640px, not two components swapped, so rotating an iPad doesn't remount it (the `FormDialog` reason). | A 340px popover on a 390px phone covers the screen anyway, can't avoid the edges and sits away from the thumb. A sheet is the phone pattern people already know from Add app (U-4). On iPad, the popover keeps the grid in view and shows which tile it belongs to. |
| D-2 | **A local popover on Base UI**, `src/components/local/status-popover.tsx`, with the registry popup classes copied (as `HeaderMenuContent` does), a portal, `positionMethod="fixed"`, `collisionPadding` 8px, flip and shift. It is replaced by the registry item when a tag ships one; the PR comments on the design-system issue. | The registry has no popover (§2). A portal means no group or grid `overflow` can clip it. |
| D-3 | **No fetch.** The panel draws from the `Service` already in memory, and updates in place on each poll. | Everything it shows is already loaded (§2). It opens instantly and adds no load on the API or Gatus. |
| D-4 | **The panel ignores "Show uptime display".** That setting still decides what sits on the tile. The panel is asked for, so it always shows the history. | The setting is about tile clutter. Someone who turned it off can still ask. |
| D-5 | **The tile itself doesn't change.** Same size, same place for every part, same strip, same words. The only visible change is that the status can be pressed (hover fill and focus ring on a pointer, nothing at rest). | Caleb's rule: nothing moves. A tile is the most-seen control in the app. |
| D-6 | **The text form of the history is a list** of the last 20 checks, newest first: time, result, response time. It sits in a fixed-height area that scrolls. The strip above it is a picture with a one-line summary. | This is the keyboard and screen-reader route to each check that #477 asked for, without 20 tab stops or a roving focus on the strip. |
| D-7 | **Inert while arranging.** In Arrange apps mode the status is a plain symbol again, drawn the same, with no hover. | Arrange mode puts the ★, pencil and grip on the tile. One less thing to hit by mistake. |
| D-8 | **One panel at a time.** Opening another closes the first. | Simple to use and to test. |
| D-9 | **No live region in the panel.** When status changes while it is open, the words update in place. | Adults already get a toast for each change (cap5). A second announcement would repeat it. |
| D-10 | **No new animation.** The popover and the sheet use the registry's existing open transition; under reduced motion, theme-base makes it instant. Nothing in the panel animates. | The motion rule. |
| D-11 | **The panel is loaded lazily** in its own chunk, fetched when the browser is idle after the grid paints (like the gear menu). If it isn't loaded yet when pressed, the press waits for it; a chunk error shows the existing chunk-error card. | Keeps the entry chunk under its 105 kB budget. |
| D-12 | **Favorites copies work too.** The status on a tile in the Favorites box opens the same panel; focus goes back to the copy that opened it. | The copy is a full tile. |

## 4. Acceptance criteria

### 4.1 The trigger

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | On every tile, for admins and members (not kids, Q2), the status is a `<button>` that opens the panel (Q1): on Large, the status symbol in the top-left corner; on Compact and List, the status line and the check strip. It stays a sibling of the tile link, never inside it. | Must |
| AC-002 | A press anywhere else on the tile opens the app exactly as in 18.15.1, for all three click actions (new tab, same tab, overlay). The tile link's `href`, name and description are unchanged. | Must |
| AC-003 | The button's accessible name is "Status for {app}: {word}" plus the detail when there is one, for example "Status for Sonarr: Down, 6 minutes". It has `aria-haspopup="dialog"`, `aria-expanded` and `aria-controls` pointing at the open panel. | Must |
| AC-004 | On a coarse pointer the button's hit area is at least 44 × 44px (an invisible `::before`, as the ★ does). On Large it never reaches the icon plate or the name. On Compact and List it covers the status line and strip only, never the icon or the name. | Must |
| AC-005 | The tile and every part of it keep the same box as 18.15.1 in Large, Compact and List, at 390, 820 and 1440, light and dark (measured against the 18.15.1 capture). Hover, focus, pressed and open change only the button's own fill and outline, never its size. | Must |
| AC-006 | In Arrange apps mode the status is not a button (no role, no tab stop, no hover) and looks the same as outside it. | Must |
| AC-007 | Each tile adds one tab stop, after the tile link, and only when the panel is available. | Must |

### 4.2 The panel

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-008 | The panel is a non-modal `role="dialog"` popover at 640px and wider, and a modal bottom sheet below 640px. Its name is "{app} status". | Must |
| AC-009 | Monitored apps (Online, Slow, Down) show, top to bottom: the app's icon and name and a Close button; the status as symbol and word in the tier's colour with its detail (§6.2); uptime for 24 hours, 7 days and 30 days; the latest response time and when the last check ran; "Last 20 checks" as a strip; the same checks as a list; then **Open app**; then an "Updated" line. | Must |
| AC-010 | Uptime uses the tile's format: one decimal place, "100%" with no decimal. A window Gatus didn't answer shows "—", and its name says "no data yet" to a screen reader. | Must |
| AC-011 | The list holds every check in `uptimeChecks`, newest first. Each row reads "{time} {✓︎ Passed / ▲︎ Slow / ✕︎ Failed}" and the check's response time ("—" when the API sent none; no failure reason is shown, the API has none). Times are local, 24-hour, with the date when it isn't today. The list area has a fixed height (5 rows on iPad and desktop, 8 on a phone), scrolls, and can be scrolled with the keyboard (`tabindex="0"`, named "Last 20 checks"). | Must |
| AC-012 | Each poll updates the open panel in place: status, detail, checks, response time **and uptime windows**. `mergeStatuses` copies `uptimeWindows` (it doesn't today). A change never moves the panel's sections; each one has a fixed size (§6.3). | Must |
| AC-013 | **Open app** opens the app with the tile's own click action (new tab, same tab, or the overlay), then closes the panel. | Must |
| AC-014 | The "Updated" line says when homepad last heard from the API ("Updated 13:40"). When the Health card would show stale status, it says "◷ Status may be out of date (last updated 14 min ago)" instead, in the same one line. | Must |
| AC-015 | The history strip in the panel is the local `StatusMeter` `history` variant at 16px tall, newest on the right, with one cell per check. Its accessible name is the one-line summary ("Last 20 checks: 19 passed, 1 failed; latest passed"). Under 20 checks, it shows only the real checks and says "4 checks so far". | Must |

### 4.3 The five states

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-016 | **Online:** "✓︎ Online", detail "Answered in 41 ms" (or no detail without a response time). | Must |
| AC-017 | **Slow:** "▲︎ Slow", detail "Answered in 1.9 s. Slow means over 1 s." The threshold comes from `statusDegradedMs`. | Must |
| AC-018 | **Down:** "✕︎ Down", detail "Down for 6 minutes", "Down for at least 20 minutes" when every check in the window failed, or no detail when there are no checks. It uses `outageSince` and `outageDuration`, so the panel, the tile and the Health chip always agree. | Must |
| AC-019 | **Not monitored:** "?︎ Not monitored", then "homepad doesn't check this app, so there's no history." Admins also see "To start checking it, add a Gatus key when you edit the app." Members see "An admin can turn on checks for it." No uptime, checks or response time sections, and no empty boxes. **Open app** stays. | Must |
| AC-020 | **Unknown:** "?︎ Unknown", then "homepad has no result for this app yet. That's normal for a few minutes after a check is added. If it lasts, Gatus may not know this app's key." Any checks it does have are shown as for a monitored app. | Must |
| AC-021 | The status is never colour alone: each state has its symbol and word. Symbols carry U+FE0E. | Must |

### 4.4 Placement, keyboard and touch

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-022 | At 640px and wider the popover is never clipped by the viewport or by any group or grid: it stays at least 8px inside the viewport, flips above when there's no room below, and shifts sideways at the left and right edges. Its width is min(340px, 100vw − 32px). | Must |
| AC-023 | Below 640px the sheet is full width, at most 85% of the viewport height, with the Close button and **Open app** always on screen (pinned header and footer; the list scrolls). | Must |
| AC-024 | Opening moves focus into the panel (to its title, `tabindex="-1"`). Tab goes Close → list → Open app. Escape, Close, or a press outside closes it, and focus returns to the button that opened it. | Must |
| AC-025 | On the popover, Tab past the last control closes it and moves on to the next tile, so the popover never traps keyboard users. The sheet traps focus while open (it is modal). | Must |
| AC-026 | Every control in the panel is at least 44 × 44px on a coarse pointer and 36px tall on a fine one. Text meets 4.5:1 and the strip's cells 3:1 against the panel, light and dark. | Must |
| AC-027 | Scrolling the page with the popover open keeps it anchored to its tile; if the tile scrolls out of view, the popover closes. | Should |
| AC-028 | Under `prefers-reduced-motion: reduce` nothing in the feature animates. | Must |

### 4.5 Control rule and roles

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-029 | One shape per control: the status button is the symbol (or the status line) itself, with no badge, pill or dot inside it. **Open app** is a registry Button. Nothing in the panel is a badge inside a button. | Must |
| AC-030 | Every interactive piece has a browser test that its box is the same before and after each state change: the status button (rest, hover, focus, open, status changes Online → Down → Slow), Close, the list area (scrolled or not) and Open app. | Must |
| AC-031 | The panel's outer size doesn't change when the status changes while it is open, between any two monitored states. | Must |
| AC-032 | Kids get no panel (Q2): a kid's status stays the inert symbol it is today, with no button, no tab stop, and no panel code loaded. | Must |
| AC-033 | There is no "Open in Gatus" (Q3), and the Gatus address still never reaches the browser (`TestNoGatusURLInAnyResponse`, `no-gatus-leak.spec.ts` stay green). | Must |

### 4.6 Budgets and housekeeping

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-034 | The entry chunk stays inside `bundle-budget.test.ts` (105,000 B JS, 20,500 B CSS gzip). The panel is its own chunk. | Must |
| AC-035 | No new CSP exception, no inline `<style>`; `csp.spec.ts` stays green. | Must |
| AC-036 | The stale comments in `src/api.ts` and `src/grid/tileStatus.ts` that say `responseTimeMs` isn't sent are corrected in the build PR. | Should |
| AC-037 | `GET /api/services` sends `durationMs` and `slow` on each check (§5.2). Slow passes show as ▲ amber cells in the panel's strip **and** the tile's strip, and as "▲︎ Slow" rows in the list. | Must |

## 5. Data model and API

### 5.1 What the panel reads

All from the `Service` the page already has, plus two values it already loads.

| Field | Type | Used for |
|---|---|---|
| `status` | `'UP' \| 'DEGRADED' \| 'DOWN' \| 'NOT_MONITORED' \| 'UNKNOWN'` | The state (§4.3) |
| `uptimeChecks` | `{ success: boolean; timestamp: string; durationMs?: number; slow?: true }[]` (≤ 20, oldest first; the last two fields are new, §5.2) | Strip, list, "Last check", Down detail |
| `uptimeWindows` | `Record<'24h' \| '7d' \| '30d', number>` (0–1, any may be missing) | The three uptime numbers |
| `responseTimeMs` | `number \| undefined` | "Answered in …" and "Response time" |
| `clickAction` | `'new_tab' \| 'same_tab' \| 'iframe'` | **Open app** |
| `statusDegradedMs` (system config) | `number` | The Slow detail |
| `lastUpdatedAt` and staleness (services context) | `number \| null` | The "Updated" line |

A pure helper builds what the panel draws, so it can be unit-tested without the DOM:

```ts
// src/grid/statusPanelModel.ts
type PanelModel = {
  tier: 'ok' | 'slow' | 'down' | 'unknown' | 'none';
  glyph: string; word: string;          // from tileStatusParts
  detail: string | null;                // §4.3 copy
  windows: { key: '24h' | '7d' | '30d'; label: string; value: string | null }[];
  responseTime: string | null;          // formatLatency
  lastCheck: { time: string; ago: string } | null;
  checks: { time: string; passed: boolean; slow: boolean; ms: string | null }[]; // newest first
  empty: 'not-monitored' | 'unknown' | null;
};
```

### 5.2 API change (Q4 = A, approved)

`GET /api/services`: each entry of `uptimeChecks` gains two fields. This is additive: no new endpoint, no migration, and clients that ignore the fields are unaffected.

```json
"uptimeChecks": [
  { "success": true, "timestamp": "2026-12-05T13:39:02Z", "durationMs": 41 },
  { "success": true, "timestamp": "2026-12-05T13:44:02Z", "durationMs": 1930, "slow": true },
  { "success": false, "timestamp": "2026-12-05T13:49:02Z" }
]
```

- `durationMs`: the check's response time in whole ms. **Left out** (not 0) when Gatus gave no duration, as `responseTimeMs` already does.
- `slow`: `true` when the check passed but took longer than the Slow threshold. Left out otherwise. The poller works it out in `FetchAll` with the same rule and the same threshold as the status (strictly greater; threshold 0 turns it off), so a check's mark and the tile's status can't disagree. A threshold change applies from the next poll.
- Kids get the same fields (they already get `uptimeChecks`).
- The demo snapshot has durations, so the demo shows slow checks too.
- Size: about 30 more bytes per check, 20 checks per app. For 50 apps, about 30 kB more JSON before gzip on each poll.
- `sameChecks` in `src/services.tsx` compares the new fields, so a change in duration alone updates the panel.
- With the slow mark, the tile's strip can show slow passes as ▲ amber cells too. This spec does that, since the `StatusMeter` already has a `slow` state and a Slow tile with an all-green strip reads wrong.

### 5.3 "Open in Gatus"

Not in 18.16.0 (Q3 = A). homepad keeps its rule that the browser never reaches Gatus. If it comes back later, it needs its own spec: an admin-typed public status page address, never the poller's address.

## 6. UI behaviour

### 6.1 States

- **Loading:** none in the panel (D-3). Before the grid loads there are no tiles to press. If the panel's chunk is still loading when someone presses, the button shows its pressed fill until the panel opens; nothing moves.
- **Empty:** Not monitored and Unknown (§4.3), with honest copy and no empty boxes.
- **Error:** status can't be refreshed (Gatus or the API unreachable): the panel shows the last data it has and the stale line (AC-014). A chunk load error shows the existing chunk-error card.
- **Success:** Online, Slow, Down with their history.

### 6.2 Copy

| State | Heading | Detail |
|---|---|---|
| Online | ✓︎ Online | Answered in 41 ms |
| Slow | ▲︎ Slow | Answered in 1.9 s. Slow means over 1 s. |
| Down | ✕︎ Down | Down for 6 minutes / Down for at least 20 minutes |
| Not monitored | ?︎ Not monitored | homepad doesn't check this app, so there's no history. |
| Unknown | ?︎ Unknown | homepad has no result for this app yet. |

Labels: "Uptime", "24 hours", "7 days", "30 days", "Response time", "Last check", "Last 20 checks" (or "4 checks so far"), "Open app", "Close".

### 6.3 Sizes that don't move

Each monitored section has a fixed height: header 56px, status 48px, uptime 64px, response and last check 48px, strip 16px plus its 20px caption, list 5 × 36px (iPad and desktop) or 8 × 44px (phone), footer 60px. The Not monitored and Unknown panels are shorter, but a panel only changes between those and a monitored one when an admin adds or removes a key, which is a different app setup, not a status change.

### 6.4 Screenshot checkpoints

| Step | Description | Path |
|------|-------------|------|
| 1 | Large tile, Down, popover open below the status, 1440 light | `tests/screenshots/status-history/step-01-large-down-1440-light.png` |
| 2 | Compact tile at the right edge, popover shifted inside, 820 dark | `tests/screenshots/status-history/step-02-compact-edge-820-dark.png` |
| 3 | Phone sheet, Slow, 390 light | `tests/screenshots/status-history/step-03-sheet-slow-390-light.png` |
| 4 | Not monitored, member, 820 light | `tests/screenshots/status-history/step-04-not-monitored-820-light.png` |
| 5 | Unknown, 390 dark | `tests/screenshots/status-history/step-05-unknown-390-dark.png` |

## 7. User test cases

### TC-001: Open the panel from a Down tile with the mouse

**Precondition:** Adult, 1440, Large density, Sonarr is DOWN with 14 passes then 6 failures.
**Steps:**
1. Hover the ✕︎ on Sonarr's tile.
2. Click it.
**Expected Result:** The tile doesn't move. A popover opens below the ✕︎ with "✕︎ Down", "Down for 30 minutes" (6 checks × 5 min), three uptime numbers, the response time, the strip and the list. No new tab opens.
**Screenshot Checkpoint:** `tests/screenshots/status-history/step-01-large-down-1440-light.png`
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "a press on the status opens the panel and not the app"

### TC-002: The rest of the tile still opens the app

**Precondition:** As TC-001, for each click action (new tab, same tab, overlay).
**Steps:**
1. Click the tile's name.
2. Click the icon.
**Expected Result:** The app opens exactly as in 18.15.1. No panel opens.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "the tile link is not intercepted"

### TC-003: Keyboard only

**Precondition:** Adult, 820, Compact.
**Steps:**
1. Tab to Sonarr's tile link, then Tab once more.
2. Press Enter.
3. Tab through the panel; press Arrow Down in the list.
4. Press Escape.
**Expected Result:** Step 1 lands on "Status for Sonarr: Down, 6 minutes". Enter opens the panel with focus on its title. Tab goes Close → list → Open app. The list scrolls. Escape closes it and focus is back on the status button.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "keyboard: open, move, scroll the list, close, focus returns"

### TC-004: Touch on a phone opens a sheet

**Precondition:** Adult, 390, touch, Compact (two tiles per row).
**Steps:**
1. Tap Immich's status line ("▲︎ Slow · 1.9 s").
2. Scroll the list.
3. Tap Close.
**Expected Result:** A sheet rises from the bottom with Close and Open app on screen. The list scrolls inside it. Close returns focus to the status line. The hit area measured 44px or more tall.
**Screenshot Checkpoint:** `tests/screenshots/status-history/step-03-sheet-slow-390-light.png`
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "phone: sheet with pinned header and footer"

### TC-005: All five states

**Precondition:** A fixture with one app in each state.
**Steps:**
1. Open each app's panel.
**Expected Result:** The heading and detail match §6.2. Not monitored shows the admin line to an admin and the member line to a member, and no uptime or check sections. Unknown shows its copy.
**Screenshot Checkpoint:** `step-04`, `step-05`
**Maps to:** `src/grid/statusPanelModel.test.ts` → "copy per state"; `tests/browser-gate/status-history.spec.ts` → "five states"

### TC-006: Never clipped at the grid's edges

**Precondition:** 820 and 1440, Large and Compact, light and dark; tiles in the first and last column of the first and last row; page scrolled so a tile sits near the bottom edge.
**Steps:**
1. Open the panel on each of those tiles.
**Expected Result:** The panel's box is fully inside the viewport with 8px to spare. It flips above when needed. No ancestor clips it.
**Screenshot Checkpoint:** `step-02`
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "edge placement: four corners, flip and shift"

### TC-007: Nothing moves

**Precondition:** 390, 820, 1440, each density.
**Steps:**
1. Measure every tile and the status button.
2. Hover, focus, open and close the panel.
3. Change Sonarr from UP to DOWN to DEGRADED by the mock API while the panel is open.
**Expected Result:** Every tile's box and the status button's box are unchanged at each step. The open panel's outer box and each section's box are unchanged across the status changes.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "same boxes before and after each state change"

### TC-008: Live update, including the uptime numbers

**Precondition:** Panel open on an app.
**Steps:**
1. The mock API returns new checks and new `uptimeWindows` on the next poll.
**Expected Result:** The strip, list, last check and the three uptime numbers update in place. Nothing is announced.
**Screenshot Checkpoint:** none
**Maps to:** `src/services.test.tsx` → "mergeStatuses copies uptimeWindows"; `tests/browser-gate/status-history.spec.ts` → "the open panel updates on a poll"

### TC-009: Arrange mode

**Precondition:** Adult in Arrange apps.
**Steps:**
1. Press the status symbol.
**Expected Result:** Nothing opens. The symbol isn't in the tab order. It looks the same as outside arrange mode.
**Screenshot Checkpoint:** none
**Maps to:** `src/grid/app-grid-status-history.test.tsx` → "inert while arranging"

### TC-010: Kids get no panel

**Precondition:** Kid session on the iPad.
**Steps:**
1. Tap a Down tile's ✕︎.
2. Tab through the board.
**Expected Result:** The app opens (the symbol has no hit area of its own). No status button is in the tab order. The panel chunk is never requested. The kid 403 recorder records nothing new.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/kid-board-ipad.spec.ts` → "no status panel for a kid"

### TC-011: Stale status

**Precondition:** The mock API stops answering for 16 minutes.
**Steps:**
1. Open a panel.
**Expected Result:** The last line reads "◷ Status may be out of date (last updated 16 min ago)". The rest shows the last data.
**Screenshot Checkpoint:** none
**Maps to:** `tests/browser-gate/status-history.spec.ts` → "stale line"

### TC-012: Screen reader text

**Precondition:** Any monitored app.
**Steps:**
1. Read the button, the panel, the strip and the list with the accessibility tree.
**Expected Result:** Button name per AC-003. Dialog name "{app} status". Strip name is the summary. The list has 20 rows in words. axe finds no serious or critical issues and `color-contrast` is 0, light and dark, at 390, 820, 1440.
**Screenshot Checkpoint:** none
**Maps to:** `src/grid/status-panel-a11y.test.tsx` (jest-axe); the capture run

### TC-013: Slow checks in the history

**Precondition:** API returns `durationMs` and `slow` per check.
**Steps:**
1. Open Immich's panel.
**Expected Result:** Slow passes show as ▲ amber cells in the strip and as "▲︎ Slow · 1.9 s" rows in the list; the tile's strip shows the same cells.
**Screenshot Checkpoint:** `step-03`
**Maps to:** `api/internal/api/services_test.go` → `TestUptimeChecksCarryDurationAndSlow`; `tests/browser-gate/status-history.spec.ts` → "slow checks"

## 8. Edge cases

| Case | Expected behaviour |
|---|---|
| 1–19 checks | The strip and list show only the real checks; the caption says "N checks so far". |
| A check with a bad timestamp | The row shows the result with no time; never "Invalid Date". |
| No `uptimeWindows` at all for a monitored app | The three cells show "—" with "no data yet". |
| `responseTimeMs` missing | "Response time" shows "—"; the Online detail is left out. |
| The app is removed while its panel is open | The panel closes; focus goes to the next tile, or the group heading. |
| Status goes from monitored to Not monitored while open (an admin removed the key) | The panel switches to the Not monitored content. This is the one case where its height changes. |
| Status filter "Show only these" hides the tile while open | The panel closes and focus goes to the filter bar. |
| Two tiles for the same app (Favorites copy and the original) | Each has its own button; one panel at a time (D-8). |
| Very long app name | The title truncates with an ellipsis; the full name is in the dialog's name. |
| Widget line on a Compact tile (the status line shows numbers) | The line is still the button; its name still says the status (AC-003). |
| Kid board at Large on the iPad | No panel (Q2); the tile opens the app from anywhere. |
| Page zoom 200% | The popover keeps its 8px inset; if the viewport is under 640 CSS px it becomes the sheet. |

## 9. Dependencies and infrastructure

- SPEC-design-system-v2-migration: StatusMeter, tile tiers, FormDialog's sheet pattern, Caleb's control rule (§3.1).
- SPEC-health-triage: `outageSince`, `outageDuration`, the stale rule.
- Base UI Popover (already a dependency through the registry).

| Category | Requirement |
|----------|-------------|
| Environment variables | N/A |
| Registry images | N/A |
| Cloud quotas | N/A |
| Network reachability | N/A |
| CI status | Browser gate and e2e green; `Design system` workflow green |
| External secrets | N/A |
| Database migrations | None |

**Verification before implementation:** done 2026-12-05. Caleb's answers are recorded in §11 and the UX is approved.

## 10. Superseded and changed specs

| Spec | What changes |
|---|---|
| `uptime-sparkline.md` | **Superseded for the history.** Its "As built (18.6.0)" text is out of date: since R5 (#878) the strip is the `StatusMeter` history at 8px, cells share the row and a narrow tile shows only the newest checks that fit. Its status line now says so and points here. This spec is where tile history is specified from 18.16.0. Its AC-003 ("no amber state within the strip") is replaced: a slow pass is ▲ amber (Q4). |
| `cap4-sparkline-dot-tooltip.md` | AC-006 (keyboard route to each check) was withdrawn in #477. The panel's list (D-6) is that route. The hover tooltip on the tile stays. When this ships, #477 is recorded as fixed. |
| `uptime-windows.md` | The 24h / 7d / 30d numbers become reachable at every density, through the panel. The tile line still shows only at Large. The numbers now refresh on each poll (AC-012). |
| `cap6-uptime-display-toggle.md` | "Show uptime display" governs the tile only, never the panel (D-4). |
| `SPEC-242-per-tile-status-dot.md` | The status mark becomes a button for the roles that get the panel: it loses `pointer-events: none` and `role="img"`. Position, size and colour are unchanged. |
| `SPEC-tile-density.md` | OQ-6's "`responseTimeMs` is not sent" is out of date (it has been sent since the API filled it); AC-036 corrects the comments that repeat it. |
| `SPEC-design-system-v2-migration.md` §3.1 | Adds the status button to the control audit list. |
| `SPEC-health-triage.md` §4.3 | That spec left room for a chip to open "the new tile detail popover". This spec keeps the chips as they are: a chip still locates the tile, and the tile's status opens the panel. |
| `v1-launcher.md` A11 | Unchanged (Q3 = A: no "Open in Gatus"). |
| `docs/prd.md` Out of Scope | Changed as §2.1 says (2026-12-05). |

## 11. Decisions for Caleb

**Decided by Caleb on 2026-12-05.** He took the recommended answer on all four.

| # | Question | Decision (2026-12-05) | Options that were offered |
|---|---|---|---|
| Q1 | What do people press to open it? | **A: the status itself.** On Large tiles, the symbol in the top-left corner; on Compact and List, the status line and the check strip. The rest of the tile opens the app. | B: a small clock button on every tile. |
| Q2 | Do kids get the panel? | **A: no.** The kid board stays as it is. | B: a words-only kid panel ("Working" / "Not working right now"). |
| Q3 | "Open in Gatus"? | **A: not in 18.16.0.** The browser still never reaches Gatus. | B: an admin-set public status page link, for adults. |
| Q4 | Show which checks were slow? | **A: yes,** with the additive API fields `durationMs` and `slow` on each check (§5.2). Slow checks are ▲ amber in the panel and on the tile's strip. | B: pass/fail only, no API change. |

## 12. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-12-05 | 0.1.0 | Claude | First draft for M14: checked against 18.15.1, 36 ACs, 14 test cases, four decisions for Caleb. |
| 2026-12-05 | 0.2.0 | Claude | Approved: Caleb took A on Q1–Q4 and approved the UX. ACs resolved to the answers; AC-037 (slow checks on the wire and in both strips) added; TC-014 (Open in Gatus) and §5.3's setting removed; the PRD's Out of Scope line changed (§2.1). |
