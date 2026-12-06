# Implementation Plan: Status history on a tile (#719)

**Spec:** [`specs/SPEC-tile-status-history.md`](../../specs/SPEC-tile-status-history.md) v0.2.0 (APPROVED 2026-12-05, Q1–Q4 = A)
**UX:** [`specs/ux/tile-status-history-ux.md`](../../specs/ux/tile-status-history-ux.md) (APPROVED 2026-12-05). Mock: `docs/mocks/m14/status-history.html`
**Created:** 2026-12-05
**Team:** one build agent (Agent-1 in cycle 4), in its own worktree, in parallel with #721 (Agent-2)
**Estimated effort:** 40.5h of task time + 15% contingency ≈ **47h, about 6 working days** for one agent
**Target:** 18.16.0 (minor: additive API fields, new UI, no migration). The feature PR doesn't bump the version or edit `CHANGELOG.md` / `src/changelog.json`; the release PR does.
**Maturity:** GA. All gates are blocking, strict TDD (RED before GREEN), 90% coverage on `src`.

---

## Overview

Pressing a tile's status opens a status panel. It is a popover from 640px and a bottom sheet below. The panel shows 24h / 7d / 30d uptime, the response time, the last check, and the last 20 checks as a strip and a list. One PR, in two layers:

1. **API (additive):** each `uptimeChecks` entry gains `durationMs` and `slow` (AC-037, §5.2).
2. **Web:**
   - fix `mergeStatuses` so the 24h / 7d / 30d numbers refresh on each poll (AC-012);
   - a pure panel model, a local popover, and the panel itself;
   - the status button on the tile;
   - slow cells in the tile strip;
   - the browser gate.

## Findings from reading the code (gitea/main `24cc324`, 18.15.1)

- **Where `slow` is computed.** `gatus.Client.FetchAll` (`api/internal/gatus/poller.go:132-196`) already holds the threshold (`degradedAfter()`) and each result's `Duration` when it derives the status. So `CheckResult` gains `Slow bool`, set in the same loop with the same rule: `slowAfter > 0 && Duration > 0 && Duration > slowAfter`. `services.go` only maps it. The mark and the status can't disagree, and the API layer never needs the threshold.
- **Wire mapping.** `checkResultView` (`api/internal/api/services.go:77-81`) gains `DurationMs *int64 \`json:"durationMs,omitempty"\`` and `Slow bool \`json:"slow,omitempty"\``. `uptimeChecksFor` (`:492-505`) fills them. A zero duration leaves `durationMs` out, as `responseTimeMsFor` already does.
- **The refresh bug.** `mergeStatuses` (`src/services.tsx:94-133`) builds `{ ...s, status, uptimeChecks }`, so `uptimeWindows` keeps the first load's value. `sameChecks` (`:157`) compares success and timestamp only. Both change.
- **The tile's status mark** is a `role="img"` span with `pointer-events: none` (`AppGrid.tsx:2075-2098`, `index.css:2094-2119`). On Compact and List the status line sits **inside** the `<a>` (`AppGrid.tsx:2135-2166`). To make it a button, it has to leave the link: the line and strip move into a sibling `<button>` placed in the same spot (TASK-012).
- **The threshold reaches the web** through `sysConfig.statusDegradedMs` in `App.tsx:375` (public config). AppGrid doesn't get it today. TASK-010 adds one prop on the `<AppGrid>` element.
- **Kids** render the same `ToolLink` at Large (`App.tsx:695`). `isKid` reaches `AppGrid` already (`:703`), but `ToolLink` doesn't get it. TASK-012 threads one boolean down (`canOpenStatus = !isKid && !arranging`).
- **No registry popover** at v2.1.0. `HeaderMenuContent` (`src/components/local/header-menu-content.tsx`) shows how to copy registry popup classes onto a Base UI primitive with `positionMethod="fixed"`. `FormDialog` (`src/components/local/form-dialog.tsx`) is the phone-sheet / desktop-dialog pattern.
- **Budgets:** entry JS ≤ 105,000 B gzip and entry CSS ≤ 20,500 B (`tests/infra/bundle-budget.test.ts`). The panel is a lazy chunk; only the button and its CSS are in the entry.

## Acceptance criteria analysis

| AC group | Tasks | Complexity | Notes |
|---|---|---|---|
| AC-037 (API) | TASK-001–004 | Simple | Go, additive; `TestNoGatusURLInAnyResponse` stays green |
| AC-012 (refresh) | TASK-005, 006 | Simple | Real bug, own commit |
| AC-008–021, 031 (panel) | TASK-007–011 | Medium | Pure model first, then the view |
| AC-001–007, 029, 032 (trigger) | TASK-012, 013 | **Complex** | The status line leaves the `<a>` without a pixel moving |
| AC-022–028 (placement, keys, touch) | TASK-009, 016 | Medium | Popover collision rules, sheet below 640px |
| AC-030 (boxes) | TASK-016 | Medium | One same-box test per interactive piece |
| AC-033–036 | TASK-014, 018 | Simple | Budgets, CSP, comments |

