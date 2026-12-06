# Implementation Plan: Smarter search, Ctrl-K actions, groups and filters (#721)

**Spec:** [`specs/SPEC-command-palette-actions.md`](../../specs/SPEC-command-palette-actions.md) v0.2.0 (APPROVED 2026-12-05: no Recent, empty box as today, jump to a group)
**UX:** [`specs/ux/command-palette-actions-ux.md`](../../specs/ux/command-palette-actions-ux.md) (APPROVED 2026-12-05). Mock: `docs/mocks/m14/command-palette.html`
**Created:** 2026-12-05
**Team:** one build agent (Agent-2 in cycle 4), in its own worktree, in parallel with #719 (Agent-1)
**Estimated effort:** 31h of task time + 15% contingency ≈ **36h, about 4.5 working days** for one agent
**Target:** 18.16.0. Web only, no API change, no migration. No version bump in the feature PR.
**Maturity:** GA. All gates are blocking, strict TDD, 90% coverage on `src`.

---

## Overview

Ctrl-K keeps finding apps the way it does today, and gains:

- **role-aware actions** (15 for an admin, 11 for a member, 4 for a kid);
- **group rows** that jump to the group;
- **filters**: `status:`, `group:`, `is:favorite`;
- **`>`** for actions only;
- **value completion** for `status:` and `group:`.

The panel also changes:

- it gets a reserved hint line and keeps a fixed height;
- rows show status words instead of dots.

There is no Recent: nothing is recorded and no storage key is written.

## Findings from reading the code (gitea/main `24cc324`, 18.15.1)

- **`CommandLauncher.tsx` (450 lines)** builds sections from `services` only (`buildSections`, `:61-81`). Rows are `<a role="option">` activated by `.click()` on Enter (`:162-168`). The flat index drives `aria-activedescendant`. The web row is appended after the flat list. All of this generalises to a `Row[]` union (spec §5.2), with apps staying anchors.
- **Ranker** (`src/lib/ranker.ts`) is service-specific (`bestHit` reads name, category, description). Its `matchField` is the reusable part. The plan exports a generic `rankBy<T>(query, items, fields)` and keeps `rankServices` as a thin wrapper, so existing ranker tests stay byte-identical.
- **The menus' callbacks live inline** in `App.tsx`'s `<AppHeader …>` element (`:537-566`): `onOpenLibrary`, `onOpenCustomAppForm`, `onOpenAdminSettings`, `onOpenMySettings`, `onOpenAccounts`, `onGoToDashboard`, `onLogout`, `onToggleEdit`, `onAlertClick`. The palette needs the same ones. TASK-008 lifts them into one `appActions` object built just above the JSX and passes it to both `AppHeader` and `CommandLauncher`. No behaviour changes.
- **Other handlers:**
  - theme: `useTheme()` from `src/theme/theme.tsx`, with its own rollback;
  - refresh: `useServicesContext().refresh()`, returning `'refreshed' | 'unreachable' | 'still-stale'`;
  - "Show only these": `onAttentionOnly` (`App.tsx:290`);
  - changelog: `setChangelogOpen`.
- **Group jump needs no `AppGrid` change.** Each box has `data-box-id` (`AppGrid.tsx:1321`) and its heading `.app-grid-box-title` with `tabIndex={-1}`. The Favorites box's heading is `[data-testid="favorites-box-title"]`. The palette scrolls to that heading and focuses it.
- **Fixed height without touching `index.css`.** `.launcher-panel` sets `max-height` in `index.css:608-620`. A Tailwind `h-[min(60vh,520px)]` on the panel element in `CommandLauncher.tsx` wins (the utilities layer beats components). This keeps `index.css` out of #721 entirely (see the reservations below).
- **Status in rows** uses `statusDotClass` (`src/alerts/alerts.ts`) and an sr-only raw value. The alert history still uses `statusDotClass`, so it stays; only the launcher stops calling it.

## Acceptance criteria analysis

| AC group | Tasks | Complexity | Notes |
|---|---|---|---|
| AC-017–025 (filters, `>`, hint) | TASK-001, 005 | Medium | A pure parser, unit-tested to the edges |
| AC-009–014 (actions, roles) | TASK-002, 006, 008 | Medium | Role filter and menu parity are the risk |
| AC-001–008, 015, 026, 030, 033 (sections, rows, model) | TASK-003, 007 | **Complex** | Refactor of the one combobox; keep every existing test green |
| AC-016 (jump) | TASK-009 | Simple | DOM lookup by `data-box-id` |
| AC-027 (nothing recorded) | TASK-004 | Simple | Storage spy |
| AC-031, 032, 034, 035 (no movement, sizes, a11y) | TASK-011, 012 | Medium | The same-box suite |
| AC-036 (budget) | TASK-010 | Simple | Measure |

## Phase 0: Preparation (1h)

