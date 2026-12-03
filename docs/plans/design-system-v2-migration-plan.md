# Implementation Plan: homepad on design system v2

**Spec:** [`specs/SPEC-design-system-v2-migration.md`](../../specs/SPEC-design-system-v2-migration.md) v0.2.0
**UX:** Kare's mock, `Code/design-system` `docs/mocks/v2/homepad-migrated/` and `docs/mocks/v2/homepad-v21/`, with Caleb's three decisions (design-system #22, comment 23003). Approved.
**Created:** 2026-12-03
**Team:** one build agent, worktrees off `gitea/main`, one PR per round
**Target:** 18.15.0 (cut by the orchestrating session; no round bumps the version)
**Maturity:** GA: every gate blocking, TDD, 90% coverage on `src`

---

## Overview

Twelve code PRs after this docs PR. The first three are foundation (React 19, Tailwind 4 and the registry, the colour round). The next eight swap one view each. The last removes what's dead.

Each round is written test-first:
1. RED: the new expectations (a component's role, a badge's word, a token's value, a computed style in the browser gate) fail on the round's base.
2. GREEN: the swap.
3. Then the full gate set (spec §8), the capture on base and head, and the PR with every changed test listed.

## Findings from reading the code (gitea/main `3a35659`, 18.14.0)

- **The legacy CSS is already in `@layer components`.** Lines 215–5594 of `index.css` are one block. Tailwind 4 makes it a native layer in the same place Tailwind 3 emitted it (after Preflight, before utilities). So R1 needs no "unlayered legacy" import: it replaces lines 1–3 and moves the token blocks out.
- **`npx @tailwindcss/upgrade` would rewrite that block into `@utility` rules**, which can't hold descendant selectors. Use it for the TSX class renames only (its `--` codemods over `src/**/*.tsx`), and migrate `index.css` by hand.
- **One token name collides** (`--accent`). Renamed `--hp-accent` in R1 before the CLI writes v2's `--accent`.
- **The CLI writes `:root` / `.dark` into `src/index.css`.** homepad's `:root` and `.dark` blocks move to `src/styles/hp-tokens.css` first, so the CLI never merges into them (fleet-feed's AC-F05 lesson).
- **The palette is mostly literals** (446 hex, 286 rgba, 123 token reads). The alias round fixes the readers and the surfaces; each view round replaces its own literals.
- **CSP `style-src 'self'`.** Every round runs `csp.spec.ts`. Base UI components are checked for `<style>` injection when first added; any that inject are wrapped or avoided.
- **Byte budgets** (entry JS 105,000 B gzip, CSS 20,500 B gzip). Base UI and the registry components add to the entry chunk only where the top bar and the grid use them; overlays stay lazy. Each round reports the measured sizes.
- **39 files read `index.css` as text.** The ones a round touches are listed in that round below.
- **The registry has no §2.7 components yet.** Local components (spec §5) live in `src/components/local/` with their own tests.

## Rounds

| Round | Branch / worktree | Touches | Depends on | Size |
|---|---|---|---|---|
| R0 | `feat/dsv2-r0-react19` / `homepad-dsv2-r0` | `package.json`, lockfile, type fixes | — | M |
| R1 | `feat/dsv2-r1-foundation` | `package.json`, `vite.config.ts`, `tsconfig.json`, `components.json`, `design-system.lock.json`, `src/index.css` head, `src/styles/`, `src/lib/utils.ts`, `scripts/ds-*.mjs`, `.gitea/workflows/design-system.yml`, TSX class renames, `tests/visual/` | R0 | M |
| R2 | `feat/dsv2-r2-colour` | `src/styles/hp-aliases.css`, `index.css` surfaces (`.app-surface`, glass rules), `index.html`, `public/manifest.webmanifest`, `src/theme/*`, `src/main.tsx`, `src/lib/legacyKeys.ts`, `UserMenu.tsx` (swatch row out), tests | R1 | M |
| R3 | `feat/dsv2-r3-topbar` | `AppHeader`, `UserMenu`, `ThemeControl`, `LauncherTrigger`, `src/components/local/{avatar,kbd,segment}` | R2 | M |
| R4 | `feat/dsv2-r4-widgets` | `WidgetArea`, `StatusBar`, `GlanceStrip`, `AttentionFilterBar`, `glance.css`, `local/status-meter` | R2 | M |
| R5 | `feat/dsv2-r5-grid` | `AppGrid`, `TileDensityToggle`, grid CSS, `local/status-meter` (history) | R4 (status-meter) | L → may split R5a/R5b |
| R6 | `feat/dsv2-r6-add-app` | `TileEditModal`, `ServiceForm`, `tile-remove.css`, `local/radio-group` | R2 | M |
| R7 | `feat/dsv2-r7-settings` | `SettingsPanel`, `WidgetsSettings`, `SystemSettings`, `SigninSettings`, `ServerSettingRow`, `server-settings.css`, `widget-admin.css`, backup UI | R3 (segment) | M |
| R8 | `feat/dsv2-r8-kid` | kid board paths in `AppGrid`/`AppHeader`, `KidEditor`, `AccountsSection`, `household.css` | R3, R5 | M |
| R9 | `feat/dsv2-r9-auth` | `AuthForm`, `JoinScreen`, `ResetPasswordScreen`, `OidcTestResult` | R2 | S |
| R10 | `feat/dsv2-r10-overlays` | `Toasts`, `AlertHistoryPanel`, `UpdateBanner`, `ChangelogOverlay`, `changelog.css`, `CommandLauncher`, `ChunkErrorBoundary`, empty states | R3 (kbd) | M |
| R11 | `feat/dsv2-r11-cleanup` | dead CSS, transitional aliases, lint wiring, spec status | all | S |

**Parallel pairs** (disjoint files, may be open at once): R4 ∥ R6 ∥ R9 after R2; R7 ∥ R10 after R3. R3 and R5 both touch the kid branch of `AppHeader`/`AppGrid` only through R8, which waits for both.

## Per-round steps

### R0
1. Bump `react`, `react-dom`, `@types/react`, `@types/react-dom`; check `@vitejs/plugin-react`, `@testing-library/react`, dnd-kit and jest-axe peer ranges.
2. `npm run typecheck`: fix React 19 type breaks (global `JSX` → `React.JSX`, `useRef<T>()` → `useRef<T>(undefined)` or `null`, ref callbacks that return a value).
3. Full vitest; grep the run for new React warnings.
4. Browser gate + e2e locally; capture is not needed (no visual change), but the dashboard is spot-checked at 1440.

### R1
1. Write the capture spec first (`tests/visual/capture.spec.ts`, `playwright.visual.config.ts`): fixture = Kare's demo board (26 apps, 6 groups, one slow, one down, one not monitored), frozen `Date`, fixed build id, screens dashboard / account-menu / add-app / settings / kid-board / sign-in × 390, 768, 1440 × light, dark. Capture the base.
2. RED tests: `tests/infra/design-system-foundation.test.ts` (components.json shape, lock file shape, index.css head order, no v2 name in `hp-tokens.css`, CLI blocks declare only v2 names, no internal host), `scripts/theme.test.mjs`-style computed-token check in the browser gate.
3. Move token blocks to `hp-tokens.css`; rename `--accent` → `--hp-accent`.
4. Tailwind 4 + `@tailwindcss/vite`; remove PostCSS config; TSX codemods; `@custom-variant dark`.
5. `components.json`, `npx shadcn@4 add` the five items with `DS_REGISTRY_TOKEN` from the keychain in the env only; pin `--theme-font-sans` to the legacy stack (spec §4.4).
6. ds-lock write; `scripts/ds-check.mjs`, `scripts/registry-add.mjs` (from fleet-feed, adapted); workflow.
7. Capture head; diff; fix or list every difference.

### R2
1. RED: alias file shape test (only `var()`/`color-mix()` of v2 tokens), accent-picker-gone tests (no `accent-control`, `homepad.accent` removed at boot, no `data-theme`), theme-color test, `backdrop-filter` allowlist test.
2. `hp-aliases.css`; delete `hp-tokens.css`.
3. Surfaces: ground, glass on the top bar only, solid widget and group panels.
4. Accent removal across `src/theme`, `main.tsx`, `UserMenu.tsx`.
5. Update the token-reading infra tests (`accent-ui-contrast`, `glass-v2`, `health-chip-label-token`, `dark-tile-shadow`, `library-chip-contrast`, …) per spec §7.
6. Capture, axe, touch, focus.

### R3–R10
Each: add the registry items it needs (`shadcn add`, lock rewrite), write the RED tests for the new roles and words, swap the view, delete its legacy rules, update the infra tests that read them, run the gates, capture.

### R11
Delete what no rule reaches (a coverage pass over the built CSS against the capture DOMs), remove the transitional aliases, wire the spacing and colour lints, update the spec status and `specs/README.md`.

## Verification each round

- `npm run lint && npm run build && npx vitest run --coverage`
- `npm run test:gate` (the specs for the touched views, plus `csp.spec.ts`), `npm run test:e2e` for the touched flows
- `npx playwright test -c playwright.visual.config.ts` on base and head; axe, touch and focus run inside it
- `node scripts/ds-lock.mjs --check`
- PR body: what changed, deleted selectors and the `index.css` line delta, every changed test, bundle sizes, the capture paths, the design-system issue comments for local components.

## Risks

| Risk | Mitigation |
|---|---|
| Tailwind 4 layer order changes a rendering where a legacy rule out-specified a utility | R1 capture diff, fixed or listed before merge |
| A Base UI part injects a `<style>` element (CSP) | `csp.spec.ts` on every round; replace the part |
| Entry JS budget | keep overlays lazy; measure each round; raise only with a measured reason |
| Registry unreachable from CI | ds-check retries a ui.shadcn.com outage once, then warns; a Gitea 404 is a token problem and fails |
| R5 too large for one review | split into R5a/R5b at the group/tile seam |
| Kid board regressions | R8 waits for R3 and R5; kid gates (403 recorder) run in every round that touches `AppGrid`/`AppHeader` |
