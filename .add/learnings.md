# Project Learnings — homepad

> **Tier 3: Project-Specific Knowledge**
>
> Maintained automatically by ADD agents at checkpoints and reviewed during retrospectives.
> Agents read all three knowledge tiers before starting work.

## Technical Discoveries
- 2026-09-15: Coverage reads far lower than reality because `vite.config.ts` had no
  `coverage.exclude` — config files, `qa-kit/` scripts and a vendored 2,097-line
  `support.js` that a local QA design run left under `qa-artifacts/` (never
  committed, since deleted) plus bundled React copies were counted.
  Reported 61.98% vs 94.85% on `src`. Source: /add:verify at adoption.
- 2026-09-15: `npm run build` must precede `npx vitest run` on a clean checkout —
  `tests/infra/pwa-icons.test.ts` reads `dist/`, so 9 tests fail otherwise.
  Source: /add:verify at adoption.
- 2026-09-15: Node 16 cannot build this repo (`engines: >=20 <23`, `.nvmrc` 22). Since #972, engines is `^22.18.0` and `.nvmrc` pins 22.24.
  Source: /add:verify at adoption.

- 2026-10-11 (L-004): Gitea Actions API — the `id` in `actions/tasks` is NOT the run id
  (`/actions/runs/{that_id}` 404s); the run id is the last segment of the object's own
  `url`. Job logs only at `actions/jobs/{job_id}/logs`. A job log contains the script
  TEXT as well as its output, so grepping for an `echo` string matches twice on success
  and once where it never executed — anchor on the timestamp prefix.
- 2026-10-11 (L-007): `deploy-cmd` runs under `bash --noprofile --norc -e -o pipefail`,
  which is INVISIBLE in ci-shared (the composite declares plain `shell: bash`; Gitea
  expands it). So `curl … | sed '/^---$/q' | kubectl apply -f -` fails nondeterministically:
  curl exits 23 on the closed pipe and pipefail promotes it, AFTER the apply succeeded.
  Reproduced 25/25; download-then-extract 0/40.
- 2026-10-11 (L-002): `ci-docs-approver` can approve but NOT merge (405, review-only
  scope), so a docs PR can sit green AND approved indefinitely.

- 2026-10-12 (L-011): Playwright launches Chromium with `--hide-scrollbars`, so a width
  gate measures as if scrollbars take no space. #518: the #428 group was 303px in the gate
  (macOS and the CI image) but 273px in QA's browser, where page + modal scrollbars take
  15px each. Width gates opt out (`ignoreDefaultArgs: ['--hide-scrollbars']`) and add a
  classic-scrollbar case; reproduce QA's numbers before fixing.

- 2026-10-13 (L-015): A safety guard in one helper doesn't protect a package that bypasses
  it. homepad-api #67 guards `internal/testsupport` against truncating a non-test database, but
  `internal/storage` tests open the database through an unguarded `requireDatabaseURL` and
  `TRUNCATE users … CASCADE`; that's how the `stg-Test*` users got into staging (homepad-api#72).
  Guard the single choke point every path goes through.
- 2026-10-13 (L-016): `curl -H @- -d @-` both read stdin, so every Gitea call 422s and
  nothing is posted. The header takes stdin; the body goes in a file.

## Architecture Decisions
- 2026-09-15: ADD adopts the existing `specs/` directory and house spec format rather
  than introducing a parallel ADD-format spec tree, because `specs/README.md` is already
  the authoritative index and reformatting would create two sources of truth.

- 2026-10-11 (L-003): The recurring "merge race" is a misdiagnosis. ~5s approve→merge is
  89% of all merges (25/28, median 5s) — it is an atomic bot action, not a race. The real
  defect is duplicate QA dispatch with no claim: 10/28 PRs worked by both ada and gracie,
  7/28 with findings landing post-merge. Fix is a lease on `friend.qa.task.<pr>`, not a
  merge delay. Caleb's decision 2026-09-29.
