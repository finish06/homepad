# Milestone: M14 — Status history on a tile, and a smarter search

**Target Maturity:** GA (maintain)
**Status:** IN_PROGRESS
**Horizon:** NOW
**Started:** 2026-12-05
**Completed:** TBD
**Created:** 2026-12-05, on Caleb's call ("Our next milestone will be 1 & 2"). It is split from M12: #719 and #721 move here, and the rest stays in M12.

## Goal

Show why an app is up, slow or down, and let people do more than search from Ctrl-K. Both ship as 18.16.0.

## Success Criteria

- [x] #719, status history on a tile. Pressing an app's status opens a panel with its recent checks, uptime over 24 hours, 7 days and 30 days, response time and last check. It works for all five states; "not monitored" and "unknown" get honest empty copy. It is usable by keyboard and touch, never blocks the tile link, and doesn't clip at grid edges
- [x] #721, smarter search. Ctrl-K also runs actions, jumps to groups, and takes filters (`status:down`, `status:slow`, `group:`, `is:favorite`, and `>` for commands only). Keyboard navigation across sections, an announced result count, and an honest no-results state
- [x] Each feature has an approved spec (`/add:spec`) and an approved UX artifact (`/add:ux`) before code
- [x] Both follow Caleb's control rule: one shape per control, selected recolours the whole control, nothing moves or resizes on a state change
- [x] Each ships with real-browser gate tests at phone, iPad and desktop sizes, in light and dark
- [ ] 18.16.0 is in production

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