## Phase 0: Preparation (2h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-000 | Worktree `../homepad-m14-719` on `feat/tile-status-history` from `gitea/main`. Record the 18.15.1 capture (`tests/visual/capture.spec.ts`) at 390 / 820 / 1440 × light / dark as the "before" for AC-005. | 1h | — |
| TASK-000b | Fixture: `makeHistoryTiles()` in `tests/browser-gate/mockApi.ts`, additive. One app per state; Down with 14 passes and 6 failures; Slow with slow passes (`durationMs`, `slow`); 4-check Online; Not monitored; Unknown. Tiles placed in the first and last columns. | 1h | — |

## Phase 1: RED, the failing tests first (8h)

Write and commit them failing (a `test(red):` commit), before any code in Phase 2.

| Task | Test (file → name) | AC | Effort |
|---|---|---|---|
| TASK-001 | `api/internal/gatus/slow_checks_test.go` → `TestFetchAllMarksSlowPasses`: per-check `Slow` with threshold 1000 ms, strictly greater, failure never slow, threshold 0 → none, missing duration → not slow | AC-037 | 1h |
| TASK-002 | `api/internal/api/services_test.go` → `TestUptimeChecksCarryDurationAndSlow`: `durationMs` present in whole ms, **absent** (not 0) when Gatus gave none, `slow` only when true; kids get the same | AC-037 | 1h |
| TASK-005 | `src/services.test.tsx` → "mergeStatuses copies uptimeWindows" and "sameChecks sees a duration change" | AC-012 | 0.5h |
| TASK-007 | `src/grid/statusPanelModel.test.ts`: copy per state (§6.2); the Slow detail uses the threshold; Down agrees with `outageSince` / `outageDuration` (same minutes as `tileStatusLine`); windows "—" plus "no data yet"; checks newest first; "4 checks so far"; a bad timestamp gives no time; Not monitored copy for admin and for member | AC-010, 011, 015–020 | 2h |
| TASK-011a | `src/grid/status-panel.test.tsx` (jest-axe): dialog name, title focus, Tab order Close → list → Open app, Escape and Close return focus, Open app uses the click action (all three), no "Open in Gatus" in the DOM, stale line | AC-008, 009, 013, 014, 024, 033 | 1.5h |
| TASK-013a | `src/grid/app-grid-status-history.test.tsx`: the status is a `<button>` sibling of the link (all densities); its name and `aria-*` per AC-003; one extra tab stop; inert in arrange mode; **kid: no button, no chunk import**; slow cells in the tile strip | AC-001, 003, 006, 007, 032, 037 | 1.5h |
| TASK-016a | `tests/browser-gate/status-history.spec.ts`, failing skeleton of every test in Phase 3 (names fixed now) | — | 0.5h |

