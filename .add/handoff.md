# Session Handoff

**Written:** 2026-11-26. **"Where things stand" updated 2026-12-09** (M15 closed; 18.18.0 in production). The sections from "Done this window" to "Rules learned this window" are from 2026-11-26 and kept as history; the dated entries at the end are current.

## Where things stand
- **18.18.0 is in production** since 2026-12-09 16:05Z (`09c8076`, homelab c2d17718, migration 0027; rollback the 18.17.0 pins `07e45eb-beta`).
- **No milestone is active.** M15 (box layout fill) is COMPLETE. `planning.current_milestone` is null. Open milestones: M7 (launch posts, waits on Caleb) and M5 (non-admin arrange, needs a spec).
- Follow-ups: #943 (grip over icon corner, Compact/List) and #944 (M15 review notes, width-sweep shift gate).
- The full Content-Security-Policy is live on staging and production. The per-PR preview still sends only `frame-ancestors` (#715).
- Dated entries for each milestone close are appended at the end of this file.

## Done this window
- M10 built in three workstreams and shipped as 18.7.0. #753 reversed SPEC-group-header-collapse §3.5 (a failed load no longer lets a fold overwrite the saved set).
- #729 closed M9, M3, M4 and M6 in the docs, brought the PRD, specs index, spec `Status:` lines and docs up to 18.6.0, and added a dark-mode login contrast gate (#379).

## For the 18.8.0 release
- SPEC-health-widget is merged (#769, #770, #779), not released. Kare's sign-off on the look is still open.
- **Day-zero change (Caleb, 2026-11-28):** the CHANGELOG **Upgrading** note must say that the widget settings are copied once, at upgrade. If prod rolls back to 18.7.x and someone changes widget settings there, 18.8.0 ignores those changes, and kids created during the rollback see Health. This is accepted; there is no re-sync. Details are in SPEC-health-widget §4.

## Needs Caleb
- After a failed or slow saved-folds load, should a late reply or a retry turn fold saving back on? (SPEC-group-header-collapse §10)
- #724 accent: option A or B.
- Production `OIDC_MEMBER_GROUP`. It is unset, so only the `Family` group gets SSO accounts. Since 18.1.0 it can be set in Admin Panel → System → Sign-in.
- Two production checks as admin: the reset-link Copy button over HTTPS, and the PocketID line in Add an adult.
- M7 launch posts (drafts in getHomepad #30).

## Open issues
- #576: staging HTTPS ingress serves the wrong certificate. Staging is used over http. It is the last open item in M2.
- Kare: screen checks of the pip shapes, skeleton/empty-box button and group status bar (shipped without them).
- #745: health panel shifts the page as services load.
- #691 (QA runner has no Go or node_modules) closed 2026-11-25; `docs/testing.md` still says QA's runner has no Go, and that a "not measured" repo gate is expected.
- QA bots keep refiling two flakes: Go tests on a shared DB in parallel (#730…#760, 11 issues) and mobile kid-accounts TC-001 (6 issues).
- #715: preview CSP.
- #727: QA code-review input on ci-shared @v3.
- #717, #719–#721, #723, #724 (accent decision), #726: the rest of the 2026-11-24 UI review, ranked.

## Rules learned this window
L-022…L-026: one clear owner ask plus a workaround, then slow the check; reserve shared files for parallel builds; verify no Docker after agent runs; measure CI frame cost before adding waits; sync "never waits" tests on events, not time.

## 2026-12-01 — M2 closed
- M2 (QA pipeline reliability) is COMPLETE on Caleb's call. Its last criterion was #576, closed as expected because staging is http-only.
- Open milestones: M7 (launch posts, Caleb) and M5 (needs a spec). No milestone is active.
- 18.8.0 to 18.13.1 shipped outside any milestone. Prod runs 18.13.0 and the demo runs 18.13.1.

## 2026-12-02 — M12 added; issues to zero
- Caleb asked for zero open issues. UI fixes #842, #843, #844, #776 and #821 shipped in PR #853 (c6c1347). Follow-up #854 is filed and being worked.
- #719, #721, #723 and #726 moved to M12 (Later) and closed. The ideas live in `docs/milestones/M12-ui-review-bigger-features.md`.
- The flaky-test issues (Go DB, #795, Playwright, #845) are being worked by two agents.

## 2026-12-05 — M13 recorded
- M13 (design system v2, 18.14.0 to 18.15.1) added as Done, after the fact, on Caleb's call. Prod runs 18.15.1 (24cc324).
- Open: M7 (launch posts, waits on Caleb). Later: M12 and M5. No milestone is active.
- Carried issues: #896, #899, #873.
- M14 (status history #719 + smarter search #721) added under Now and set active, on Caleb's call. Next: specs, then UX sign-off, then plan and cycle. Target 18.16.0.

## 2026-12-07 — M14 complete
- 18.16.0 is in prod (f3c94e7, homelab fca0cd6e). Rollback is 24cc324-beta / 4108faa9. M14 and cycle-4 are COMPLETE, and no build milestone is active.
- Open: M7 (launch posts, waits on Caleb). Later: M12 and M5. Carried issues: #896, #899, #873.

## 2026-12-08 — M12 complete
- 18.17.0 is in prod (07e45eb, homelab 3047949d). Rollback is f3c94e7-beta / fca0cd6e. M12 is COMPLETE, and no milestone is active.
- Next candidate: M5, non-admin arrange (needs a spec). M7 launch posts wait on Caleb. Carried bug: the grip overlaps the icon corner in Compact and List views.

## 2026-12-08 — M15 added: box layout fill
- Caleb approved three layout changes as one spec: boxes pack into gaps (skyline, list order), narrow when that puts them higher, and tiles stretch to fill their box. M15 is the active milestone (`.add/config.json`), target 18.18.0.
- Draft: `specs/SPEC-box-layout-fill.md` 0.1.0, merged in PR #920. Six questions for Caleb in §12; Q1 is the width setting ("Tiles across: Auto, 1–6", a maximum).
- Measured minimum tiles on the built app: Large 176, Compact 208, List 320. The packer must sit in the entry chunk (about 1.1 kB of budget left); the old row code it replaces pays for most of it.
- Migration `0027` adds `tiles_across` and keeps `grid_width` in step, so 18.17.0 runs on a migrated database with no down migration.
- Next: Caleb's answers, then the UX update for the `⋯` menu (`ux/edit-mode-controls-ux.md`), a DECISIONS.md entry, then `/add:plan`.

## 2026-12-08 — M15 spec approved
- Caleb answered Q1–Q6 = A. Kare's design check on #920 (CHANGES REQUIRED, direction GO) filed #921–#928; all folded into `SPEC-box-layout-fill` 1.0.0 APPROVED, with the 0.1.0 code-review findings (§12.2).
- Key changes: the setting applies only from 4 columns (iPad portrait is all Auto); the header row is arrange height (32/44px) in both modes; chips go to a second line below 280px; arrange mode shows list-position numerals, a target outline for every input and a "Move to position N of M" caption; Auto is balanced; the down migration deletes its own `schema_migrations` row; every category insert names both width columns.
- New: `specs/ux/box-layout-fill-ux.md` (APPROVED), `docs/plans/box-layout-fill-plan.md`, a DECISIONS.md entry.
- Waiting on: Kare's re-check and co-sign of 1.0.0 (asked on the spec PR). #921–#928 stay open until she confirms.
- Next: the build (`feat/box-layout-fill`), per the plan.

## 2026-12-09 — M15 complete
- 18.18.0 is in prod (09c8076, homelab c2d17718, migration 0027). Rollback is the 18.17.0 pins 07e45eb-beta. M15 is COMPLETE, and no milestone is active.
- Follow-ups: #943 (grip over icon corner, Compact/List) and #944 (M15 review notes, width-sweep gate). Kare's co-sign is recorded in spec §14 by #942, so #938 is superseded. Site hero chip still says 18.16 (ask Caleb before changing).
