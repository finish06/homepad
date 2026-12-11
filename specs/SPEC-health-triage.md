# Spec: Health as a triage surface

**Spec ID:** SPEC-health-triage
**Version:** 0.3.4
**Created:** 2026-11-28
**Author:** Claude (Caleb asked 2026-11-28 to build #720 next; this is the spec it needs first)
**Status:** Approved — Caleb took every recommended answer in §13 on 2026-11-29. **Shipped in 18.10.0** (2026-11-29) — web in #797; the #802 review follow-ups shipped in 18.11.0. §14a records where the build differs from this text. Kare's design sign-off (§14) is still open.
**Repo:** `Code/homepad` (web app only; no API change)
**Issues:** #720 (health panel as a triage surface). Takes in #726 item 2 (incident focus mode) without the auto-enter, as Caleb asked on #720. #719 (per-tile status popover) is separate; §4.3 says how the two meet.
**Target version:** 18.10.0 (minor: additive UI, no API or data change)
**Milestone:** none yet

---

## 1. Overview

When something breaks, the health widget says "3 services need attention". It does not say which three. You have to scan the grid for red dots.

This spec adds two things to the health widget:

1. **Attention chips.** A row under the panel names each service that is down or slow: "Sonarr · down 6m", "Immich · slow 2.4 s". Up to three show. The rest fold into "+2 more". Pressing a chip scrolls to that app's tile and marks it.
2. **"Show only these".** A switch at the end of the row. When on, the grid shows only the apps that are down or slow. A bar above the grid says so and has "Show all apps". It turns itself off when nothing needs attention any more, when status goes stale, or when you start arranging apps. It is never saved.

Both use data the page already has. There is no new request, no new API field and no migration.

Not in this spec: a "calm" one-line panel when all is well (OQ-1), and entering the filter on its own when an outage starts (OQ-6).

## 2. Checked against the code

Checked at `e5b4054` (gitea/main, 18.9.0, 2026-11-28).

| Claim | What the code says |
|---|---|
| The panel counts down and slow services but doesn't name them | True. `StatusBar` works out `down`, `degraded` and `notMonitored` at `src/app/StatusBar.tsx:155-158` (the issue's `151-159` has moved) and `attention = down + degraded` at `:163`. The headline is "N services need attention" (`:239-241`). Names appear only inside the quick-peek popover, after a press on the "N DOWN" count chip (`:252-264`, `:284-287`, `:511`). |
| "Attention" means DOWN or DEGRADED | True. One rule, `isDown` (`src/lib/statusBands.ts:45-47`: band 2, DOWN and DEGRADED). The "N DOWN" count chip (`StatusBar.tsx:38-42`) and each box header's "N down" badge use it. UNKNOWN and NOT_MONITORED are band 1 and never count. |
| The panel has states that must not be hidden | True. `variant` is `loading`, `not-monitored`, `stale`, `attention` or `operational`, in that order (`StatusBar.tsx:206-214`). STALE is "the newest data is past 15 minutes" (`:179`, `staleness` at `:66-70`) and stands the verdict down. Not monitored is "no service is monitored" (`:172`) and can only happen when `attention` is 0 (`:169-171`). |
| Hiding the details hides the count chips | True. `showDetails` (from the `healthDetails` key) unmounts the chips, meter and legend (`showMetrics`, `StatusBar.tsx:250`; tests `StatusBar.test.tsx:327-337`). SPEC-health-widget AC-020's "no chips" means these count chips. |
| The health card keeps its height while loading | True (SPEC-health-widget §4.5, #745, #771). While loading it holds the details area empty (`StatusBar.tsx:401-423`) and the headline and subline hold a reserve line (`:62-63`, `index.css:654-670`). The gate measures it for an "operational" fleet only (`tests/browser-gate/widget-area.spec.ts:134-193`). |
| The widget area's layout | True. At 1440px and wider: one row, clock 220px, weather 300px, health takes the rest (`index.css:474-484`). Below 1440px health is full width (`flex: 1 1 100%`, `:468-473`). The card is a two-column grid, verdict and metrics (`:493-499`), one column at 720px and below (`:500-506`) or when the card is under 640px wide (`:508-517`). |
| There is no dashboard toolbar | True. The issue suggests a toggle "in the dashboard toolbar". That row was removed by SPEC-density-to-my-settings AC-006 (comment at `App.tsx:504-510`). The only bar above the grid is the admin's edit-mode banner (`App.tsx:490-503`). So the switch lives in the health widget (§4.4). |
| Down time can be worked out from data we have | **Partly.** Each service carries `uptimeChecks`: the newest 20 Gatus checks, `success` and `timestamp` only, oldest first (`api/internal/api/services.go:44-47`, `:78-81`; the cap is `maxResults = 20`, `api/internal/gatus/poller.go:51`). The tile already shows "Offline · 6 min" from them: minutes since the newest successful check (`offlineMinutes`, `src/grid/tileStatus.ts:20-35`). When all 20 checks failed it shows just "Offline". There is **no** "down since" field. §5 has the detail. |
| Slow time cannot | True. A check is DEGRADED when it succeeded but took longer than the "Slow" threshold (`poller.go:156-166`). The wire view of a check has no duration (`services.go:78-81`), so the web app can't tell when slowness started. It does have the latest response time, `responseTimeMs` (`services.go:52-57`, `:507-521`), which `GET /api/services` always sends for a DEGRADED service, because DEGRADED needs a duration over the threshold (`poller.go:163`, `responseTimeMsFor` at `services.go:509-521`). **But the browser keeps the first load's value:** `mergeStatuses` (`src/services.tsx:94-125`) copies `status`, `uptimeChecks` and `widget` from each poll, not `responseTimeMs`. So a service that was UP at 41 ms on load and goes DEGRADED on a poll still reads 41 ms. The create and edit responses (`services.go:204-216`, `:279-293`) carry no `responseTimeMs` either, and App.tsx puts them in the list as they are (`App.tsx:325-327`, `:375-388`). §5 fixes the first; the second lasts until the next poll. The tile shows latency as "Slow · 2.4 s" (`tileStatus.ts:43-46`). |
| Tiles can be found by service id | True. Each tile's wrapper is `.app-grid-tool-wrap[data-service-id]` (`AppGrid.tsx:1809-1814`). App.tsx already finds a tile that way to move focus (`App.tsx:357-373`). The "Recently opened" row uses `data-service-id` too (`AppGrid.tsx:1700`), so a lookup must stay inside `[data-testid="app-grid"]`. |
| A folded box draws no tiles | True. `BoxCard` renders `null` for the body of a folded box (`AppGrid.tsx:1197-1198`). Folds are saved per user (SPEC-group-header-collapse §3.5). Kids have no folds (`canFold`, `AppGrid.tsx:680`). The box title is focusable by script (`tabIndex={-1}`, `:1084`). |
| The grid has one loading flag and a shape cache | True. `loading` (`AppGrid.tsx:394`). The skeleton draws the last shape written by `scheduleShapeWrite`, which runs only when `canWriteShape` (`:460-465`). A filtered grid must not write its shape, or the next load's skeleton would be the filtered one. |
| Arranging is any user's mode | True since v29. `editMode` is "Arrange apps" for everyone; `editing` is the admin half (`AppGrid.tsx:669-677`). |
| Polls | The web app reads `/api/services` every 60 s for adults, 20 s for kids (`src/services.tsx:17-20`). The API polls Gatus every 30 s (`api/cmd/homepad-api/main.go:101`). |
| Demo mode is API-only | True. `HOMEPAD_DEMO` changes the API (SPEC-demo-mode). The web app has no demo flag. The demo reads a static copy of Gatus that has `results` only (SPEC-demo-mode §3), checked every 5 minutes. |
| PRD scope | `docs/prd.md:92-95` keeps "per-service metrics dashboards" out: no charts, history or detail pages. Chips and a filter reuse status the panel already shows. They add no history, chart or page. This spec stays inside the PRD. |
| Budgets | `ENTRY_JS_GZIP_BUDGET = 105_000`, `ENTRY_CSS_GZIP_BUDGET = 20_500` (`tests/infra/bundle-budget.test.ts:159-160`). `StatusBar` and `AppGrid` are in the entry chunk. |

## 3. Scope

### In scope

- Attention chips in the health widget, with "+N more".
- Pressing a chip finds the tile: scroll, focus, a short highlight. A folded box opens first.
- "Show only these": a session-only grid filter, a bar above the grid, and the rules that turn it off.
- One helper for "how long has this been down", shared by the chip and the tile's status line.
- Reserved space so the chips never move the page on load.

### Not in scope

- **A calm one-line panel** when all is well (#720's 4th bullet). OQ-1.
- **Auto-enter** the filter on a new outage (#726 item 2). OQ-6.
- **A tile detail popover** (#719). Chips scroll to the tile now; #719 can add "and open its popover" later.
- **A "down since" field from the API.** OQ-8. Not needed for this build.
- UNKNOWN services as chips. UNKNOWN is "can't tell", not "broken" (`statusBands.ts:8-11`).
- Any change to toasts, the alert bell, tile dots, box-header bars or the quick-peek popover.
- A new hidden-widgets key (OQ-3), settings rows, or anything saved.

## 4. Design

### 4.1 Which services get a chip

A service gets a chip when `isDown(status)` is true: DOWN or DEGRADED. This is the same set as the headline count, the "N DOWN" chip and the box badges. So the number of chips plus "+N more" always equals the headline's N.

**Order** (OQ-2):

1. DOWN before DEGRADED.
2. DOWN: the newest outage first, by `since` (§5), latest first. For a failed window (`atLeast`), `since` is the oldest check, so the outage is at least that old; it sorts by that time like any other, not after every known start. Gatus intervals are per endpoint, so a 1-minute service that reads "down 20m+" can be newer than a 5-minute one that reads "down 1h". On the same `since`, a known start goes before `atLeast`. A DOWN service with no checks at all goes last among DOWN.
3. DEGRADED: the slowest first (`responseTimeMs`, high to low). A missing latency counts as 0. That happens only for an app added or edited in this session, until the next poll (§2); it is not a state of its own.
4. Ties: by name, `localeCompare`, so chips don't swap places from poll to poll.

**What each chip shows:** a status dot, the name, and a short state.

| Status | Short state | Example | Screen reader hears |
|---|---|---|---|
| DOWN, under 1 minute (known start or a failed window), or no checks | `down` | Sonarr · down | "Go to Sonarr, down" |
| DOWN, known start | `down 6m`, `down 2h`, `down 3d` | Sonarr · down 6m | "Go to Sonarr, down for 6 minutes" |
| DOWN, the whole window failed | the time since the **oldest** check, floored, plus `+` | 1-minute interval: Sonarr · down 20m+. The demo's 5 minutes: Sonarr · down 1h+ | "Go to Sonarr, down for at least 20 minutes" / "… at least 1 hour" |
| DEGRADED | `slow 2.4 s` (`formatLatency`) | Immich · slow 2.4 s | "Go to Immich, slow, 2.4 seconds" |

The "+" label never hard-codes a window. The window is 20 checks, and Homepad doesn't set the check interval (§5), so the number is whatever the oldest check's age is.

With no latency (the short case in the order above), the DEGRADED chip reads just `slow`, the same way the tile reads just "Slow" today. That is the existing `formatLatency`-or-nothing rule in `tileStatusLine`, not a new branch.

- Minutes under an hour, whole hours under a day, then whole days. Floors, never rounds up.
- The dot and the short state use the status colours: `--v-down` for DOWN, `--v-degraded` for DEGRADED. The words "down" and "slow" carry the meaning, so colour is never the only signal.
- The duration counts up with the panel's existing one-second clock (`StatusBar.tsx:115-121`). It changes at most once a minute.
- Long names cut off with "…". The full name is in the button's accessible name and its `title`.

**Cap:** 1 named chip at 480px and below, 2 at 481–1023px, 3 from 1024px (#816: a chip must keep room for its name). The cap comes from `matchMedia('(max-width: 480px)')` and `matchMedia('(max-width: 1023px)')`, read during render (so the first paint has the right count) and subscribed with `useSyncExternalStore` (so rotating a tablet or narrowing a window across a band edge changes the cap at once, not on the next unrelated render). A name shows whole or at least 64px; past that floor the short state is cut rather than drawn past the pill (#816). Past the cap, one more chip reads "+N more" (screen reader: "and N more"). It opens the existing quick-peek popover for the DOWN bucket, which lists every down or slow service as a link.

**Two triggers, one popover.** With details shown, the "N DOWN" count chip and "+N more" both open the DOWN bucket. Today StatusBar keeps one `peek` (the bucket) and one trigger ref per bucket (`triggerRefs.current[peek]`), so the two would overwrite each other. The popover therefore remembers **which element opened it**, kept apart from the bucket: a `peekOpener` (`'count'` or `'more'`) beside `peek`, and its own ref for "+N more".

- Escape closes the popover and returns focus to the opener.
- Only the opener has `aria-expanded="true"`. The other trigger stays `false`.
- Pressing the opener again closes it. Pressing the other trigger while it is open keeps it open and makes that one the opener.
- An outside click that lands on either trigger is not "outside".

### 4.2 Where the row sits

The row is a new last row of the `.health` card, full width, below the verdict and the details:

- Two columns (card 640px wide or more): verdict | details, then the row across both.
- One column (720px and below, or a narrow card): verdict, details, row.
- Details hidden: verdict, row.

DOM order is the visual order at every width, so tab order matches what you see. The v16 artboard (`docs/design/v16-ui/Main.dc.html:57-65`, deleted in #945; still in git history) puts the chips under the headline, in the verdict column. That column is about 380px wide in our build at 1440px, too narrow for three chips and the switch. So the row moves to the bottom. Kare signs off the look (§14).

**One line, fixed height.** The chips and "+N more" never wrap. Each chip shrinks by cutting its name. Each chip button is at least 44px tall (v19), with the 30px pill from the artboard drawn inside it. Above 720px, "Show only these" sits at the end of the same line. At 720px and below it goes on its own second line. So the row is always one line (44px) above 720px and two lines (96px) at 720px and below. Kids have no switch (§4.6), so a kid's row is one line everywhere.

**No layout shift on load (#745).** The row appears only when something needs attention, so on load it could push the grid down. To stop that:

- After each services load, the panel writes `homepad:health-attention` = `{ v: 1, user: "<id>", shown: true|false }`. `shown` is whether the row was drawn: `variant === 'attention'` (§4.5). It is **not** "attention count > 0": a STALE load with two services down draws no row, so it writes `shown: false`. `WidgetArea` passes the user id through.
- While services load, if that cache says `shown: true` for this user, the panel holds the row's space: an invisible row of the same height, out of the a11y tree, like today's `.health-reserve` (`StatusBar.tsx:401-423`).
- If the cache is wrong (first visit, or an outage started or ended since the last visit), the card grows or shrinks once. That is news, not a load jump: SPEC-health-widget §4.5 allows it for states that add a row only when there is news.
- A storage throw means no cache and no reserve. Nothing breaks.

Mid-session, a new outage adds the row and a recovery removes it. That moves the page, which is expected: it is the news.

### 4.3 Pressing a chip

Pressing a chip (click, tap, Enter or Space) finds the tile:

1. **Find the tile** inside `[data-testid="app-grid"]` by `data-service-id`. Never the Recently opened row.
2. **If its box is folded**, open the box first, the same as pressing its chevron. This change is saved, like any chevron press (OQ-4). The grid's live region says "Media expanded." as today. **Not while "Show only these" is on:** then every box is already drawn open over the saved set, so this step is skipped. No PUT, no announcement, and the saved fold set doesn't change (AC-012).
3. **Scroll** it to the middle of the screen (`scrollIntoView({ block: 'center' })`). Smooth, or instant under reduced motion. The sticky header can't cover a centred tile.
4. **Focus** the tile's link with `preventScroll: true`.
5. **Mark it** for 2 seconds: a ring in the accent colour (`.is-located`, on the tile wrapper). Under reduced motion the ring just appears and goes, with no fade or pulse. A mouse click doesn't trigger `:focus-visible`, so the ring is what shows a mouse user where the tile is.

If the tile is gone (the app was removed, or it recovered while the filter is on), nothing happens and focus stays on the chip.

How it is wired: `App.tsx` holds a `locate` request (`{ serviceId, seq }`) and passes it to `AppGrid`. The panel gets an `onLocate(id)` callback through `WidgetArea`. `AppGrid` does the find, unfold, scroll, focus and mark, because it owns the folds.

**#719 later.** When the tile popover exists, a chip may also open it. That is #719's call, not this spec's.

### 4.4 "Show only these"

A toggle button at the end of the chip row: "Show only these", `aria-pressed`. It shows only when the row shows (§4.5) and only for adults.

**When on:**

- The grid shows only tiles where `isDown(status)` is true. Boxes with none are left out. The Uncategorized box is kept if it has one.
- Every remaining box is drawn open, whatever the saved folds say. Chevrons are hidden, so a fold can't be saved from a filtered view. The saved fold set doesn't change.
- The Recently opened row, the admin's "+ Add box" and the empty-box buttons are hidden.
- Each box keeps its saved width. Layout rules (SPEC-pane-fill-reflow) run on the boxes that are left.
- The grid writes no shape to the skeleton cache (`canWriteShape` is false), so the next load draws the full grid's shape.
- A bar shows at the top of the grid section, where the edit-mode banner goes: "Showing only apps that need attention." and a "Show all apps" button. It has no number in it, so it can never disagree with the headline. It is `role="status"`, so turning the filter on is announced.
- Polls keep running. A service that recovers leaves the filtered grid on the next poll. A new outage joins it.
- ⌘K search, the launcher, toasts and the bell are unchanged. They still see every app.

**It turns off when:**

| What happens | Announced (polite) |
|---|---|
| You press "Show only these" again, or "Show all apps" in the bar | "Showing all apps." |
| Nothing needs attention any more (`attention` reaches 0) | "Everything is back up. Showing all apps." |
| The panel goes STALE | "Status is out of date. Showing all apps." |
| The panel goes not monitored (nothing is checked any more) | "Status is not being checked. Showing all apps." |
| You turn on "Arrange apps" | none (the arrange banner speaks for itself) |
| The health widget stops showing (you hide it, or the household turns it off) | "Showing all apps." |
| The page reloads, or you sign out | none |

The announcements go in one `sr-only` `role="status"` region that App.tsx owns (`attention-filter-announce`).

**Who decides.** App.tsx does not work out staleness, `variant` or `attention` itself. StatusBar already derives them (`StatusBar.tsx:155-214`), so it reports them up: a new `onVariant({ variant, attention })` prop, called from an effect whenever either changes, passed through `WidgetArea`. App's off rules read only that: `variant` becomes `stale` → the STALE row; `variant` becomes `operational` → the "attention reaches 0" row; `variant` becomes `not-monitored` → its own row, never "Everything is back up", because nothing is. `loading` (a reload in progress) changes nothing. So a later change to the stale threshold or the verdict order moves the filter with the panel, and the guard (AC-025) can't drift.

**Not saved** (OQ-5). The filter is React state in `Home` (`App.tsx`). It is not in storage, the URL or the account. A reload shows the full grid. This keeps #720's rule: "filters the grid without changing data or persisting a layout change".

**Arranging.** The switch is hidden while arranging. You can't drag in a filtered grid, so a box can never be moved relative to boxes you can't see.

**Focus.** Turning the filter on or off leaves focus on the button you pressed. If "Show all apps" in the bar was pressed, focus goes to the "Show only these" switch if it still shows, else to the first box title.

**Focus when it turns itself off.** When the last service recovers or the panel goes STALE, the row and the bar unmount, and with them the switch or "Show all apps" that may hold focus. If focus was on either (or anywhere in the row or the bar) at that moment, it moves to the health card's headline (`health-headline`, given `tabIndex={-1}` so a script can focus it and Tab doesn't stop on it). The headline then reads the new verdict ("All systems operational" or "Status is 16 minutes old"), and `attention-filter-announce` says the §4.4 line. If focus was anywhere else, it stays where it is. It never drops to `<body>`. The same holds when a recovery alone removes the row while the filter is off and focus is on a chip.

**Focus when one chip goes and the row stays.** A poll can remove the chip (or "+N more") that holds focus while others still need attention: Sonarr recovers, two others are still down. Focus then moves to the row's first chip. The row's own state is not announced (it is `aria-live="off"`); the headline count changes as today.

### 4.5 When the row shows

The row (chips, "+N more" and the switch) shows only when **all** of these hold:

- the health widget shows for this person (`visible.health`, `src/widgets/visibleWidgets.ts:27-37`);
- services have loaded and the list isn't empty;
- `variant` is `attention`. So: not loading, not stale, not "not monitored", and `attention > 0`.

So:

| State | Row |
|---|---|
| Loading | Held empty if the cache says the row was shown last time (§4.2); else nothing. |
| No services yet | None. |
| Not monitored | None. `attention` is always 0 here (`StatusBar.tsx:169-171`). The "Connect a status source" notice is unchanged. |
| Operational | None. |
| Attention | Shows. |
| STALE | **None** (OQ-7). The verdict has stood down: "Status is 16 minutes old" with Retry. Chips would keep counting "down 22m" from data the panel just said it can't vouch for. The count chips and the faded meter stay as today. The filter turns off. |

**The guard rule** (Caleb on #720: "the important one"): nothing in this spec may hide or replace the STALE verdict, Retry and its note, the not-monitored verdict, or "Connect a status source" and "Not now". The row never shows in those states, and the filter is off in them. A browser-gate test checks this (AC-025).

### 4.6 Hidden widgets, details, household and kids

| Case | What happens |
|---|---|
| Health hidden by the person, or off for the household | No panel, so no chips and no switch. A filter that was on turns off. Tile dots and box badges still show status (SPEC-health-widget AC-022). |
| `healthDetails` hidden ("Counts and meter" off) | **Chips and the switch still show** (OQ-3). The row sits under the counts line. The verdict-only panel stays short when all is well, and names what's wrong when it isn't. SPEC-health-widget AC-020's "no chips" stays true for the count chips. |
| Kid, health hidden (the default) | Nothing changes. |
| Kid, health shown | Chips show, for the kid's own apps (the served list is already filtered). Pressing one scrolls to the tile. No fold step: kids have none. **No "Show only these"** (OQ-9). The kid board stays one simple view. |
| `tiles` hidden | No effect. |

No new key goes in the hidden-widgets list. The list takes string keys, so a later `healthTriage` key needs no migration (SPEC-health-widget §11) if anyone asks to hide the row.

### 4.7 Demo mode

Nothing special. The web app doesn't know it is a demo.

- Demo checks run every 5 minutes, and the API keeps the newest 20. So a demo outage reads in 5-minute steps, and the window is about 100 minutes. Past that the oldest check is about 100 minutes old, so the chip reads "down 1h+" and the tile "Offline · 1h+" (#821).
- The demo board is 52 public sites, so it is usually all up and the row rarely shows there. Don't fake an outage in the seed to show the feature. The demo shows real status (SPEC-demo-mode §3).
- The filter is browser state, so the 6-hour reset has nothing to clear.
- No new route, so no new demo guard.

## 5. Data source: how long has it been down?

**There is no "down since" field anywhere today.** Not in `GET /api/services`, not in the API's Gatus snapshot, and not in the demo snapshot.

What exists:

- **`uptimeChecks`**: the newest 20 checks, `{ success, timestamp }`, oldest first. The status comes from the newest one in the same snapshot, so they always agree.
- **`responseTimeMs`**: the newest check's time, for DEGRADED.
- Gatus's own statuses response also has an `events` list (HEALTHY and UNHEALTHY, with times), per Gatus's API docs. Not checked against a live response. The API doesn't decode it (`poller.go:141-148`), and the demo snapshot drops it.

**This spec uses `uptimeChecks`, worked out in the browser.** One helper, `outageSince(service)` in `src/grid/tileStatus.ts`, replaces `offlineMinutes`:

- Look back from the newest check for the newest success. `since` is its timestamp. This is what the tile does today, so chip and tile agree. It overstates by at most one check interval. The real outage started somewhere between that success and the next check.
- No success in the window: `since` is the oldest check's timestamp and `atLeast` is true.
- No checks, or a bad timestamp: `null`.

The tile's status line ("Offline · 6m", Compact and List) and the chip both call it. That is the "two surfaces" rule: one function, so they can't disagree. Since #821 they also share the rollup (`outageDuration`: floored minutes, then hours, then days), so they say the same words. One small visible change: when the whole window failed, the tile reads the oldest check's age plus "+", where today it reads just "Offline" (OQ-7a). On a 1-minute interval that is about "Offline · 20m+"; on the demo's 5 minutes, about "Offline · 1h+".

How big is the window? 20 times the Gatus check interval. Homepad doesn't control that. At a 1-minute interval it is 20 minutes. At the demo's 5 minutes it is 100 minutes.

**Latency must come from the latest poll.** `mergeStatuses` (`src/services.tsx`) also copies `responseTimeMs` from each poll: set when the poll has it, removed when it doesn't, and compared in the "nothing changed" check. Without this, the chip (and the tile's "Slow · 2.4 s", and "Online · 41 ms") shows the first load's latency all session (§2). A latency change re-renders that tile, which is correct: the compact tile shows the number.

**Slow services show latency, not duration.** The wire view has no per-check duration, so the browser can't tell when slowness began. The artboard shows latency too ("Immich · slow 2.4s"), and latency is the more useful number for "slow".

**What a real since-time would need** (OQ-8, not this build): the API decodes Gatus `events` (or keeps its own record of when each status last changed) and adds `statusSince` (RFC 3339) and `statusSinceExact` (boolean) to each service. That would give exact times for DOWN and DEGRADED, and survive past the 20-check window. It is an additive API change. It needs a fallback for the demo, which has no events. Not needed to ship #720.

## 6. User stories

- **US-1.** As a member, when the panel says "2 services need attention", I see "Sonarr · down 6m" and "Immich · slow 2.4 s" without scanning the grid.
- **US-2.** As a member, I press "Sonarr" and the page scrolls to the Sonarr tile and marks it, even if its box was folded.
- **US-3.** As an admin during an outage, I press "Show only these" and see only the broken apps. When they come back, the full grid returns by itself.
- **US-4.** As a member who hid "Counts and meter", I still see which services are down.
- **US-5.** As a keyboard or screen-reader user, I can reach each chip, hear its name and state, and turn the filter on and off.
- **US-6.** As anyone, when status is out of date, the panel still says so plainly. No chip claims a fresh outage.
- **US-7.** As a parent, my kid's board looks the same as today.

## 7. UI states

| State | Panel | Grid |
|---|---|---|
| Loading, cache says no row | Today's loading card. | Skeleton. |
| Loading, cache says the row was shown | Today's loading card plus an empty row of the right height. | Skeleton. |
| Operational | No row. | Full. |
| Attention, 1–3 (1–2 on phone) | Chips, then the switch. | Full. |
| Attention, more than the cap | Chips, "+N more", the switch. | Full. |
| Filter on | Row as above; the switch is pressed. | Only down and slow tiles, boxes open, bar on top. |
| Filter on, last one recovers | Row goes. | Full grid; "Everything is back up. Showing all apps." |
| STALE | Today's STALE card, no row. | Full (the filter turned off). |
| Not monitored / No services | Today's card, no row. | As today. |
| Arranging | Row shows, without the switch. | Arrange mode, full. |
| Details hidden | Verdict, counts line, row. | As above. |
| Kid with health shown | Chips, no switch. | Full. |

## 8. Acceptance criteria

### Chips

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | A chip shows for each service where `isDown(status)` is true (DOWN or DEGRADED), and for no other. Named chips plus the "+N more" number equal the headline's N. | Must |
| AC-002 | Order: DOWN before DEGRADED; DOWN by `since`, latest first, a failed window sorting by its oldest check like any other (a known start first on a tie), then no checks; DEGRADED by `responseTimeMs` high to low (missing counts as 0); ties by name. The order is the same on every render with the same data. | Must |
| AC-003 | Each chip shows a dot, the name and the short state from the §4.1 table. Durations floor to minutes, hours or days. `atLeast` shows the floored time since the oldest check plus "+", with no fixed window; under 1 minute it is just "down" (chip) and "Offline" (tile), never "0m+". Latency uses `formatLatency`. | Must |
| AC-004 | Cap: 1 named chip at 480px and below, 2 at 481–1023px, 3 from 1024px (#816). Past the cap, "+N more" opens the DOWN quick-peek popover. The popover remembers its opener apart from its bucket: Escape returns focus to whichever of "+N more" or the "N DOWN" count chip opened it, and only that one has `aria-expanded="true"`. | Must |
| AC-005 | The chip's duration and the tile's "Offline · 6m" come from one helper, `outageSince`, and one rollup, `outageDuration` (#821). For the same service and clock, both give the same time in the same words ("6m", "2h", "1d"). With the whole window failed, both say "+" after the oldest check's age (OQ-7a). | Must |
| AC-005a | A poll's `responseTimeMs` replaces the one in the list (`mergeStatuses`); a poll without it removes it. A service that goes from UP at 41 ms to DEGRADED at 2400 ms reads "slow 2.4 s", not "41 ms". | Must |
| AC-006 | The duration on a chip moves with the panel's one-second clock and changes at most once a minute. No new timer, no new request. | Must |

### Locate

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-007 | Pressing a chip (click, tap, Enter, Space) scrolls that service's tile in `[data-testid="app-grid"]` to the middle of the screen, focuses its link, and marks it with `.is-located` for 2 seconds. A tile in Recently opened is never the target. | Must |
| AC-008 | If the tile's box is folded, the box opens first through the same path as its chevron (saved, announced), then AC-007 runs. While the filter is on, this step is skipped: no PUT and no announcement. | Must |
| AC-009 | Under reduced motion, the scroll is instant and the mark has no animation or transition. | Must |
| AC-010 | If the tile isn't on the page, pressing the chip does nothing and focus stays on the chip. No error. | Must |

### Filter

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-011 | "Show only these" is a button with `aria-pressed`, at the end of the row (its own line at 720px and below). Adults only. Hidden while arranging. | Must |
| AC-012 | When on, the grid shows only `isDown` tiles; boxes with none are left out; remaining boxes draw open with no chevron; Recently opened, "+ Add box" and empty-box buttons are hidden. The saved fold set and box widths don't change: no `PUT /api/me/collapsed-categories`, no catalog write. | Must |
| AC-013 | While on, the grid writes no skeleton shape. After a reload, the skeleton is the full grid's shape. | Must |
| AC-014 | While on, a bar at the top of the grid section reads "Showing only apps that need attention." with a "Show all apps" button, `role="status"`. | Must |
| AC-015 | It turns off on: the switch, "Show all apps", `attention` reaching 0, STALE, arranging, health no longer showing, reload. Each case in §4.4 makes its announcement in `attention-filter-announce`. The STALE and "reaches 0" cases come from StatusBar's `onVariant` report; App.tsx derives no staleness, variant or attention of its own. | Must |
| AC-016 | It is never stored: nothing is written to localStorage, sessionStorage, the URL or `/api/me` when it changes. | Must |
| AC-017 | While on, polls go on: a recovered tile leaves and a new outage joins on the next poll. ⌘K, toasts and the bell still cover every app. | Must |

### States, settings and roles

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-018 | The row shows only when health shows, services are loaded and not empty, and `variant` is `attention` (§4.5). | Must |
| AC-019 | With `healthDetails` hidden, the row still shows under the counts line, and the count chips, meter and legend stay unmounted (SPEC-health-widget AC-020). | Must |
| AC-020 | Kids: with health hidden, nothing changes. With health shown, chips show and locate works; there is no switch and no filter. | Must |
| AC-021 | With health hidden or off for the household, there are no chips, no switch, and no filter. | Must |

### Layout and loading

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-022 | The row is one line (44px) above 720px and two lines at 720px and below (one for a kid), at 390, 800, 1024, 1280, 1440 and 1920px, with 1, 3 and 6 services in attention and with 40-character names. No chip wraps. No horizontal page scroll. | Must |
| AC-023 | With a fleet that loads in attention and a cache that says the row was shown, the summed `layout-shift` from first paint to loaded is under 0.01, for admin and member, details on and off, at 390, 1440 and 1920px. The existing operational cases (`widget-area.spec.ts:134-193`) still pass. | Must |
| AC-024 | The panel writes `homepad:health-attention` after each services load with `shown` = the row was drawn (`variant === 'attention'`), not "attention > 0". It is read only when its `user` matches. A storage throw means no reserve and no error. | Must |

### Guard

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-025 | (Browser gate.) In STALE: the headline reads "Status is N minutes old", Retry shows for an adult, no row shows. In not monitored: "Status is not being checked" and "Connect a status source" show, no row shows. With the filter on, going STALE turns it off and every tile comes back. | Must |

### Accessibility

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-026 | The row is a list (`<ul aria-label="Services that need attention">`). Each chip is a `<button>` whose name is "Go to {name}, {state in words}" (§4.1 table). The visible short state is `aria-hidden` and the words are `sr-only`. | Must |
| AC-027 | The row is `aria-live="off"`, so the ticking duration is not read out inside the panel's `role="status"`. The headline count is still announced as today. | Must |
| AC-028 | Every chip, "+N more", the switch and "Show all apps" have a 44×44px target and a visible focus ring. The state text meets 4.5:1 contrast in light and dark. Colour is never the only signal. jest-axe finds no violations in each §7 state. | Must |
| AC-029 | Tab order: verdict actions, count chips (if shown), chips, "+N more", the switch. It matches what you see at every width. | Must |
| AC-029a | When the row or the bar unmounts on its own (attention reaches 0, STALE or not monitored) while focus is inside it, focus moves to `health-headline` (`tabIndex={-1}`), never `<body>`, and the §4.4 line is announced. When only the focused chip or "+N more" goes and the row stays, focus moves to the row's first chip. Focus elsewhere is not moved. | Must |

### Gates

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-030 | No new request and no API change. `routes_test.go` and every Go test pass untouched. | Must |
| AC-031 | Entry budgets are not raised and pass. The CSP is unchanged; no inline script or style. | Must |
| AC-032 | Existing specs stay green with only mock additions: `widget-area.spec.ts`, `health-bar-toggle.spec.ts`, `health-meter-banding-v24.spec.ts`, `app-grid-skeleton.spec.ts`, `app-grid-group-header-718.spec.ts`, `kid-board-ipad.spec.ts`, `tile-density.spec.ts`, and the unit suites for `StatusBar`, `HealthPanel`, `WidgetArea`, `AppGrid` and `tileStatus`. | Must |

## 9. Test cases

Each test fails before its change.

| TC | Covers | Test | Where | Kind |
|---|---|---|---|---|
| TC-001 | AC-001 | Fleet of UP, DOWN, DEGRADED, UNKNOWN, NOT_MONITORED: chips are exactly the DOWN and DEGRADED ones; chips + more = headline N. | `src/app/StatusBar.attention.test.tsx` (new) | Unit |
| TC-002 | AC-002 | Shuffled input gives one fixed order: DOWN newest `since` first (an `atLeast` 20 min old before a known start 60 min old), no checks, DEGRADED by latency (a missing one last), name ties. | `src/app/attention.test.ts` (new) | Unit |
| TC-003 | AC-003 | Labels: 30 s → "down", 6 min → "down 6m", 125 min → "down 2h", 3 days → "down 3d", window failed with the oldest check 20 min old → "down 20m+", with it 100 min old → "down 1h+", 2400 ms → "slow 2.4 s". | `src/app/attention.test.ts` | Unit |
| TC-004 | AC-004 | 5 in attention at 1280px: 3 chips + "+2 more"; at 390px: 2 + "+3 more". "+N more" opens `status-peek-popover`: it has `aria-expanded="true"`, the "N DOWN" chip `false`; Escape returns focus to "+N more". Opened from the count chip instead: Escape returns focus there. Count chip pressed while "+N more" holds it open: stays open, the count chip is now the opener. | `StatusBar.attention.test.tsx` | Unit |
| TC-005 | AC-005 | `outageSince` cases (newest success, no success, no checks, bad timestamp). For the same service and `now`, `tileStatusLine` and the chip show the same time in the same words. Window failed: tile "Offline · 20m+" with the oldest check 20 min old, "Offline · 1h+" with it 100 min old. Rollup (#821): 6 min "6m", 125 min "2h", 1560 min "1d", failed 1560 min "1d+". | `src/grid/tileStatus.test.ts` | Unit |
| TC-005a | AC-005a | `mergeStatuses`: UP 41 ms → DEGRADED 2400 ms carries 2400; a poll without `responseTimeMs` removes it; same status, checks, widget and latency still returns the same array. | `src/services.test.tsx` | Unit |
| TC-006 | AC-006 | Fake timers: the label moves from 6m to 7m after 60 s with no fetch. | `StatusBar.attention.test.tsx` | Unit |
| TC-007 | AC-007, AC-010 | Chip press focuses the right `tool-link` in `app-grid` (not Recently opened), adds `.is-located`, removes it after 2 s. Missing tile: focus stays on the chip. | `src/grid/app-grid-locate.test.tsx` (new) | Unit |
| TC-008 | AC-008 | Service in a folded box: the box opens, one `PUT /api/me/collapsed-categories`, "Media expanded." announced, then focus on the tile. Same with the filter on: focus on the tile, no PUT, no announcement. | `app-grid-locate.test.tsx` | Unit |
| TC-009 | AC-007, AC-009 | Real browser at 1440 and 390: after a chip press the tile is inside the viewport, below the sticky header. With `reducedMotion: 'reduce'`, no animation on `.is-located`. | `tests/browser-gate/health-triage.spec.ts` (new) | Gate |
| TC-010 | AC-011, AC-012 | Filter on: only `isDown` tiles; boxes without any gone; no chevrons, no Recently opened, no "+ Add box"; no PUT, no PATCH. Arranging: switch hidden. | `src/grid/app-grid-attention-filter.test.tsx` (new) | Unit |
| TC-011 | AC-013 | Filter on, then reload: `homepad.gridShape` still holds the full grid's boxes. | `health-triage.spec.ts` | Gate |
| TC-012 | AC-014, AC-015 | Each off-trigger in §4.4 turns it off and puts the right words in `attention-filter-announce`. STALE and "reaches 0" are driven through StatusBar's real `onVariant` (the clock moved past 15 min; a poll that clears attention), not a mock of App state. | `src/app/App.attention-filter.test.tsx` (new) | Unit |
| TC-013 | AC-016 | Spy on `Storage.prototype.setItem`, `history.pushState/replaceState` and `fetch`: toggling the filter writes nothing. | `App.attention-filter.test.tsx` | Unit |
| TC-014 | AC-017 | Filter on, poll: one service recovers (tile leaves), another goes down (tile joins). | `App.attention-filter.test.tsx` | Unit |
| TC-015 | AC-018 | No row in loading, empty, operational, not monitored and STALE. | `StatusBar.attention.test.tsx` | Unit |
| TC-016 | AC-019 | `showDetails={false}` with attention: row present; `health-meter`, `status-bar-up`, `.health-legend` absent. | `StatusBar.attention.test.tsx` | Unit |
| TC-017 | AC-020 | Kid with health shown: chips, locate, no `health-attention-only`. Kid default: no widget. | `src/app/statusbar-kid.test.tsx`; `tests/browser-gate/kid-board-ipad.spec.ts` | Unit, gate |
| TC-018 | AC-021 | `hiddenWidgets: ['health']` and household health off: no chips, no switch; a filter that was on turns off. | `src/app/WidgetArea.test.tsx` | Unit |
| TC-019 | AC-022 | Row height and one-line check at the AC-022 widths × counts × long names; no horizontal scroll. | `health-triage.spec.ts` | Gate |
| TC-020 | AC-023 | Extend SPEC-health-widget's AC-024 matrix in `widget-area.spec.ts` with an attention fleet (warm cache says `shown: true`). CLS under 0.01. | `tests/browser-gate/widget-area.spec.ts` | Gate |
| TC-021 | AC-024 | Cache written per user; another user's cache ignored; storage throw → no reserve. A STALE load with services down writes `shown: false`, and the next load holds no reserve. | `src/app/healthAttentionCache.test.ts` (new); `StatusBar.attention.test.tsx` | Unit |
| TC-022 | AC-025 | Guard: STALE (clock moved 16 min past the last read) and not monitored, with and without the filter on. Checks the words, Retry, the CTA, no row, and the full grid. | `health-triage.spec.ts` | Gate |
| TC-023 | AC-026, AC-027, AC-028 | Accessible names, `aria-live="off"`, 44px targets, contrast in light and dark, jest-axe in each §7 state. | `StatusBar.attention.test.tsx`; `health-triage.spec.ts` | Unit, gate |
| TC-024 | AC-029 | Tab through the panel at 390 and 1440: order matches screen order. | `health-triage.spec.ts` | Gate |
| TC-025 | AC-030, AC-031, AC-032 | `go test ./...` untouched; `bundle-budget.test.ts` and `frame-headers.test.ts` unchanged; named specs green with mocks serving DOWN/DEGRADED fleets with `uptimeChecks` and `responseTimeMs` (`tests/browser-gate/widgetMocks.ts`). | as named | Unit, gate |
| TC-026 | US-3 | e2e journey: two services down → press "Show only these" → only they show → both recover on a poll → full grid and the announcement. | `tests/e2e/health-triage.spec.ts` (new) | e2e |
| TC-027 | AC-029a | Focus on "Show only these" (filter on), then a poll clears attention: focus is on `health-headline`, the announcement is "Everything is back up. Showing all apps." Same with focus on "Show all apps" and the clock moved to STALE. Focus on a tile when it turns off: unchanged. Focus on the Sonarr chip, Sonarr recovers, two still down: focus on the first chip. | `App.attention-filter.test.tsx` | Unit |

Gates: `npm run lint`, `npm run build`, `npx vitest run`, `npm run test:gate`, `npm run test:e2e`.

## 10. File plan

| File | Change |
|---|---|
| `src/grid/tileStatus.ts` | `outageSince` replaces `offlineMinutes`; `tileStatusLine` uses it and adds "+" for `atLeast`. |
| `src/app/attention.ts` | New. `attentionList(items, now)`: filter, order, short state and spoken state. Pure, so it is tested alone. |
| `src/app/healthAttentionCache.ts` | New. Read and write `homepad:health-attention`. |
| `src/services.tsx` | `mergeStatuses` carries `responseTimeMs` (§5, AC-005a). |
| `src/app/StatusBar.tsx` | The row, "+N more" as a popover trigger with `peekOpener` kept apart from `peek` (§4.1), the switch, the loading reserve, the cache write (`shown`), `tabIndex={-1}` on the headline and the focus move when the row unmounts (AC-029a). New props: `userId`, `onLocate`, `attentionOnly`, `onAttentionOnly`, `canFilter`, `onVariant`. |
| `src/app/WidgetArea.tsx` | Pass the new props through, `onVariant` included. |
| `src/app/App.tsx` | `attentionOnly` and `locate` state; the off rules, driven by the `{ variant, attention }` StatusBar reports through `onVariant` (no staleness or attention of its own); the bar and its focus move; `attention-filter-announce`. Passes `attentionOnly` and `locate` to `AppGrid`. |
| `src/grid/AppGrid.tsx` | `attentionOnly`: filtered boxes, open boxes, no chevrons, no Recently opened, no add buttons, no shape write. `locate`: find, unfold, scroll, focus, mark. |
| `src/index.css` | `.health-attention*` row and chips, the second line at 720px and below, the reserve, `.attention-filter-banner`, `.is-located` with its reduced-motion rule. |
| Tests | As §9. |
| `CHANGELOG.md`, `docs/` | At build time, not in this spec PR. |

**One PR.** Web only, no API, no migration, no new route. About 2 days, most of it tests. It splits cleanly if review wants smaller PRs: (1) chips and locate, (2) the filter.

## 11. Risks

- **Durations are as good as the window.** At a long Gatus interval, 20 checks is a long time and "+" shows early. At a short one, an outage older than 20 checks reads "20m+" (a 1-minute interval). The number after "+" is always the age of the oldest check, never a fixed window. This is honest, not exact. OQ-8 is the fix if it matters.
- **"down 6m" overstates by up to one check.** It counts from the last success, as the tile does today. Under-stating would need the first failure, which would make the chip and tile disagree.
- **Page movement.** A new outage mid-session grows the card by one row. That is the news. On load, the cache keeps it still; a wrong cache moves the page once.
- **Tiles move under you in filter mode.** A recovered app leaves on the next poll. That is what "only attention" means; the bar says what you are looking at.
- **Unfolding on locate is saved.** Pressing a chip for an app in a folded box leaves that box open next time. It is the same as pressing the chevron, and it is announced (OQ-4).
- **Budget.** The row, the filter and their CSS go in the entry chunk. Expected well under 2 KB gzipped. The gate fails if not.

## 12. What this changes in other specs

- **SPEC-health-widget AC-020:** "no chips" means the count chips. The attention row may show with details hidden. Note it in that spec when this ships.
- **SPEC-health-widget AC-024:** the matrix gains an attention fleet (TC-020).
- **SPEC-tile-density:** "Offline" with no number becomes "Offline · 20m+" (the oldest check's age, rolled up like the chip since #821) when the whole window failed (OQ-7a).
- **#726 item 2:** built here without auto-enter. The rest of #726 is untouched.

## 13. Open questions

Each has a recommended answer.

| # | Question | Recommended answer |
|---|---|---|
| OQ-1 | #720 also suggests a "calm" one-line panel when nothing is wrong, expanding on hover or focus. Build it here? | **No, a follow-up.** It fights #745: a panel that shrinks and grows moves the page, and hover expansion moves it under the pointer. "Counts and meter" off already gives a short panel. The guard (AC-025) is built now, so a later calm state has its test waiting. |
| OQ-2 | Among down services, newest outage first or longest first? | **Newest first.** It matches the artboard (6m before 14m), and a new outage is what you came to look at. The long one is still there, and in "+N more". |
| OQ-3 | Show chips when "Counts and meter" is off? | **Yes.** The row only appears when something is wrong, and "which one" is the reason to look. No new hide switch. One can be added later as a `healthTriage` key with no migration. |
| OQ-4 | A chip for an app in a folded box: open the box (saved, like the chevron), or only scroll to the box title? | **Open it, saved.** One press gets you to the app. A not-saved open would need a second fold state and would confuse the skeleton cache. |
| OQ-5 | Should "Show only these" survive a reload? | **No.** Session only, as #720 asks. After a reload you see the full grid, and the chips are one press away. |
| OQ-6 | Turn the filter on by itself when an outage starts (#726 item 2)? | **No, not now.** Changing the grid without a press is surprising, more so on a wall display. Revisit after people have used the manual switch. |
| OQ-7 | In STALE, hide the chips and turn off the filter? | **Yes.** The panel has just said its data is too old to trust. A chip counting "down 22m" would say the opposite. The count chips and faded meter stay as today. |
| OQ-7a | When all 20 checks failed, show an at-least label on the chip and the tile, instead of the tile's plain "Offline" today? The label is the floored time since the oldest check, plus "+": "down 20m+" / "Offline · 20m+" on a 1-minute interval, "down 1h+" / "Offline · 1h+" on the demo's 5 minutes. (The tile said "20+ min" / "100+ min" until #821 rolled it up like the chip.) | **Yes, both.** One helper, one answer, and "at least" is true where a missing number hides how long it has been. |
| OQ-8 | Add a real `statusSince` from the API (Gatus `events`), for exact times and slow-since? | **Not for #720.** The 20 checks are enough to ship. File it as a follow-up if "+" shows up too often in practice. It needs a demo fallback, since the demo snapshot has no events. |
| OQ-9 | Do kids get "Show only these"? | **No.** Kids rarely see health at all. When they do, chips and locate are enough, and the kid board stays one simple view. |

## 14. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Approved 2026-11-29 — took every §13 recommendation |
| Design | Kare | Pending — the row's place (bottom of the card, not under the headline as in the artboard, §4.2), the chip look, the bar and the locate mark |
| Implementation | Claude | Built — #797 (see §14a) |

## 14a. Where the build differs

Recorded at build time (#797). None of these changes an answer in §13.

- **Chip names use `aria-label`, not `sr-only` pieces (AC-026).** The name is exactly "Go to {name}, {state in words}" as specified. Built from `sr-only` spans around the visible name, jsdom's name computation put a space before the comma ("Go to Sonarr , down…"), and a browser can do the same. An `aria-label` can't. It starts with the visible name, so voice control still matches. The visible short state stays `aria-hidden`.
- **A tile that recovers while filtered keeps focus in the grid (addition to §4.4).** In the filtered grid, a poll removes a tile that recovered. If focus was on it, focus would drop to `<body>`. Now, if other tiles are left, focus goes to the first of them. If none are left (attention reached 0, so the filter turns off), focus goes back to that same tile once the full grid draws it. If focus moved somewhere real in between, nothing moves.
- **The bar is not a live region (AC-014).** A `role="status"` region that mounts with its text already inside is often not read. So "Showing only apps that need attention." goes in `attention-filter-announce`, the region that already exists, and the bar is plain. Arranging clears the announcer, as §4.4 says it makes no announcement.
- **Units on the tile vs the chip (AC-005).** Both come from `outageSince`, so they give the same minutes. As built in #797 the tile kept SPEC-tile-density's minutes at any length ("Offline · 1560 min") while the chip rolled up ("down 1d"). Kare recommended the rollup for the tile too (#821), and Caleb approved it: the tile now uses the chip's `outageDuration` ("Offline · 6m / 2h / 1d", "1h+" for a failed window), so the two say the same words. The tile's status line has no spoken form of its own (the link's name is the app's name and the pip says the status); if one is added, it follows the chip ("down for 1 day").
- **Entry CSS paid for by the changelog (AC-031).** Main had 1 byte of entry-CSS headroom (20,499 of 20,500 B gzip). The row, the bar and the locate mark are paid for by moving the changelog overlay's rules from `src/index.css` to `src/app/changelog.css`, which loads with the lazy ChangelogOverlay chunk (1,211 B). Entry CSS is now 20,350 B. Entry JS is 100,035 B (+2,895). Budgets are unchanged; `bundle-budget.test.ts` records the measurement.
- **The mark is an outline, not a ring shadow (§4.3).** `.is-located` draws a 3px accent `outline` on the tile, so it doesn't replace the tile's own shadow. It fades over 2 s; under reduced motion there is no animation (TC-009 checks `animation-name: none`).
- **TC-023's contrast and target checks run axe-core in the gate** (`color-contrast` and `target-size`, light and dark) instead of a hand-measured ratio. The row sits on glass, and axe composites the backgrounds.

From the follow-up to #797's last review (§13 answers unchanged):

- **A chip pressed while an admin arranges only scrolls (§4.3).** An admin's arrange mode draws tiles as drag items, so a focused link inside one, or a mark on a wrapper the drag restyles, doesn't hold. Every box is open then, so the press brings the tile to the middle of the screen and stops: no focus move, no mark, and focus stays on the chip. A member arranging (to star favourites) has plain tiles and gets the full locate. Turning arranging on never moves focus to the health headline: if it turns the filter off with focus in the bar, focus goes to the arrange banner's Done, or the first box title. Focus is never restored into a drag item.
- **Locate never shows the "saved groups not loaded" notice (§4.3 step 2).** The unfold is saved and announced like the chevron, but the notice that folds won't be saved is for a fold the user made.
- **Focus on a tile the filter hides (§4.4, AC-029a).** The grid knows the focused tile before the filter turns on too, so if "Show only these" takes it away (in Safari a click leaves focus on the tile), focus goes to the first tile left.
- **Focus on a chevron, a box title or Recently opened the filter hides (§4.4, AC-029a, #812).** While filtered no box draws its fold chevron, a box with nothing down goes with its title, and Recently opened goes. If focus was on one of those as the filter turns on (the same Safari click), focus goes to the first tile left in that box, else the first tile left in the grid, never `<body>`. The same holds while filtered, for a box title whose box goes when its last tile recovers. If no tile is left (the filter turns itself off), focus goes back once the full grid draws. In every case the order is: the same control drawn again (the tile, the Recently opened item, the chevron or title), the first tile left in its box, its box's chevron or title (a box folded again), the first tile left in the grid. Focus that moved somewhere real first is not moved.
- **`onVariant` reports `{ variant }` only (§4.4 "Who decides").** App reads nothing else, so a change in the down or slow count with the same variant no longer re-renders Home.
- **App clears `locate` once the grid has handled it (§4.3 "How it is wired").** The grid says so through `onLocated(seq)`. A press made while the grid loads, just before it remounts by key (after an import), is handled by the new grid, and a handled press is never replayed.

## 15. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-11-28 | 0.1.0 | Claude | First draft from #720, Caleb's review comment on it, and the code at `e5b4054`. |
| 2026-11-29 | 0.2.0 | Claude | Approved by Caleb, taking every §13 recommendation. Fixes from the PR #793 review: the "+" label is the oldest check's age, not a fixed "1h+" (§4.1, §5, §11, TC-003, TC-005, OQ-7a); the load reserve caches "row shown", not "attention > 0" (§4.2, AC-024, TC-021); the popover keeps its opener apart from its bucket (§4.1, AC-004, TC-004); focus goes to the headline when the row unmounts on its own (§4.4, AC-029a, TC-027); App reads StatusBar's `onVariant` instead of re-deriving the verdict (§4.4, §10, AC-015); `mergeStatuses` carries `responseTimeMs` (§2, §5, AC-005a, TC-005a), and the missing-latency case is narrowed to "added or edited this session, until the next poll". Then, from the second review: locate skips the fold step while filtered (§4.3, AC-008, TC-008); not monitored has its own announcement (§4.4); focus moves to the first chip when only the focused chip goes (§4.4, AC-029a, TC-027); the cap subscribes to the media query (§4.1); a failed window sorts by its oldest check (§4.1, AC-002, TC-002); under 1 minute a failed window reads "down" (§4.1, AC-003). |
| 2026-11-30 | 0.3.0 | Claude | Kare's sign-off review: the cap follows the width, 1/2/3 chips at ≤480/481–1023/≥1024px, with a 64px name floor (§4.1, AC-004, #816); chip state text uses text-only status tokens (#817); "Show only these" wears the pill's fill and edge at rest (#818). |
| 2026-11-29 | 0.3.0 | Claude | Built, not released: #797. §14a records where the build differs. |
| 2026-11-29 | 0.3.1 | Claude | #797 review follow-up: §14a adds arranging, the locate notice, focus as the filter turns on, `onVariant`'s shape and clearing `locate`. |
| 2026-11-30 | 0.3.2 | Claude | #812: §14a adds focus on a chevron, a box title or Recently opened as the filter turns on. |
| 2026-11-30 | 0.3.3 | Claude | #814 review: §14a gives one fallback order for focus the filter takes away, for tiles too (a box folded again, a tile's box-mates). |
| 2026-12-02 | 0.3.4 | Claude | #821: the tile's outage time rolls up like the chip (§5, §11, §12, AC-005, TC-005, OQ-7a, §14a). |