## Phase 2: GREEN, the implementation (20.5h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-003 | `poller.go`: `CheckResult.Slow`, set in `FetchAll`. | 0.5h | TASK-001 |
| TASK-004 | `services.go`: `checkResultView` gains `durationMs` and `slow`; `uptimeChecksFor` maps them. `go vet`, and `make test-db` green. | 1h | TASK-002, 003 |
| TASK-006 | `src/api.ts`: `UptimeCheck` gains `durationMs?: number` and `slow?: true`; fix the stale `responseTimeMs` comment (AC-036). `src/services.tsx`: copy `uptimeWindows` in `mergeStatuses`; `sameChecks` and a new `sameWindows` compare them. `src/grid/tileStatus.ts`: fix the header comment. | 1h | TASK-005 |
| TASK-008 | `src/grid/statusPanelModel.ts`: pure `buildPanelModel(service, { nowMs, degradedMs, role })` returning the `PanelModel` of spec §5.1. Reuses `tileStatusParts`, `formatLatency`, `outageSince`, `outageDuration`, `fmtUptime` (moved out of `AppGrid.tsx` into `tileStatus.ts` so the model and the tile share it). | 2h | TASK-007 |
| TASK-009 | `src/components/local/status-popover.tsx`: Base UI `Popover` on a `Portal`, `Positioner positionMethod="fixed" collisionPadding={8}`, side bottom with flip and shift, the registry popup classes copied (with a `tests/infra` check that they match `dropdown-menu.tsx`, like `header-menu-content.test.ts`). Below 640px it becomes a bottom sheet, one component restyled at the breakpoint (the `FormDialog` approach), modal on the sheet only. Closes when the anchor is hidden (AC-027). Comment points at the design-system issue for a registry popover. | 4h | — |
| TASK-010 | `src/grid/StatusPanel.tsx` (lazy chunk; `loadStatusPanel()` prefetched on idle after the grid paints, as `loadGearMenu`). Draws the model with fixed-height sections (§6.3): uptime cells with a `--border` rim (UX: `--muted` disappears on `--popover` in dark), the `StatusMeter` history at 16px with `slow` cells, the scrolling list (`tabindex="0"`, named "Last 20 checks"), **Open app** (registry Button; reuses `ToolLink`'s click-action routing through a shared `openService(service, onOpenIframe)`), and the "Updated" / stale line from the services context. `App.tsx` passes `statusDegradedMs` on the `<AppGrid>` element only. | 4h | TASK-008, 009 |
| TASK-011 | Wire the panel: one open panel per grid (state in `AppGrid`, keyed by service id plus copy), close on app removal or a filter hiding the tile (focus per spec §8), live update in place. | 1.5h | TASK-010 |
| TASK-012 | **The trigger** (`AppGrid.tsx` `ToolLink`, `index.css` tile rules):<br>• **Large:** `.app-grid-tool-status` becomes a `<button>` with an invisible 44 × 44 `::before` on coarse pointers, anchored top-left, clipped clear of the icon plate.<br>• **Compact and List:** the status line and the strip move out of the `<a>` into a sibling `<button class="app-grid-tool-statusbtn">`, placed by the wrap's grid at the **exact** coordinates they had inside the link. The `<a>` keeps its full-card box.<br>• Hover fills with `--accent` and focus uses `--ring`, both on the button's own box only.<br>• The button is inert when `!canOpenStatus` (kid, arranging).<br>• `aria-describedby` on the link still points at the strip's description text, which stays in the wrap. | 5h | TASK-013a |
| TASK-013 | Tile strip slow cells: `CHECK_STATE` maps `slow` to `'slow'`; the per-cell label says "Slow – 1.9 s – Nov 24, 13:05"; `recentChecksSummary` counts slow. | 0.5h | TASK-006 |
| TASK-014 | Budgets and CSP: build, `bundle-budget.test.ts` (entry stays inside), `csp.spec.ts` (Base UI popover injects no `<style>`). If the popover's positioner needs a style element, swap to the CSSOM path as `HeaderMenuContent` does. | 1h | TASK-010 |

## Phase 3: Browser gate (7h)

All in `tests/browser-gate/status-history.spec.ts` unless noted, with the `makeHistoryTiles` fixture, at **390, 820, 1440 × light, dark**. Touch is emulated (`hasTouch`, coarse pointer) at 390 and 820.

| Task | Test name | Asserts | AC |
|---|---|---|---|
| TASK-016 | "a press on the status opens the panel and not the app" | No new page or navigation; popover visible; title focused | AC-001, 002, 008, 024 |
| | "the tile link is not intercepted" | Name and icon clicks open the app for `new_tab`, `same_tab`, `iframe` | AC-002, 013 |
| | **"same boxes before and after each state change"** | For every tile and the status button: `boundingBox()` at rest = hover = focus = open = closed; then the mock flips Sonarr UP → DOWN → DEGRADED with the panel open: the panel's outer box and each `[data-section]` box are unchanged. Large, Compact and List | AC-005, 030, 031 |
| | **"tile boxes match 18.15.1"** | Every `.app-grid-tool` and its status line box equals the TASK-000 baseline (±0.5px) | AC-005 |
| | **"panel controls keep their box"** | Close, the list area (scrolled to the top and to the bottom) and Open app: each box is the same before and after hover, focus and press | AC-030 |
| | "edge placement: four corners, flip and shift" | At 820 and 1440, Large and Compact: open on the first and last column of the first and last row, and on a tile scrolled to the bottom edge. The panel rect is inside the viewport with ≥ 8px to spare; it flips above when needed; no ancestor clips it (`elementFromPoint` at its corners hits the panel) | AC-022 |
| | "phone: sheet with pinned header and footer" | At 390: the sheet is full width and ≤ 85% of the viewport height; Close and Open app are visible after scrolling the list; status hit area ≥ 44 × 44 | AC-004, 023, 026 |
| | "keyboard: open, move, scroll the list, close, focus returns" | Tab order, Arrow scrolls the list, Escape returns focus; Tab past Open app closes the popover and lands on the next tile | AC-024, 025 |
| | "five states" | Copy per state (§6.2), admin vs member Not monitored line, no uptime boxes for Not monitored | AC-016–020 |
| | "slow checks" | Amber cells in the panel strip and the tile strip; "▲︎ Slow · 1.9 s" rows | AC-037 |
| | "the open panel updates on a poll" | New checks and new `uptimeWindows` appear in place | AC-012 |
| | "stale line" | Mock stops answering for 16 minutes (frozen clock): stale copy in the same line box | AC-014 |
| | "reduced motion" | `prefers-reduced-motion: reduce`: no running animations (`document.getAnimations()` empty after open) | AC-028 |
| TASK-017 | `tests/browser-gate/kid-board-ipad.spec.ts` → "no status panel for a kid" | No `button` for the status; a tap on ✕ opens the app; the panel chunk is never requested; the kid 403 recorder is empty | AC-032 |
| TASK-017b | Capture run (`tests/visual/capture.spec.ts`): add the open panel (Large Down at 1440, Compact edge at 820, sheet at 390), so axe `color-contrast` = 0 and the touch-target gate cover it | | AC-026, TC-012 |

## Phase 4: Polish (3h)

| Task | Description | Effort |
|---|---|---|
| TASK-018 | Docs in this PR (disjoint from #721's files): status lines of `uptime-sparkline.md`, `cap4-sparkline-dot-tooltip.md` (#477 fixed), `uptime-windows.md`, `cap6-uptime-display-toggle.md`, `SPEC-242-per-tile-status-dot.md`, `SPEC-tile-density.md` (OQ-6); this spec's Status → Implementing / Complete. **Not** `specs/README.md` or `SPEC-design-system-v2-migration.md` (the release PR does those, see cycle 4). | 1h |
| TASK-019 | Refactor pass and `/add:verify`: `npm run lint`, `typecheck`, `npx vitest run --coverage` (90/90/90/88), `npm run test:gate`, `npm run test:e2e`, `go vet ./...`, `make test-db`. | 1.5h |
| TASK-020 | PR body: the controls checked against §3.1 and their same-box tests (AC-G9), any test whose expected value changed (file, test, old → new, why), the capture pair. | 0.5h |

## Effort summary

| Phase | Hours |
|---|---|
| 0 Preparation | 2 |
| 1 RED | 8 |
| 2 GREEN | 20.5 |
| 3 Browser gate | 7 |
| 4 Polish | 3 |
| **Total** | **40.5h + 15% ≈ 47h (≈ 6 days, one agent)** |

Critical path: TASK-007 → 008 → 010 → 011 → 016, and TASK-012 (the trigger) in parallel with the panel. The API (TASK-001–004) is independent and can land first in the branch.

## File reservations (for cycle 4)

**#719 owns** (Agent-1; #721 must not touch):
- `api/internal/gatus/poller.go`, `api/internal/gatus/slow_checks_test.go` (new)
- `api/internal/api/services.go`, `api/internal/api/services_test.go`
- `src/api.ts`, `src/services.tsx`, `src/services.test.tsx`
- `src/grid/**` (`AppGrid.tsx`, `tileStatus.ts`, new `statusPanelModel.ts`, `StatusPanel.tsx` and tests)
- `src/components/local/status-popover.tsx` (new)
- `src/index.css`. #721 writes no CSS there.
- `tests/browser-gate/mockApi.ts` (additive helper), `tests/browser-gate/status-history.spec.ts` (new), `tests/browser-gate/kid-board-ipad.spec.ts`, the existing `tests/visual/**` files (#721 adds only its own new `capture-palette.spec.ts`)
- `tests/infra/**` files that read the tile CSS, if they need updating

**Shared, in separate hunks:**
- `src/app/App.tsx`. #719 changes only the `<AppGrid …>` element (one new prop, `statusDegradedMs`). #721 changes only the `<CommandLauncher …>` element and adds its actions object just above it.

## Risks

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| Moving the status line out of the `<a>` shifts a pixel somewhere (List rows with widgets, phone Compact at 116px) | Medium | High (Caleb's rule) | TASK-000 baseline and the "tile boxes match 18.15.1" gate, at every density × width × mode |
| The 44px hit area on phone Compact eats into the name | Medium | Medium | The hit area is the status line and strip only (AC-004), clipped below the name; a test checks `elementFromPoint` on the name opens the app |
| Base UI popover injects a `<style>` (CSP) | Low | High | `csp.spec.ts` in Phase 2; fall back to the CSSOM path |
| Entry budget | Low | Medium | Lazy chunk; measure in TASK-014 |
| `uptimeWindows` refresh changes re-render counts (tiles re-render on each poll if windows are new objects) | Medium | Low | `sameWindows` keeps object identity when values are equal |

## Testing strategy

- Go: unit (`gatus`) and integration (`internal/api`, Postgres via `make test-db`).
- Web unit: the pure model (100% branches), the panel and trigger with Testing Library and jest-axe.
- Browser gate: placement, keyboard, touch, the same-box suite, kid.
- Capture: axe contrast and touch targets on the open panel.
- QA: `claude/qa` dispatch through Joe, asserting the head SHA, not the version.

## Deliverables

PR `feat: status history on a tile (#719)` into `main`, with the API and web changes, the tests above and the doc status lines. No version bump.

## Plan history

- 2026-12-05: created from spec 0.2.0 (approved).