| Task | Description | Effort |
|---|---|---|
| TASK-000 | Worktree `../homepad-m14-721` on `feat/command-palette-actions` from `gitea/main`. Fixture `tests/browser-gate/paletteMocks.ts` (**new file**; `mockApi.ts` is #719's): five groups (Favorites, Media, Home, Network, Tools), one app per status, a "Darktable" app, sessions for admin, member and kid. | 1h |

## Phase 1: RED, the failing tests first (8h)

| Task | Test (file → name) | AC | Effort |
|---|---|---|---|
| TASK-001 | `src/launcher/parseQuery.test.ts`: `>` only when leading; the three keys, case-insensitive; aliases (`degraded`, `up`, `not-monitored`); OR within a key and AND across keys; quoted and prefix `group:`; bare key → `completing`; unknown key is text; bad values → `errors`; `"status:down"` quoted is text | AC-017–024, §8 | 2h |
| TASK-002 | `src/launcher/actions.test.ts`: the role table (admin 15 rows incl. the three themes, member 11, kid 4); no admin id for member or kid; `available()` for "Show only apps that need attention" (attention > 0 and not arranging); "Done arranging" label while arranging; **menu parity** (every action id maps to a gear/user-menu test id, except the four named extras); refresh outcome announced in the Health card's words | AC-009–014 | 2h |
| TASK-003 | `src/launcher/CommandLauncher.test.tsx` (extend): sections in order Apps → Groups → Actions → web; one keyboard list across sections, wrapping; live message with the split; listbox named "Results"; placeholder per role; status words in rows (no `statusDotClass`); value rows fill the field and keep focus; no-results copy per case (§6.2); filters hide groups, actions and web | AC-001–008, 015, 021–026, 033 | 2.5h |
| TASK-004 | `src/launcher/CommandLauncher.test.tsx` → "empty box is favorites then groups, no recent" and "nothing recorded": a `Storage.prototype.setItem` spy sees no call after picking an app, a group and an action | AC-026, 027 | 0.5h |
| TASK-004b | `tests/browser-gate/command-palette.spec.ts`: failing skeletons of every Phase 3 test, names fixed | — | 1h |

Existing tests that must stay green unchanged: `launcher-os-hint`, `mobile-launcher-ux` (footer hidden on coarse pointers), `web-search` (AC-030), `ranker.test.ts`. Tests whose words change by design: the "Services" listbox name, the placeholder, "No services match", the sr-only status (`not-monitored.test.tsx`, `launcher-a11y.test.tsx`). Each change goes in the PR body (AC-004).

## Phase 2: GREEN, the implementation (14h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-005 | `src/launcher/parseQuery.ts`: the pure parser (spec §5.1). | 2h | TASK-001 |
| TASK-006 | `src/launcher/actions.ts`: `PaletteAction[]` with ids, words, keywords, roles, `scope`, lucide icons (already a dependency), `available`, `run(ctx)`. `AppActions` type. | 2h | TASK-002 |
| TASK-007 | `CommandLauncher.tsx` refactor onto `Row` (spec §5.2): `buildRows(parsed, services, groups, actions, role)` as a pure function; one renderer per row kind with the shared slots (icon, words, secondary, status words, ⏎); the hint line (one line, `aria-hidden`, truncating); `h-[min(60vh,520px)]` on the panel; the footer gains "> actions"; status words from `tileStatusParts` (a read-only import from `src/grid/tileStatus.ts`; #719 changes only that file's comment and `fmtUptime`'s home, both additive); the live message with the split. `src/lib/ranker.ts` exports `rankBy`. | 6h | TASK-003, 005, 006 |
| TASK-008 | `App.tsx`: build `appActions` once (theme, logout, arrange, dashboard, my settings, refresh, alerts, changelog, attention, library, custom app, admin settings, accounts) above the JSX. Pass it to `<AppHeader>` (same callbacks, now named) and `<CommandLauncher>` with `role` and the groups list (from the services already loaded; the Favorites box when any favourite exists). | 2h | TASK-006 |
| TASK-009 | Group jump: close, then `requestAnimationFrame` → scroll `[data-box-id="…"] .app-grid-box-title` (or the Favorites title) into view and `focus()`; respects reduced motion (`behavior: 'auto'`); folded groups stay folded; no request. | 1h | TASK-007 |
| TASK-010 | Budget: build and `bundle-budget.test.ts`. The launcher is in the entry today; if `actions.ts` plus its icons push entry JS over 105,000 B, load the actions list with the palette's first open (dynamic import, prefetched on idle). | 1h | TASK-007 |

## Phase 3: Browser gate (6h)

`tests/browser-gate/command-palette.spec.ts`, using `paletteMocks.ts`, at **390, 820, 1440 × light, dark**, with touch emulated at 390 and 820.

| Task | Test name | Asserts | AC |
|---|---|---|---|
| TASK-011 | "> actions: theme dark" | One row, selected; Enter closes the palette and turns the page dark; focus returns | AC-002, 013, 023 |
| | "role-aware actions" | Admin, member and kid sessions: `>`, `admin`, `accounts`, `add`, `>admin`. The member's and kid's DOM has no admin label; the kid sees exactly Theme ×3 and Log out; the kid 403 recorder is empty | AC-009–011 |
| | "status filter" | `status:down`, then adding `status:slow`, then adding text; only apps; hint line words; live message | AC-017, 020, 021, 025 |
| | "group completion" | `group:` value rows, Enter fills the field and keeps the caret; quoted group | AC-018, 024 |
| | "jump to a group" | Heading in view and focused, fold unchanged, no network request | AC-016 |
| | "honest no-results" | The four cases, copy and live message | AC-022, §6.2 |
| | "nothing recorded" | No `localStorage` key added after picks; the empty box unchanged | AC-027 |
| | **"same boxes in every mode"** | The panel's `boundingBox()` and the hint line's box equal across: empty, `s`, `status:down`, `>`, `group:`, `zzzz`, and each selection move; every row's box is the same selected or not (Arrow through all rows, compare each to its unselected box) | AC-031 |
| | **"row heights and touch"** | Every option ≥ 44px tall; footer hidden on a coarse pointer; the hint line visible at 390 | AC-032 |
| | "reduced motion" | No running animations after open, beyond the existing fade made instant | AC-035 |
| TASK-012 | Capture run: a new file `tests/visual/capture-palette.spec.ts` (the existing `tests/visual/**` files are #719's) captures the empty box, "dark", `>` and `status:down`, so axe `color-contrast` = 0, including status words in a selected row | | AC-034 |

## Phase 4: Polish (2h)

| Task | Description | Effort |
|---|---|---|
| TASK-013 | Docs in this PR (disjoint from #719's): status lines of `archive/v8-command-launcher.md`, `SPEC-mobile-launcher-ux.md`, `SPEC-favorites-recents.md` (Recent stays gone), `not-monitored-state.md`, `SPEC-kid-accounts.md`, `SPEC-status-widgets.md`; this spec's Status. **Not** `specs/README.md` or `SPEC-design-system-v2-migration.md` (the release PR). | 0.5h |
| TASK-014 | `/add:verify`: lint, typecheck, vitest with coverage, `test:gate`, `test:e2e`. PR body: the controls checked against §3.1 and their same-box tests, and the changed expectations. | 1.5h |

## Effort summary

| Phase | Hours |
|---|---|
| 0 Preparation | 1 |
| 1 RED | 8 |
| 2 GREEN | 14 |
| 3 Browser gate | 6 |
| 4 Polish | 2 |
| **Total** | **31h + 15% ≈ 36h (≈ 4.5 days, one agent)** |

Critical path: TASK-001 → 005 → 007 → 011. TASK-006 and 008 (actions, App wiring) run beside the parser.

## File reservations (for cycle 4)

**#721 owns** (Agent-2; #719 must not touch):
- `src/launcher/**` (`CommandLauncher.tsx`, new `parseQuery.ts`, `actions.ts` and their tests, the existing launcher tests)
- `src/lib/ranker.ts`, `src/lib/ranker.test.ts`
- `tests/browser-gate/command-palette.spec.ts` (new), `tests/browser-gate/paletteMocks.ts` (new)
- `tests/visual/capture-palette.spec.ts` (new)

**Read only for #721:**
- `src/grid/tileStatus.ts` (imports `tileStatusParts`)
- `src/theme/theme.tsx`, `src/services.tsx` (hooks)
- `src/alerts/alerts.ts`

**Not touched by #721:**
- `src/index.css`
- `src/api.ts`
- `api/**`
- `tests/browser-gate/mockApi.ts`
- `src/grid/**`

**Shared, in separate hunks:**
- `src/app/App.tsx`. #721 changes only the `<AppHeader …>` props (`:537-566`, the callbacks become `appActions.*`), the `<CommandLauncher …>` element (`:752-755`), and a new `appActions` block just above the returned JSX. #719 changes only the `<AppGrid …>` element (`:687-707`).

## Risks

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| The `Row` refactor breaks an existing launcher behaviour (focus restore, web row, Tab trap) | Medium | High | Every existing launcher test stays green; changed words are listed |
| An admin action leaks to a member or kid | Low | High | Pure role filter plus DOM checks for all three roles, plus the parity test |
| Lifting the header callbacks changes a menu's behaviour | Low | Medium | Same functions, only named; `gear-menu`, `UserMenu` and `top-bar-r3` tests unchanged |
| The fixed height looks empty with a few apps (kids) | Medium | Low | Approved in the mock; the empty space is below the results |
| Entry budget | Medium | Medium | TASK-010 measures; lazy-load the action list if needed |
| `App.tsx` merge conflict with #719 | Low | Low | Disjoint hunks (above); #721 merges second and rebases |

## Deliverables

PR `feat: Ctrl-K actions, groups and filters (#721)` into `main`. Web only, no version bump.

## Plan history

- 2026-12-05: created from spec 0.2.0 (approved).
