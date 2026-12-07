# Milestone: M14 — Status history on a tile, and a smarter search

**Target Maturity:** GA (maintain)
**Status:** COMPLETE
**Horizon:** DONE
**Started:** 2026-12-05
**Completed:** 2026-12-07 (18.16.0 in production)
**Created:** 2026-12-05, on Caleb's call ("Our next milestone will be 1 & 2"). It is split from M12: #719 and #721 move here, and the rest stays in M12.

## Goal

Show why an app is up, slow or down, and let people do more than search from Ctrl-K. Both ship as 18.16.0.

## Success Criteria

- [x] #719, status history on a tile. Pressing an app's status opens a panel with its recent checks, uptime over 24 hours, 7 days and 30 days, response time and last check. It works for all five states; "not monitored" and "unknown" get honest empty copy. It is usable by keyboard and touch, never blocks the tile link, and doesn't clip at grid edges
- [x] #721, smarter search. Ctrl-K also runs actions, jumps to groups, and takes filters (`status:down`, `status:slow`, `group:`, `is:favorite`, and `>` for commands only). Keyboard navigation across sections, an announced result count, and an honest no-results state
- [x] Each feature has an approved spec (`/add:spec`) and an approved UX artifact (`/add:ux`) before code
- [x] Both follow Caleb's control rule: one shape per control, selected recolours the whole control, nothing moves or resizes on a state change
- [x] Each ships with real-browser gate tests at phone, iPad and desktop sizes, in light and dark
- [x] 18.16.0 is in production

## Appetite

Medium. About two cycles: spec and UX for both first, then build #719 and #721 in parallel, since they touch separate files.

## Features

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Status history on a tile | #719 | DONE | Merged (#903, #906); ships in 18.16.0 | cycle-4 |
| Smarter search: actions, groups, filters | #721 | DONE | Merged (#902); ships in 18.16.0 | cycle-4 |

## Dependencies

- Design system v2 (M13): the panel uses the registry popover/sheet and the local StatusMeter history; the palette keeps the v2 launcher.
- #726 §3 (trends) stays in M12. #719 covers the 24h/7d/30d numbers; longer charts are a later call.

## Risks

- `specs/uptime-sparkline.md` says "Shipped" but the check strip on tiles (R5) is the only history shown. The #719 spec must replace that drift, not add to it.
- Palette actions need to respect roles: admin-only actions never show for adults or kids.

## Production

- 18.16.0 was tagged `v18.16.0` on `f3c94e7` (release PR #909) and promoted on 2026-12-07 at homelab `fca0cd6e`.
  - web `homepad:f3c94e7-beta@sha256:abbed464b8bcf0f4cae95b676ee999c72c204def42026cf39c2870985b55eae9`
  - api `homepad-api:f3c94e7-beta@sha256:cf662edb0909d40735f3e102e3407820b6c23a0895f45b9470144719009e31f1`
- Rollback: 18.15.1 `24cc324-beta`, homelab `4108faa9`.
- PRs: #903 and #906 (#719), #902 (#721), #909 (release).

## Not met as written, or changed

- **AC-036 (#721).** The JS bundle budget went from 147,500 to 152,000 B gzip. The two features together don't fit the old budget, and the search engine is a lazy chunk (#902).
- **#719.** AC-030: the status words change width. AC-022: on short windows the panel may cover its own tile. AC-034: the spec quotes the old budgets. AC-020: see #903.
- **TC-010 (#721).** After Refresh status from Ctrl-K, the Health card shows no "couldn't reach" note; Ctrl-K announces it instead.

## Lessons

- **Runners.** The overloaded runners (a queue of duplicate runs, and setup-node/setup-go download stalls up to the 45-minute cap) cost more time than the review findings. Re-running only the failed job instead of pushing kept the queue short.
- **QA auto-merge.** QA's auto-merge doesn't fire when a required check is red at approval time, even if it later goes green. Caleb's rule (2026-12-06): when QA approved the head and every check is green, the orchestrator merges.

