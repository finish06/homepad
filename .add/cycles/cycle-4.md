# Cycle 4 — M14: status history on a tile and a smarter search, shipped as 18.16.0

**Milestone:** M14 — Status history on a tile, and a smarter search
**Maturity:** ga
**Status:** COMPLETE
**Started:** 2026-12-05
**Completed:** 2026-12-07 (18.16.0 in production, homelab fca0cd6e)
**Duration Budget:** about 1.5 weeks. The two features run in parallel: #719 is about 6 agent-days and #721 about 4.5. The release takes about 1 more day, for QA, the release PR and staging.
**Planned:** 2026-12-05. Caleb approved both specs and both UX designs on 2026-12-05 (spec §11 in each). Target **18.16.0**.

## Work Items

| Feature | Current Pos | Target Pos | Assigned | Est. Effort | Validation |
|---------|-------------|-----------|----------|-------------|------------|
| #719 Status history on a tile ([spec](../../specs/SPEC-tile-status-history.md), [plan](../../docs/plans/tile-status-history-plan.md)) | SPECCED (approved, planned) | DONE (merged to `main`) | Agent-1, worktree `../homepad-m14-719`, branch `feat/tile-status-history` | ~47h incl. contingency | AC-001–AC-037 tested; the same-box suite and edge placement green at 390 / 820 / 1440 × light / dark; `make test-db` green; QA-approved at head SHA |
| #721 Smarter search ([spec](../../specs/SPEC-command-palette-actions.md), [plan](../../docs/plans/command-palette-actions-plan.md)) | SPECCED (approved, planned) | DONE (merged to `main`) | Agent-2, worktree `../homepad-m14-721`, branch `feat/command-palette-actions` | ~36h incl. contingency | AC-001–AC-027, AC-030–AC-036 tested; the role-leak and same-box tests green at all widths and modes; QA-approved at head SHA |
| Release 18.16.0 | — | IN PRODUCTION | Release session (orchestrator) | ~1 day | Release PR (version, `CHANGELOG.md`, `src/changelog.json`, `specs/README.md`, `SPEC-design-system-v2-migration.md` audit list), tag `v18.16.0`, staging check, promotion on Caleb's go |

## Dependencies & Serialization

```
#719 Status history (Agent-1) ─────────────┐
   API: durationMs + slow; mergeStatuses   │
   fix; panel; tile trigger                ├─► merge #719 ─► rebase #721 on main ─► merge #721 ─► release PR 18.16.0 ─► tag ─► staging ─► prod (Caleb's go)
#721 Smarter search (Agent-2) ─────────────┘
   parser; actions; rows; App callbacks
```

Neither feature needs the other. The two build in parallel from the same base (`gitea/main` at the start of the cycle). They meet in only one file, `src/app/App.tsx`, and in hunks that don't touch.

## Parallel Strategy

### File Reservations

