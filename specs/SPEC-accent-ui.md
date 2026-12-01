# Spec: Accent-aware chrome (`--accent-ui`)

**Spec ID:** SPEC-accent-ui
**Version:** 0.1.0
**Created:** 2026-11-30
**Author:** Claude (Caleb picked Option B on #724 on 2026-11-30)
**Status:** BUILT 2026-11-30, not yet released (the code PR that closes #724 and #820). Product: Caleb chose Option B 2026-11-30. Design: Kare signed, comment 21485 on #724.

**As built:** the sign-in focus rings used `--accent-mid` (yellow about 1.4:1 in light), the same miss as #820, so they moved to `--accent-ui` too; `accent-ui-usage.test.ts` holds `--accent-mid` to the decorative list as well.
**Repo:** `Code/homepad` (web app only; no API change, no migration)
**Issues:** #724 (accent is ambient-only or accent-aware), #820 (`--accent-3` ring under 3:1 in light)
**Target version:** next minor
**Amends:** SPEC-glass-v2-accent §2 G4 and §5 ("accent never touches a ring token"). Status colour and body text stay accent-proof.

---

## 1. Overview

The accent picker re-hues the backdrop, the wordmark, the avatar and about 30 CSS rules that read `--accent-3` (focus rings, the triage locate ring, the pressed "Show only these"). Buttons, toggles and the gear's active state stay a fixed indigo. With an orange accent the page shows two brands.

Caleb chose **Option B**: the accent drives the chrome. Two new tokens carry it, and both are safe for every accent in both modes:

- `--accent-ui`: focus rings, the locate ring, pressed and selected fills, primary buttons, the pencil, edit and grab outlines, spinners.
- `--accent-ui-ink`: text and icons on an `--accent-ui` fill.

This also fixes #820. `--accent-3` measures 2.37:1 (yellow) and 2.89:1 (orange) against the light box, under the 3:1 a focus ring needs.

## 2. Checked against the code

Checked at `26799b9` (gitea/main, 18.12.0).

| Claim | What the code says |
|---|---|
| Rings ride `--accent-3` | True: `.health-chip`, `.health-attention-*`, `.attention-filter-banner-all`, `.launcher-trigger`, `.app-grid-tool` focus, `.is-located` outline and pulse, `.density-toggle-btn`, `.auth-cta` fill (`src/index.css`). |
| 13 indigo uses in TSX | True: UserMenu 1, UpdateBanner 1, AppHeader 4 (link ring, gear ring, gear active, kid toggle ring), AuthForm 1, LibraryBrowse 2, HomepageImportModal 1, Toasts 1, ThemeControl 1, TileEditModal 1. |
| More indigo in CSS | True: about 80 hard-coded `#4f46e5` / `#6366f1` / `#818cf8` / `#4338ca` / `#a5b4fc` / `#c7d2fe` values in `src/index.css`. Some are rings and fills, some are text labels. |
| #724's dead CSS | Already gone. SPEC-dashboard-empty-loading removed it in 18.7.0 (#736) and `tests/infra/retired-css.test.ts` keeps it gone. Kare's sign-off asks for nothing more. |
| Red accent vs status | `--accent-3` red `#d63437` vs light `--v-down` `#d23a3d`: ΔE76 4.7, the same colour to the eye. |

## 3. Scope

### In scope

- `--accent-ui`, `--accent-ui-ink` and `--accent-ui-hover`, per accent and per mode.
- Every focus ring, the locate ring, pressed and selected states, primary fills, the pencil, edit and grab outlines and spinners move to them, in TSX and CSS.
- A contrast test over all 8 accents × 2 modes, run in CI.

### Not in scope

- **Indigo text labels in CSS** (`.menu-check`, `.role-pill`, `.edit-mode-banner`, `.alert-row-visit`, `.library-manage-link`, `.settings-save-flag`, `.accounts-edit`, `.tile-icon-tab.is-active` label, `.tile-icon-scope-pill`, `.tile-edit-btn-ghost`, `changelog.css`, `backup-import.css`). Text needs 4.5:1 and `--accent-ui` only promises 3:1 against the box (orange light is 4.31:1). A follow-up issue can add a text token.
- The decorative accent: wordmark, avatar, launcher selection bar, hover tints, the backdrop. They keep `--accent`, `--accent-mid` and `--accent-3`.
- #724's other items: one neutral/glass token layer per surface, and splitting `index.css` into surface files. Both touch every UI branch; they wait for a quiet window between releases.
- Status colours. They never follow the accent (#352).
- The picker itself: same 8 accents, still per device.

## 4. Design

### 4.1 Token values

Light mode (box `#eaeef4`, ink `#fff`):

| Accent | `--accent-ui` | vs box | white ink | Note |
|---|---|---|---|---|
| blue | `#2e63e0` | 4.53 | 5.28 | = `--accent-3` |
| teal | `#0f766e` | 4.70 | 5.47 | `--accent-3` ink was 3.77 |
| green | `#0b7a4a` | 4.63 | 5.39 | `--accent-3` ink was 3.62 |
| yellow | `#8a5a00` | 5.09 | 5.93 | Kare's value; #820 |
| orange | `#b45309` | 4.31 | 5.02 | Kare's value; #820 |
| red | `#b91c4a` | 5.42 | 6.31 | rose; ΔE76 20.3 from `--v-down` |
| pink | `#c0306e` | 4.64 | 5.40 | `--accent-3` ink was 4.42 |
| purple | `#6a4fcf` | 4.97 | 5.78 | = `--accent-3` |

Dark mode (box `#131623`): `--accent-ui` is the accent's `--accent` (lowest is red `#ff9a9c`, 8.87:1), and `--accent-ui-ink` is `#0b0d16` (lowest 9.56:1).

`--accent-ui-hover` mixes 15% black into `--accent-ui` in light and 15% white in dark. Both move away from the ink, so ink contrast only goes up.

### 4.2 Where the tokens go

- Focus rings: `ring-[color:var(--accent-ui)]` in TSX, `var(--accent-ui)` in CSS.
- Pressed and selected fills (theme segments, import source, click action, Library "Show", "Show only these", width picker, settings switch, kid tri-state): `--accent-ui` fill, `--accent-ui-ink` text.
- Primary buttons (Update banner Refresh, tile edit Save, iframe "Open in new tab", sign-in): `--accent-ui` / `--accent-ui-ink`, hover `--accent-ui-hover`.
- Gear active: `--accent-ui` icon on a 12% `--accent-ui` tint.
- Pencil, edit ring, grab border, pressed grip, tab indicator: `--accent-ui`.
- Locate ring and its pulse (#820): `--accent-ui`.

Because the dark value is already in the token, the `.dark` override rules that only swapped `#4f46e5` for `#818cf8` go away.

## 5. Acceptance criteria

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-001 | Every accent in `ACCENTS` (`src/theme/accent.ts`) resolves `--accent-ui` and `--accent-ui-ink` in light and in dark from `src/index.css`, with the values in §4.1. | Must |
| AC-002 | `--accent-ui` is ≥3:1 against the box: `#eaeef4` light, `#131623` dark. All 8 accents × 2 modes. (Kare 1, #820) | Must |
| AC-003 | `--accent-ui-ink` is ≥4.5:1 on `--accent-ui`, and on `--accent-ui-hover`. All 8 × 2. (Kare 1) | Must |
| AC-004 | The red accent's `--accent-ui` is ΔE76 ≥15 from `--v-down` in the same mode. No `[data-theme]` block sets a `--v-*` status token. (Kare 3, #352) | Must |
| AC-005 | The AC-002–004 checks are a `tests/infra` suite that reads `src/index.css` and the accent list from `accent.ts`, and runs in CI's web job. An accent added to the picker without passing tokens fails it. (Kare 4) | Must |
| AC-006 | No `indigo-` class and no indigo hex in `src/**/*.tsx` outside tests. The 13 uses in §2 use the tokens. (Kare 2) | Must |
| AC-007 | No focus ring, locate ring or pulse, pressed fill or primary fill in `src/index.css` reads `--accent-3` or a hard-coded indigo hex. The §3 text labels are the only indigo left, and the test names them. | Must |
| AC-008 | The gear's active icon is ≥3:1 against its 12% tint over the box, all 8 × 2. | Must |
| AC-009 | The decorative uses of `--accent`, `--accent-mid` and `--accent-3` (wordmark, avatar, launcher bar, hover tints, ambient blobs) are unchanged. | Must |
| AC-010 | No API change. The entry CSS gzip budget is not raised. Lint, typecheck, build, vitest, browser gate and e2e pass. | Must |

## 6. Test cases

| AC | Test |
|----|------|
| AC-001–005, AC-008 | `tests/infra/accent-ui-contrast.test.ts`: parses the `:root`, `.dark`, `[data-theme]` and `:root:not(.dark)[data-theme]` blocks, resolves each accent per mode, and checks WCAG ratios, ΔE76 and the tint composite. |
| AC-006, AC-007 | `tests/infra/accent-ui-usage.test.ts`: greps `src/**/*.tsx` for `indigo-` and indigo hexes; greps `src/index.css` ring, outline, pressed and primary rules for `--accent-3` and indigo hexes. |
| AC-009 | Existing `glass-v2.test.ts` and `accent.test.ts` stay green. |
| AC-010 | `bundle-budget.test.ts`, the browser gate and e2e. |

## 7. Sign-offs

| Role | Who | Status |
|------|-----|--------|
| Product | Caleb | Approved 2026-11-30: Option B |
| Design | Kare | Signed, comment 21485 on #724 (conditions 1–4 are AC-002–006) |
| Implementation | Claude | Next PR, closes #724 and #820 |
