# Milestone: M13 — 18.14.0 to 18.15.1: design system v2, recorded after the fact

**Target Maturity:** GA (maintain)
**Status:** COMPLETE
**Horizon:** DONE
**Started:** 2026-12-03
**Completed:** 2026-12-05 (18.15.1 in production)
**Created:** 2026-12-05, on Caleb's call ("redesign as finished milestone"). The work ran under Caleb's goal "release to production 18.15.0 with homepad conversion to design system v2". It shipped outside any milestone, and like M11 this milestone records it after the fact.

## Goal

Move homepad onto the shared design system v2 (Code/design-system: shadcn/ui on Base UI, Tailwind 4, theme utility with an indigo accent) and ship it to production.

## Decisions (Caleb, 2026-12-03, recorded on design-system #22)

- Glass only on the top bar. Clock, weather, Health and the group panels are solid cards.
- The dark background is the utility theme's neutral gray, not navy.
- The per-user accent picker (18.13.0, #724) is dropped. Indigo for everyone.
- The browser minimum is Safari/iPadOS 16.4+, Chrome/Edge 111+ and Firefox 128+.
- The control rule: one shape per control (no pill inside a pill), selected recolours the whole control, and a state change never resizes or moves anything.

## Success Criteria

- [x] 18.14.0 — Steadier first load: outage times, no stacked boxes or shifting on first visit, the search label fits, muted text contrast, flaky tests fixed (#821, #842, #843, #844, #854, #776)
- [x] Migration spec and plan: `specs/SPEC-design-system-v2-migration.md` (#864) and the browser baseline (#870)
- [x] Rounds R0–R11 merged: React 19 (#865), Tailwind 4 and the registry (#867), colours (#868), top bar and menus (#869), Health (#872), Add app and tile editor (#874), sign-in (#875), settings (#876), Accounts (#877), tiles (#878), overlays and toasts (#880), clean-up (#881)
- [x] The control rule holds: every migrated control has a browser test that checks nothing moves or resizes. Segment labels never clip (#884, #886)
- [x] 18.15.0 in production (2026-12-04, homelab 497bb0d3)
- [x] 18.15.1 in production (2026-12-05, homelab 4108faa9): #883 follow-ups (#892, #895) and the menu focus race (#898)

## Production

| Version | Date | Where |
|---|---|---|
| 18.14.0 | 2026-12-03 | Production |
| 18.15.0 | 2026-12-04 | Production (design system v2) |
| 18.15.1 | 2026-12-05 | Production (current) |

## Carried

- #896: gaps in the infra colour checks (from the #895 review)
- #899: menu focus return counts dialog backdrops (from the #898 review)
- #873: PR previews have no monitored services, so Slow/Down can't be checked live
- Not migrated, by design (spec §11.1): the Settings/Admin panel shell, native selects (design-system #58), homepad's toasts (design-system #62), the tile ★/pencil/grips, the chunk-error card, the embedded-app overlay, and a local menu copy (design-system #65)
- QA bot false "browser-gate suite not run" reports: Joe is fixing them in docker-claude (qa-knowledge#1)