**Agent-1 (#719) owns:**
- `api/internal/gatus/poller.go` and a new `slow_checks_test.go`
- `api/internal/api/services.go`, `services_test.go`
- `src/api.ts`
- `src/services.tsx` and `src/services.test.tsx`
- `src/grid/**`
- `src/components/local/status-popover.tsx` (new)
- `src/index.css`
- `tests/browser-gate/mockApi.ts`, `status-history.spec.ts` (new), `kid-board-ipad.spec.ts`
- the existing `tests/visual/**` files
- any `tests/infra/**` file that reads the tile CSS
- its own doc status lines (the list in its plan's TASK-018)

**Agent-2 (#721) owns:**
- `src/launcher/**`
- `src/lib/ranker.ts` and its test
- new files: `tests/browser-gate/command-palette.spec.ts`, `tests/browser-gate/paletteMocks.ts`, `tests/visual/capture-palette.spec.ts`
- its own doc status lines (its plan's TASK-013)

**Shared, by hunk.** `src/app/App.tsx`:
- Agent-1 edits only the `<AppGrid …>` element (one new prop, `statusDegradedMs`).
- Agent-2 edits only the `<AppHeader …>` props, the `<CommandLauncher …>` element, and a new `appActions` block above the returned JSX.
- Neither reorders or reformats the file.

**Read-only for both:**
- `src/grid/tileStatus.ts` is read-only for Agent-2. Agent-1 only adds to it: it moves `fmtUptime` in and fixes the header comment.
- `src/theme/**`
- `src/alerts/**`

**Reserved for the release PR (neither agent touches them):**
- `package.json` version, `CHANGELOG.md`, `src/changelog.json`
- `specs/README.md`
- `specs/SPEC-design-system-v2-migration.md`
- `docs/milestones/M14-*.md`

If an agent needs a file outside its list, it stops and asks the orchestrator. It doesn't edit the other agent's files.

### Merge Sequence

1. **#719 first.** It carries the API contract (`durationMs`, `slow`) and the bigger diff. Merging it first means the palette's rebase is a small `App.tsx` hunk, not the other way round.
2. **#721 second.** It is rebased on `main` after #719 merges, and the full gate is re-run at the new head: vitest, browser gate, e2e. QA runs again at that head SHA.
3. **Release PR 18.16.0.** It contains:
   - the version bump, `CHANGELOG.md` and `src/changelog.json`, in plain release notes;
   - the `specs/README.md` rows (both specs → SHIPPED 18.16.0);
   - `SPEC-design-system-v2-migration.md` §3.1: the status button is added to the audit list, and R10's status dot becomes words;
   - the M14 milestone status.

   Then tag `v18.16.0`, staging, and promotion on Caleb's go. Use the staging-release digest of the tagged commit, not the one prod-release prints.

If #721 is ready well before #719, it may merge first instead. The rule is that the second PR rebases and re-runs every gate, and it is the one that resolves any `App.tsx` conflict.

## Validation Criteria

### Per-Item Validation
- **#719:**
  - AC-001–AC-037, with TC-001–TC-013 mapped to tests (the plan's Phases 1 and 3).
  - The browser gate's "same boxes before and after each state change", "tile boxes match 18.15.1" and "panel controls keep their box" pass at 390 / 820 / 1440 × light / dark.
  - Edge placement: four corners, flip and shift.
  - `TestUptimeChecksCarryDurationAndSlow` and `TestFetchAllMarksSlowPasses` pass, and `TestNoGatusURLInAnyResponse` still passes.
  - Kid: no button and no chunk; the 403 recorder stays empty.
  - The entry bundle stays inside its budget, and `csp.spec.ts` is green.
- **#721:**
  - AC-001–AC-027 and AC-030–AC-036 (AC-028 and AC-029 were removed), with TC-001–TC-011 mapped.
  - "role-aware actions" passes for admin, member and kid.
  - "same boxes in every mode" and "row heights and touch" pass.
  - "nothing recorded" passes.
  - Every pre-existing launcher test is green, or its change is listed in the PR body.

### Cycle Success Criteria
- [ ] Both features reach DONE (merged), each QA-approved at its own head SHA (QA is dispatched through Joe; a Gitea reviewer request alone doesn't reach the QA pool).
- [ ] All acceptance criteria verified by the mapped tests; coverage ≥ 90/90/90/88 on `src`.
- [ ] Code review completed on both PRs (`claude/code-review`).
- [ ] Each PR body lists the controls checked against Caleb's rule (AC-D01–D03) and their same-box tests.
- [ ] After both merges, `main` passes the full suite (`npm run test:all`, `make test-db`) before the release PR.
- [ ] 18.16.0 on staging: probe it over http first (staging is http-only). Open a status panel on a Down tile, run `>dark`, `status:down` and a group jump at 390 and 820.
- [ ] 18.16.0 in production on Caleb's go; the M14 milestone is marked COMPLETE.
- [ ] No regressions: the existing browser gate and e2e suites green at every merge.

## Agent Autonomy & Checkpoints

GA: guided, with checkpoints.
- **Cycle start:** Caleb approved the specs and the UX (2026-12-05). This plan is the brief for both agents, which run on Opus at high effort per the standing rule.
- **During:** each agent works autonomously in its worktree, with RED commits before GREEN. It stops and asks if it needs a file outside its reservations or finds a spec gap. Spec changes go back through the spec, not the code.
- **Before merge:** QA approval at the head SHA and a passing code review. The orchestrator checks each PR's claims against the code; an approval can be empty, so read the review body.
- **Before deploy:** Caleb's explicit go for production.

## Notes

- **Overlap:** only `src/app/App.tsx` is shared, in disjoint hunks (above). `src/index.css`, `src/api.ts` and `tests/browser-gate/mockApi.ts` belong to #719 alone. #721 keeps its fixed panel height in a Tailwind class, so it never touches `index.css`.
- **Risk to watch:** #719's TASK-012 moves the Compact/List status line out of the tile link without moving a pixel. The 18.15.1 baseline capture (#719's TASK-000) has to exist before that task starts.
- **No Recent:** #721 records nothing; `homepad.recentlyOpened` stays removed (Caleb, 2026-12-05).
- **No "Open in Gatus"** in 18.16.0 (Caleb, 2026-12-05); A11 is unchanged.
- **Commit and PR attribution:** per the session's rules.