- 2026-10-11 (v29): The personal/admin boundary moved from "who can open arrange mode" to
  "what the mode contains" — `arranging = editMode` (any user, the ★) vs
  `editing = isAdmin && editMode` (shared-catalog affordances). Required because favoriting
  is per-user server-side; gating it on the admin flag would have removed it from every
  non-admin.

## What Worked
- The `tests/infra/` quarantine for source-contract suites: brittle `readFileSync` greps
  over configs and CSS live apart from component tests, so a stylesheet change knows
  exactly which suite it must update.
- Real-browser gate with a mocked API serving `dist/` — catches layout/paint/hit-test
  regressions jsdom cannot, without needing a backend.

## What Didn't Work
- 2026-09-15: `tests/browser-gate/app-grid-fav-a11y-v20.spec.ts:65` hardcodes
  `/home/stitch/work/...` as a screenshot path, so it passes only on one machine and
  fails with ENOENT everywhere else. Absolute paths in tests do not survive their author.
- 2026-09-15: Spec `Status:` lines drift from reality — v13, v21, v22, v28 are built but
  not marked so, and cap5 still says "bug-fix required" for an AC-015 that is implemented
  and tested. Status in prose has no mechanism keeping it honest.

- 2026-10-11 (L-005): Two surfaces stating one fact — checking one proves nothing about
  the other, INCLUDING in tests. `code-splitting.test.ts` greps `src/` and stayed green at
  2 passed while `manualChunks` folded every overlay into the entry chunk and the initial
  download grew 98.8 → 108.2 kB.
- 2026-10-11 (L-006): Thresholds picked by feel were wrong in BOTH directions in one file
  — JS budget 16% too loose, CSS budget 1.7x too tight (set by analogy to the JS ratio
  rather than measured). Build the historical series first.
- 2026-10-11 (L-008): Measuring activity cannot conclude abandonment. Three workflows were
  called dead on last-run date and approved for retirement; two were serving LIVE public
  sites on Caleb's own domains, triggered on `paths:` that simply had not changed. Read the
  trigger. And an approval is for the thing DESCRIBED — when the description is false the
  approval does not transfer.
- 2026-10-11 (L-009): A comment asserting "all callers do X" is a tree-wide claim that ages
  silently. 0016's "CreateUser always supplies it" was false of `seed_demo.go`, which would
  have killed the demo container on every cold start.
- 2026-10-11 (L-010): A QA brief must assert the SHA, never the version — only a release PR
  bumps `package.json`, so "version matches" green-lights any build.

- 2026-10-13 (L-014): A Remote Control send that says "delivered" proves nothing. Four sends
  to joe_tmux_1 never reached Joe, and two of his never reached me; the fourth send's result
  noted the name pointed at a **new session**, and Joe answered every issue within minutes.
  Put the full ask on the Gitea issue first, make the message a pointer, resend everything
  when a send reports a new session under an old name, and treat silence past ~1h as a
  delivery failure.

## Agent Checkpoints
- 2026-09-15 (post-verify, adoption): Gates 1-2 pass, 804/804 unit tests pass,
  browser gate 49/50. Evidence score 11/12 → GA.

- 2026-10-11 (/add:retro, FIRST retro): 26 days, 36 commits, 28 PRs merged, 5 releases
  (16.3.0 → 16.6.0), 42 specs. Learning checkpoints and handoffs both produced NOTHING for
  the whole window — one `learnings.json` entry existed and it was a compliance-bypass
  record. Delivery discipline was strong (strict gates, negative controls on every new
  guard, no self-merges); the knowledge loop was unused. Caleb's decision: start BOTH
  mechanisms. Scores: collaboration 4.1-6.0 band (human), ADD effectiveness 4.3,
  swarm 7.0.

- 2026-10-12 (L-012, cycle-1 complete): 2 days, 6 items in serial order, 7 PRs, 16 issues
  closed with evidence, one QA block (#518) fixed in-PR, 16.7.1 in production. Sizing was
  the weak spot (#428, #367 weren't quick wins). The cycle log and handoff were written
  once at close-out instead of after each merge — do it per merge next cycle.

- 2026-10-13 (L-013, cycle-2 complete): the agent items (A, A2, B, C, E) merged in a day,
  6 PRs, all single-reviewer; 16.7.2 released, not promoted; 8 issues closed with evidence.
  The close then waited ~8h on cluster and pod evidence behind a route that silently dropped
  messages. Gitea auto-closed #455 and #507 from squash titles; use "Refs #N" in PR titles
  when the closing evidence is a separate run.

## Profile Update Candidates


### L-017 — A time-gated next step needs a scheduled trigger, or it stalls until Caleb asks
*2026-10-30 · project · process · high · classified by human*

The 24h staging soak for homepad-api #81 ended 2026-10-27 21:18Z, but Phase 2 didn't start until Caleb asked on 10-29: two days lost. Caleb's retro feedback (collab 7.0): 'I have to follow up too often'. How to apply: whenever a step waits on time (a soak, a QA turnaround, a date), schedule a check-in for when the wait ends (CronCreate or ScheduleWakeup in the session), and act on it without waiting to be asked. Never end a turn with 'I'll do X when Y' unless something will actually wake me when Y happens.


### L-018 — Unblock dependencies on other agents early: escalate on a clock, or route around them
*2026-10-30 · project · process · high · classified by human*

Caleb: 'better follow up to completion and interaction with other agents, or solutions to work around needing other agents.' Evidence: a Gitea comment to Joe sat unseen for 14h, and Joe answered 6 minutes after a direct SendMessage ping; #545 (docs-only) waited 4+ days for QA. How to apply: (1) post every Joe request on Gitea AND by SendMessage to joe_tmux_1, together; (2) if there's no reply within 4h, re-ping, and if still none within 24h, tell Caleb with a concrete workaround; (3) don't let a low-value PR block a high-value one (fold a docs row into the next PR instead of waiting); (4) verify state myself where read-only access allows (e.g. staging over http), rather than asking an agent.


### L-019 — Staging is http-only; an https 404 is not an outage
*2026-10-30 · project · anti-pattern · high · classified by agent*

homepad-staging.<cluster-domain> is served only on Traefik's web entrypoint. Over https every path returns Traefik's 'no router' 404. I reported staging down and pinged Joe twice; Joe found it healthy. How to apply: probe http:// /version.json (200) and /api/me (401) before calling staging down. CLAUDE.md and .add/config.json listed https:// — corrected.


### L-020 — Build work goes to an Opus agent at high effort, with a full brief and side-effect rules
*2026-10-30 · workstation · process · medium · classified by human*

Standing rule from Caleb. Kid-accounts phases built this way each passed QA on the first try. The briefs must include: a worktree on a new branch; TDD; no merge or deploy; check git status before every commit (one agent committed a 17 MB binary); don't start or stop Docker or other services (one did, which auto-started unrelated containers). Verify the agent's claims (PR, SHA, CI, diff) before reporting.


### L-021 — A growth plan that depends on the owner's posts needs those posts scheduled first, not last
*2026-10-30 · project · process · high · classified by agent*

Every M7 funnel fix shipped by 10-17, but visitors went 32 → 35 over 17 days, because no launch post went out; the posts can only come from Caleb's accounts. How to apply: in a time-boxed growth goal, put the owner-dependent action on a dated calendar in week 1, and if its date passes, raise it as the top blocker in every update, with a ready-to-paste draft attached.


### L-022 — An owner-only blocker needs one clear ask with a workaround, then a slower check, not a repeated line
*2026-11-13 · project · process · high · classified by agent*

The web merge train (#565, #566, #568) waited 5+ days on one org setting only Caleb can change. I repeated the same one-line ask in about 60 two-hourly check replies and offered the workaround (a read-only token via Joe) only at about 32h. How to apply: when a blocker can only be cleared by the owner, send one message with the exact click path and one ready alternative within 24h (L-018), then drop the check to daily and say so, instead of posting "no change" every 2h.


### L-023 — Parallel feature builds that touch shared files need a file-reservation map or a planned merge order
*2026-11-13 · project · process · medium · classified by agent*

Three Opus agents built household, backup and widgets at the same time. Each touched the same shell, settings and changelog files, so the three web PRs conflict with each other and must merge serially with rebases. How to apply: at plan time, list the shared files each build touches; reserve them to one agent, or fix the merge order up front and name who rebases.


### L-024 — A no-Docker rule in a brief is not enough; check docker ps before and after an agent run
*2026-11-13 · workstation · anti-pattern · medium · classified by agent*

A build agent started a Postgres container against its brief, repeating a 10-30 retro finding. It cleaned up, but the rule alone did not hold. How to apply: put the reason in the brief (tests must use the existing harness, not a new container), record `docker ps` before dispatch, and compare after the agent reports.


### L-025 — On a GPU-less CI runner, backdrop-filter blur at 3x scale makes WebKit paint in software and time out mobile E2E
*2026-11-13 · project · technical · medium · classified by agent*

The mobile kid-accounts E2E failed in CI only. document.getAnimations() was empty at the stuck steps, so waits would not help; the runner has no GPU and WebKit painted the blur panels in software at deviceScaleFactor 3. Pinning deviceScaleFactor 1 for the mobile project fixed it, and tests/infra/e2e-mobile-project.test.ts pins it. How to apply: measure frame cost on the runner before adding retries or waits.


### L-026 — A test that asserts something never waits must sync on an event, not on wall-clock time
*2026-11-13 · project · anti-pattern · medium · classified by agent*

Widgets #94 passed QA, then main went red on TestWidgets_ServicesNeverWaitOnAnUpstream. The test used timing. The fix (#97) made it deterministic and found a real bug: LoadAll cleared the in-flight flag, so a second fetch could start while one was hung. How to apply: for "never blocks" claims, hold the upstream with a channel and assert the response returns while it is held.


### L-027 — Cycle 4 complete: two features in parallel shipped as 18.16.0; runner capacity was the bottleneck
*2026-12-07 · project · process · medium · classified by agent*

Two Opus agents built #719 and #721 in separate worktrees with disjoint file lists, and the release PR got the shared files (version, changelog, spec index, DS audit list). That worked: there were no merge conflicts, and the follow-up test-merged cleanly. Most of the delay came from CI runners: a queue of duplicate runs, and setup-node/setup-go stalls that run to the 45m cap. QA's auto-merge also doesn't fire when a check is red at approval time. How to apply: re-run only the failed job (no push), batch review fixes into one push, and merge yourself when QA approved the head and every check is green (Caleb, 2026-12-06).


### L-028 — M12 complete: one feature from spec to production in two days
*2026-12-08 · project · process · low · classified by agent*

#723 went through the full sequence: decision (build one item, decline four), spec, UX sign-off, plan, a single Opus build agent, release, prod. The questions in the spec settled the open choices before the UX step, so UX approval took one round. Delays were all infrastructure: a QA run broken when the head moved mid-run, a setup-go stall on the release PR, and about an hour from merge to staging, because the web Kaniko build took 17 minutes. How to apply: when waiting for staging, allow at least 90 minutes before calling it stuck. Check the staging-release run before polling version.json.


### L-029 — M15 complete: a width sweep caught what a few fixed widths missed
*2026-12-09 · project · process · medium · classified by agent*

M15 went from Caleb's screenshot to production in two days: mockup, draft spec, Kare's review (4 majors), approved spec, one Opus build agent, Kare's re-check, a fix PR, release. Kare's re-check after merge found the narrow-header title fell to 80px at widths no test covered: the header floor was measured only at 1440 and 768, while other layout gates (AC-004/AC-015) already covered a set of widths from 641 to 3840px. The fix added a 660–2000px sweep for the header. How to apply: for any layout floor or 'never below N px' rule, test a width sweep, not a few named widths. Also: the build agent ran four rounds of non-blocking review fixes, each restarting CI; tell build agents up front to fix blockers only and list the rest. CI noise this time: a runner networking error, a flaky import-modal focus test, and a staging-gate 'context deadline exceeded' that passed on re-run.
