# Spec: homepad on the homelab design system v2

**Spec ID:** SPEC-design-system-v2-migration
**Version:** 0.3.0
**Created:** 2026-12-03
**Author:** Claude (build agent). Caleb set the goal on 2026-12-03 and made the three open design calls himself (design-system #22, comment 23003).
**Status:** IMPLEMENTED in 18.15.0 (pending release). Rounds R0–R11 built; what stays on legacy code is listed in §11.1. APPROVED UX: Kare's mock + Caleb's decisions (§3).
**Repo:** `Code/homepad`, web app only. No API change, no migration. The Go API in `api/` is out of scope.
**Target version:** 18.15.0 (the orchestrating session cuts the release; no round bumps the version or edits `CHANGELOG.md` / `src/changelog.json`).
**Plan:** [`docs/plans/design-system-v2-migration-plan.md`](../docs/plans/design-system-v2-migration-plan.md)
**Upstream:** `Code/design-system` `specs/SPEC-design-system-v2.md` 0.7.3 (the "DS spec" below): §1.1–1.2, §2.1–2.5, §2.7, §2.8 (the fleet-feed rounds this spec copies), §6 "utility: homepad dashboard".
**Amends:** SPEC-glass-v2-accent (the backdrop blobs and the per-device accent go), SPEC-accent-ui (`--accent-ui` becomes an alias of `--primary`), SPEC-v15 glass (glass is chrome only).

---

## 1. Overview

homepad moves onto the homelab design system v2: shadcn/ui components on Base UI and Tailwind 4, the `utility` theme with homepad's `indigo` accent, pulled from the `@homelab` registry and pinned by tag. It ships as 18.15.0.

The work is a REPLACE. Every feature, state, shortcut and layout fix that homepad has today must still be there after the last round (§6). The look changes on purpose, in the ways the approved mock shows (§3).

It lands as a series of rounds, one PR each, merged through the normal pipeline (CI, `claude/code-review`, `claude/qa`). Each round leaves `main` releasable: no half-swapped screen, nothing that looks broken. Until a view's round lands, its old CSS keeps winning (the strangler path, DS spec §2.5.2).

### User stories

- As **Caleb**, I want homepad to look like the other household apps (pillo, rigticket, fleet-feed), so the homelab reads as one product.
- As **a household user on the iPad**, I want status I can read without relying on colour, controls I can hit with a thumb, and the same app I know: my favourites, my order, my groups.
- As **a kid on the family iPad**, I want big tiles that open my apps, and nothing I can break.
- As **Stitch or the next agent**, I want homepad's controls to be registry components, so a design fix lands once, upstream, and reaches homepad with a tag bump.

## 2. Checked against the code

Checked at `3a35659` (gitea/main, 18.14.0) on 2026-12-03.

| Claim | What the code says |
|---|---|
| React 18.3, Vite 5, Tailwind 3.4 | True. `react` / `react-dom` `^18.3.1`, `vite` `^5.4.8`, `tailwindcss` `^3.4.13` through PostCSS (`postcss.config.cjs`, `tailwind.config.ts`, `darkMode: 'class'`). |
| A ~5,600-line `src/index.css` | 5,594 lines. Lines 1–3 are `@tailwind base/components/utilities`. Lines 12–209 are the token blocks (`:root`, `.dark`, eight `[data-theme]` blocks and their light/dark field rules). **Lines 215–5594 are one `@layer components { … }` block**: every legacy rule. Eight more stylesheets (`glance.css`, `changelog.css`, `household.css`, `server-settings.css`, `widget-admin.css`, `tile-remove.css`, `library-dup.css`, `backup-import.css`) are plain CSS imported by their components. |
| homepad already uses Preflight | True. `@tailwind base` is Tailwind 3's Preflight, and the markup relies on it (button and heading resets). So R1 keeps Preflight on (§4.2); the DS spec's "Preflight off" step is for apps that never had it. |
| Token collisions with v2 | 63 custom properties are declared in `index.css`. **One** collides with a v2 name: `--accent` (homepad: the light accent chrome hex; v2: the neutral hover fill). `--mono` and `--sans` don't collide (v2 says `--font-mono`, `--font-sans`). |
| The palette is mostly literals, not tokens | `index.css` has 446 hex literals and 286 `rgb()`/`rgba()` literals against 123 `var(--v-*)` reads. So unlike fleet-feed, an alias layer alone can't recolour the app. The alias round (R2) recolours the token readers and the surfaces (ground, glass, text, status, accent); each view round replaces its own literals. |
| Accent picker | `src/theme/AccentControl.tsx` (8 swatches in the account menu's Appearance section), `src/theme/accent.ts` (`initAccent` at boot from `localStorage['homepad.accent']`, applied as `data-theme` on `<html>`). **Client-only**: no API field, no migration. `avatarColor` on accounts reuses the accent ids but is a separate, server-stored identity colour, and stays. |
| Content-Security-Policy | `style-src 'self'` (no `'unsafe-inline'`), `script-src 'self'` plus one hash for the theme boot script in `index.html` (`nginx-security-headers.conf`). React `style={}` writes through CSSOM and is allowed. A `<style>` element or a `style="…"` attribute in served HTML is blocked, and `tests/browser-gate/csp.spec.ts` fails on any violation. |
| Byte budgets | `tests/infra/bundle-budget.test.ts`: entry JS ≤ 105,000 B gzip, entry CSS ≤ 20,500 B gzip. |
| Tests that read CSS as text | 39 files read `src/index.css` (19 in `tests/infra/`). They are source contracts and move with the rules they pin (§7). |
| Registry | `Code/design-system` tags v2.0.0, v2.0.1, v2.1.0. **v2.1.0 ships the 20 v2.0 components only.** The §2.7 components (`status-meter`, `progress`/`meter`, `segment`, `radio-group`, `avatar` + identity palette, `kbd`) are specced and mocked but not built. `theme-utility` and `accent-homepad` are byte-identical across all three tags. |
| Baseline tests | `npx vitest run`: 190 files, 3,084 tests, green. |

## 3. The approved UX

The UX artifact is **Kare's homepad-on-v2 mock** plus **Caleb's three decisions**. Together they are approved; nothing in this spec reopens them.

- **Mock (v2.0):** `Code/design-system` `docs/mocks/v2/homepad-migrated/` (README, 6 screens × 390 / 768 / 1440 × light / dark, gate report). Screens: dashboard, tile-states, add-app, account-menu, settings-widgets, kid-board. The "before" frames are homepad 18.8.0 (`before/`).
- **Mock (v2.1 components):** `docs/mocks/v2/homepad-v21/`: the same screens re-done with `status-meter`, `segment`, `radio-group`, `avatar` and `kbd`. Where homepad needs one of these, it follows this mock (§5).
- **Caleb's decisions** (design-system #22, comment 23003, 2026-12-03):
  1. **Glass only on the top bar.** Clock, weather, Health and the group panels become solid cards.
  2. **Dark ground is utility's neutral gray**, not navy. No neutral override.
  3. **The per-user accent picker goes.** homepad uses the build-time `indigo` accent only. AccentControl is removed. Stored accent preferences are ignored safely (§4.5).

What the mock changes, in the words of its README:

| # | Change | Round |
|---|---|---|
| U-1 | Status is a **symbol and a word**: `✓ Online`, `▲ Slow`, `✕ Down`, and a dashed `? Not monitored` with no fill. Colour is never the only signal. Symbols carry U+FE0E. Outside a control it is a badge; on a tile the tile itself carries the tier (§3.1). | R5 (tiles), R4 (Health) |
| U-2 | Group headers carry a status badge such as `✓ 6 up` (or `✕ 1 down`), outside the collapse button (§3.1). | R5 |
| U-3 | A group is a **heading over a grid of tile cards**, not a glass panel holding tiles. Phones get **2 tiles per row**. | R5 |
| U-4 | **Add app** is a bottom sheet on phone (< 640px) with a pinned footer, and a centred dialog on iPad and desktop, with all 7 fields. | R6 |
| U-5 | The **kid board** keeps big tap targets and has no edit controls; a badge shows only when an app isn't working. | R8 |
| U-6 | The top bar floats 16px in with a rounded rim; search is an outline button with a ⌘K hint (hidden on touch). Gear, bell and account are 44×44 on touch. | R3 |
| U-7 | Clock, weather and Health are opaque cards. Health leads with a status badge, a title and a large "N up", then the meter and a legend with counts. | R2 (cards), R4 (contents) |
| U-8 | The account menu is a `dropdown-menu`: identity, Appearance (System / Light / Dark), My Dashboard, Administration, Sign out. Items are 44px tall on touch. | R3 |
| U-9 | Settings sections are `tabs`; widget rows are a label + `switch`; Units is a segment, Time is a radio group. | R7 |

### 3.1 Hard rule: one shape per control (Caleb, 2026-12-03)

Caleb set this rule on 2026-12-03, about fleet-feed's filter chips (a registry badge pill inside a button pill), relayed by Joe: *"a circle in a circle is garbage. the text needs to be inside the bigger circle, not nested middle circle. the entire pill should change color. also, the size should not change when icon added. that is never good design, stuff moving."* It applies to every round, and every round's PR is checked against it. Upstream it is a design-system issue; fleet-feed's fix is on design-system branch `stitch/ff-chip-single-pill`, and homepad reuses that approach if it lands in a tag.

| ID | Rule | Checked by |
|---|---|---|
| AC-D01 | **One shape per control.** No badge or pill inside a pill, chip, button, tab, segment or tappable tile. A control's state is drawn on the control itself. | Review, plus a test per control where practical: no `[data-slot=badge]` inside a `button`, `a`, `[role=tab]`, `[role=radio]` or `[role=menuitemradio]` in the round's screens (capture run). |
| AC-D02 | **Selected recolours the whole control.** Selected or pressed changes the control's fill, rim and text together. Never a smaller shape lit up inside it. | Review + the round's component tests assert the classes/computed colours on the control element. |
| AC-D03 | **No movement.** A state change (a check icon, a count, a bold label, a ring appearing) never changes the control's size or moves anything around it. The icon slot is reserved; a ring is an outline or box-shadow, never a border that adds width. | A test per control where practical: the control's bounding box is the same before and after the state change (browser gate or capture run). |

**How it applies to the mock.** Where Kare's mock nests a shape in a control, this rule wins:
- **Tiles (U-1).** A tile is a tappable card, so its status is **not** a badge pill inside it. The tile itself carries the tier (AC-T03's triple encoding on one shape): Online = the plain card; Slow = `--warning-border` rim; Down = `--danger-border` rim on a `--danger-subtle` fill; Not monitored = a dashed `--muted-foreground` rim with no fill. Inside, the glyph and the word sit as text in the tier's `--*-text` colour (`✓︎ Online`, `▲︎ Slow`, `✕︎ Down`, `?︎ Not monitored`) with the response time.
- **Group headers (U-2).** The `✓ 6 up` badge sits in the heading row, beside the name, never inside the collapse button. The collapse control is the chevron + name button; the badge is outside it.
- **Health (U-7).** The status badge leads the card as a label, not inside a control. The triage chips are one pill each: a status glyph and words inside the chip, no dot-in-pill or badge-in-pill.
- **Segments and tabs (U-8, U-9).** The selected item's whole box is the `--primary` fill with `--primary-foreground` text (the DS AC-SG05 inner span is drawn edge to edge in the item, so there is one shape). The bold label reserves its width (AC-SG06's hidden bold copy).
- **Avatar ring and account button.** The account button is one round control; the avatar fills it. Hover, focus and the open state draw on the button (fill or an outline ring), never a second ring around the avatar inside it.
- **Favorites ★.** The star is the whole control; favouriting recolours it (fill and stroke) in place, with no size change.

**Audit list** (each round reports which it checked): filter chips (the Health triage chips and "Show only these"), tabs (Settings), segmented controls (theme, time, units, tile density, click action), tile status, the tile's status button and its history panel (18.16.0, #719), group "✓ 6 up" headers, the avatar ring, the account button, the Favorites ★.

## 4. Decisions inside this spec

### 4.1 Registry pin: `v2.1.0`

`components.json` pins `…/raw/tag/v2.1.0/public/r/{name}.json`. It is the newest tag, it carries the v2.0.1 ds-lock fixes, and the utility theme and the homepad accent are byte-identical to v2.0.0. Upgrading later is a tag bump plus `shadcn add --overwrite` (AC-G01).

### 4.2 Tailwind 4 with Preflight on, legacy CSS layered as it is today

homepad's legacy rules already live in `@layer components`. In Tailwind 4 that becomes a native cascade layer between `base` (Preflight, theme-base) and `utilities`, which is the same order Tailwind 3 emitted. So R1 keeps the block exactly where it is and replaces only lines 1–3:

```css
@import "tailwindcss";                       /* theme, Preflight (base) and utilities, each in its layer */
@import "./styles/homelab-base.css";         /* written by shadcn add @homelab/theme-base */
@import "./styles/hp-tokens.css";            /* homepad's token blocks, moved out of index.css in R1 */
/* :root / .dark blocks written by the CLI (theme-utility + accent-homepad) */
@layer components { /* the legacy block, unchanged */ }
```

Two consequences are accepted and checked by the R1 capture (§8):
- Tailwind 3 emitted the components block as plain CSS, so a legacy selector with higher specificity could beat a utility. In Tailwind 4 the utilities layer always wins. R1 lists any element whose rendering changes because of this.
- Tailwind 3 dropped component rules whose class never appeared in the source; Tailwind 4 keeps them. `tests/infra/retired-css.test.ts` already pins most dead rules gone; R11 removes the rest.

The DS spec's "Preflight off, legacy unlayered" recipe (§2.5.2) is for CSS-only apps that never had Preflight. homepad had it, so turning it off would be the change, not the safe default.

The Tailwind upgrade tool (`npx @tailwindcss/upgrade`) is used for the class renames in TSX only. It would turn every rule in `@layer components` into an `@utility`, which can't express descendant selectors, so the CSS entry is migrated by hand.

### 4.2.1 Browser baseline (from R1; decided)

Tailwind 4 needs **Safari 16.4+ (iOS/iPadOS 16.4+), Chrome/Edge 111+ and Firefox 128+**. Its output relies on native cascade layers (`@layer`), `@property` and `color-mix()`. Tailwind 3 compiled the first two away, and homepad didn't use the third.

On older browsers homepad 18.15.0 renders wrongly:
- Before iOS 15.4, every layered rule is ignored, so the page is unstyled.
- From iOS 15.4 to 16.3, opacity modifiers fall back to solid colours.

**Decided by Caleb, 2026-12-03:** homepad 18.15.0 supports iPadOS/Safari 16.4 and newer, Chrome/Edge 111 and newer, and Firefox 128 and newer. This is the design system's own baseline (Tailwind 4), and the release notes say so (§12).

A colour mix in a component goes in a stylesheet, not a Tailwind arbitrary value: `bg-[color-mix(…)]` compiles with a solid fallback where color-mix is missing. `tests/infra/tailwind4-output.test.ts` holds that line.

### 4.3 How CI reaches the registry without an internal host in the repo

pillo and fleet-feed set `DS_REGISTRY_ORIGIN` to the in-cluster Gitea address in their workflows. homepad's GitHub mirror is public, so homepad doesn't write a host at all: the workflow sets `DS_REGISTRY_ORIGIN: ${{ github.server_url }}`, which Gitea Actions fills with its own URL. The token is the Code org secret `DS_REGISTRY_TOKEN` (read-only on `Code/design-system`), as in pillo and fleet-feed. `tests/infra/no-internal-cluster-address.test.ts` stays green.

### 4.4 Fonts

`theme-utility` depends on `font-inter`, so R1 installs `@fontsource-variable/inter`. To keep R1 pixel-near-identical, R1 pins `--theme-font-sans` to homepad's current stack in `hp-tokens.css` (one declaration, marked for removal). R2 deletes that pin, so the app moves to Inter Variable (self-hosted, `font-src 'self'`) in the colour round. Mono stays the system mono, as utility defines it.

### 4.5 The accent picker and stored values (Caleb's decision 3)

- R2 deletes `AccentControl.tsx` and its tests, the Appearance swatch row, the eight `[data-theme]` blocks and their field rules, `initAccent()` in `main.tsx`, and the `data-theme` attribute on `<html>`.
- `homepad.accent` in `localStorage` is added to `removeLegacyKeys()` (the existing cleanup that runs at boot), so a stored value is deleted on the first load of 18.15.0. Until then it is simply never read. A device with a stored `purple` loads indigo; nothing throws if storage is blocked (the existing try/catch).
- No API change. The API never stored the accent. `avatarColor` (a person's colour, stored per account) is **not** the accent and stays (§5, avatar).
- `browserChrome.ts` keeps setting `<meta name="theme-color">`, now from `--background` (§4.6), not from the accent field.
- The release notes say it (§12).

### 4.6 Ground, glass and theme colour (Caleb's decisions 1 and 2)

- The page ground is `--background`: flat, utility's neutral gray in dark (`#111111`) and near-white in light (`#f9f9f9`). The `.app-surface` blobs, the grain and the `--bg-1/--bg-2` gradient go.
- Only the top bar is glass: `.glass` from theme-base (`--glass-bg`, `--glass-border`, `blur(--glass-blur) saturate(--glass-saturate)`).
- The widget slots (clock, weather, Health) and the group panels become solid `--card` surfaces with a `--border` rim and no blur. Menus and dialogs are `--popover`.
- `<meta name="theme-color">` and the web manifest's `theme_color` / `background_color` become utility's `--background` in sRGB, the AC-R7 per-app exception. A test reads the value from the pinned registry's tokens (`themes.json` is not shipped, so the test reads the CLI-written `:root` / `.dark` blocks in `index.css` and converts the OKLCH value).

### 4.7 One accent

Every chrome accent reads `--primary` / `--ring` / `--link` (indigo-9 / indigo-9 / indigo-11 light, indigo-11 dark). `--accent-ui`, `--accent-ui-ink` and `--accent-ui-hover` stay as aliases for one round (R2) so no rule breaks, and R11 removes them with their readers rewritten. The v15 decorative accent (`--accent-mid`, `--accent-3`, the wordmark gradient) maps to `--primary` (fills) and `--link` (text).

## 5. Components: what comes from the registry, what is local

Registry (`@homelab`, v2.1.0): `button`, `input`, `label`, `field`, `select`, `checkbox`, `switch`, `dialog`, `sheet`, `dropdown-menu`, `tabs`, `card`, `badge`, `tooltip`, `toast`, `table`, `skeleton`, `alert`, `empty`, `spinner`. Each is added with `npx shadcn@4 add @homelab/<item>` in the round that first uses it, and locked in `design-system.lock.json`.

Gaps. The registry tag has no §2.7 components yet, so homepad builds **small local components on v2 tokens**, shaped by the DS spec's ACs and the v2.1 mock, in `src/components/local/` (never in `src/components/ui/`, which ds-lock owns). Each one is replaced by the registry item when a tag ships it, and each PR that adds one says so and comments on the design-system issue.

| Local component | DS issue | Follows | Used by |
|---|---|---|---|
| `StatusMeter` (`summary`, `history`) | #16 | AC-SM01–SM07: worst-first parts ∝ count, 8px floor, dashed unknown, legend with symbol + word + count, `role="img"` with a required label; history = equal cells, newest right, `aria-describedby` from the tile link | Health card (R4), tile check strip (R5) |
| `Segment` (+ `menuitemradio` variant) | #20 | AC-SG01–SG09: Base UI `RadioGroup` + `Radio`, one Tab stop, arrows select, `aria-posinset`/`setsize`, `--primary` fill on `--muted`, 36px fine / 44px coarse; in a menu, `menuitemradio` items | Theme control in the account menu (R3), Units (R7), tile density (R7) |
| `RadioGroup` | #20 | AC-RG01–RG03 | Time format (R7), tile click action (R6) |
| `Avatar`, `IdentityDot` | #21 | AC-AV01–AV05, AV11: initials on the person's colour, no image (PocketID's picture is off by default, AV13), avatar inside a named ghost button | Account button (R3), kid board and Accounts (R8) |
| `Kbd` | #21 | AC-KB01–KB03: decorative, `aria-hidden` inside a control with `aria-keyshortcuts`, hidden on a coarse pointer | Search trigger (R3), ⌘K launcher (R10) |

**Identity colour.** The v2 identity palette (`--identity-1…8`) isn't generated by the registry yet (AC-AV06), and design-system #29 is still open (blue = `--info`). Until a tag ships it, a person's colour keeps homepad's stored `avatarColor` (the eight ids teal, blue, green, yellow, orange, red, pink, purple), drawn by the local `Avatar` from a fixed map of Radix step-9/11 values that the R3 test measures (initials ≥ 4.5, dot ≥ 3 on `--background`, `--card` and `--popover`, light and dark). Those values live in one local stylesheet with a comment pointing at #21 and #29, and are the only colour literals added in this work (allowlisted by name in the AC-R7 check, removed when the registry ships the palette).

## 6. Behaviour that must survive (it's a REPLACE)

Every item keeps its existing tests green. A test changes only when the UI changes by design, and every changed expectation is listed in that round's PR (§7).

| ID | What survives | Proven by |
|---|---|---|
| AC-B01 | **Drag and drop**: tile reorder within and across groups, group reorder, the keyboard drag (dnd-kit sensors), the drag placeholder (#403), arrange mode and its Done button (#149). | `src/grid/*.test.tsx`, `tests/browser-gate/app-grid-rearrange.spec.ts`, `keyboardDrag.ts` users, e2e |
| AC-B02 | **Keyboard**: ⌘K / Ctrl-K launcher, `/` search, Escape closes every overlay and returns focus, gear-menu arrow keys (#725), the Tab order of the top bar, focus kept on a tile after a refresh (`focusKeep.ts`). A closing menu returns focus only while no other popup is open (#898); an open backdrop is not a popup, so a menu inside a dialog gets focus back on Escape (#899, 18.18.3). | launcher, menu and focus tests (`menu-focus.test.ts`, `menu-focus.dialog.test.tsx`); the R3 keyboard walk (§8) |
| AC-B03 | **Favorites**: the ★ in arrange mode only (v29), the Favorites box, order kept per user. | `app-grid-fav-a11y`, favorites browser gates |
| AC-B04 | **Health triage**: chips name what's down or slow, a press scrolls to and rings the tile (`.is-located`), "Show only these" filters for the session (SPEC-health-triage). | `health-triage.spec.ts`, StatusBar tests |
| AC-B05 | **Remove app** (admins, confirm that names the app, rollback on failure) and the Library duplicate check (SPEC-remove-tile). | tile-remove tests |
| AC-B06 | **Kid accounts**: the kid board (no gear, no bell, no edit), kid polling, every kid-forbidden route never called (the 403 recorder in `kidMocks.ts`). | kid browser gates, `services.kid-poll.test.tsx` |
| AC-B07 | **Demo mode**: the demo login and its guards render and behave as today. | system-settings and demo tests |
| AC-B08 | **CSP**: no new inline `<style>` or `style="…"` in served HTML, no new inline script, `style-src 'self'` unchanged. Base UI or Tailwind code that would inject a `<style>` element is caught by `csp.spec.ts` and must be replaced, not allowed. | `tests/browser-gate/csp.spec.ts`, `frame-headers.test.ts` |
| AC-B09 | **First paint without layout shift** (#773, #842, #843): the widget slots hold their height before their lazy chunks paint; the grid skeleton is drawn at the real grid size; the clock slot is 88.5px tall at its breakpoint. A round that changes a slot's height updates the reserved height in the same commit. | `clock-slot-height-843.test.ts`, skeleton gates, the R4 CLS check (§8) |
| AC-B10 | **Contrast**: no text below 4.5:1 (3:1 large), no meaningful graphic below 3:1, in light and dark, at 390 / 768 / 1440. The existing contrast tests keep their floors; the token pairs come from the registry lint. | `accent-ui-contrast`, `library-chip-contrast`, `app-grid-uptime-contrast-351`, axe (§8) |
| AC-B11 | **Tile density** (Large / Compact / List), the uptime display preference, the per-tile click action (new tab, same tab, overlay) and the overlay sandbox opt-in. | density, uptime and iframe gates |
| AC-B12 | **Sign-in, join, reset password**, SSO, the OIDC test result page, the update banner, the changelog overlay, toasts that pause and close (#725), the alert history panel. | their existing tests |
| AC-B13 | **iOS**: zoom never disabled, form controls 16px (no focus zoom), safe-area insets, the PWA manifest. | viewport and manifest tests |

## 7. Tests: how they move

- A test whose subject is unchanged stays byte-identical.
- A source-contract test in `tests/infra/` that reads a rule a round moves or deletes is either (a) rewritten against the new source (a token in `hp-aliases.css`, a registry component's class, a local component) or (b) replaced by a rendered assertion in a browser gate. Deleting one without a replacement fails review (as DS spec AC-F12).
- A test whose expected value changes because the UI changes **by design** is updated, and the PR body lists it: file, test name, old expectation, new expectation, and the §3 row or decision that changed it.
- No `skip`, no `todo`, no weakened threshold, no widened tolerance without a measured reason in the PR.

## 8. Gates per round

| ID | Gate | Pass when |
|---|---|---|
| AC-G1 | Unit | `npx vitest run` green (coverage thresholds unchanged: 90/90/90/88), `npm run typecheck`, `npm run lint`, `npm run build`. |
| AC-G2 | Browser | The Playwright browser-gate specs and e2e specs that cover the views the round touched, plus `csp.spec.ts`, green locally and in CI. |
| AC-G3 | Capture | `tests/visual/capture.spec.ts` (added in R1) renders the round's screens from a fixed fixture (mocked API, frozen clock, fixed build id) at 390 / 768 / 1440 × light / dark, on the round's base and on its head. The PR lists the screens, and attaches the dashboard pair. R1 must be pixel-near-identical: every region that differs is listed with its cause. Later rounds are a design review against the mock. |
| AC-G4 | axe | `color-contrast` = 0 and no new serious/critical violation on the round's screens at 390 / 768 / 1440 × light / dark (in the capture run). |
| AC-G5 | Touch | Every tappable (DS `touch-targets.json` set) in the round's screens ≥ 44×44 at 390 and 768 with a touch pointer. |
| AC-G6 | Focus | A Tab walk over the round's screens finds a visible ring (outline ≥ 2px or a box-shadow ring) on every stop. |
| AC-G7 | ds-lock | `node scripts/ds-lock.mjs --check` green in the `Design system` workflow; `ejected` empty or each entry has a reason. |
| AC-G8 | Budgets | `bundle-budget.test.ts` green. A round that must raise a budget measures it and says why in the test and the PR. |
| AC-G9 | One shape per control | The round's controls meet §3.1 (AC-D01–D03); the PR lists the controls it checked and the same-size tests it added. |

iPad portrait (768) is a required review viewport in every round.

## 9. Rounds

Each round is one PR against `main`. Rounds run in order; two may overlap only when their files are disjoint (the plan says which). The CSS each round retires is deleted in that round, and the PR lists the deleted selectors and the line delta of `index.css`.

### R0: React 19 (alone)

| ID | Criterion |
|---|---|
| AC-R0-1 | `react`, `react-dom` → 19, `@types/react`, `@types/react-dom` → 19. `@vitejs/plugin-react`, `@testing-library/react` 16, dnd-kit and jest-axe stay on versions that support 19. |
| AC-R0-2 | No visual or behaviour change. Every test passes unchanged except where React 19 itself changes an API the test calls (`react-dom/test-utils` `act`, `ReactDOM.render`, the global `JSX` namespace, `useRef()` with no argument). Each such edit is listed. |
| AC-R0-3 | No React 19 warnings left in the test run that React 18 didn't print (`forwardRef`, `defaultProps`, string refs, `element.ref`). |

### R1: Foundation, pixel-near-identical

| ID | Criterion |
|---|---|
| AC-R1-1 | Tailwind 4 through `@tailwindcss/vite` in `vite.config.ts`. `tailwind.config.ts`, `postcss.config.cjs` and `autoprefixer` go. TSX class renames by `npx @tailwindcss/upgrade` (§4.2), CSS by hand. |
| AC-R1-2 | `components.json` (style `base-nova`, `tsx: true`, `rsc: false`, `tailwind.css: src/index.css`, aliases `@/components`, `@/components/ui`, `@/lib/utils`, `@/lib`, `@/hooks`), with `@homelab` at the v2.1.0 tag URL and `Authorization: Bearer ${DS_REGISTRY_TOKEN}`. `@` → `src` in `tsconfig.json` and `vite.config.ts`. |
| AC-R1-3 | `npx shadcn@4 add @homelab/theme-base @homelab/theme-utility @homelab/accent-homepad @homelab/utils @homelab/ds-lock`. `design-system.lock.json` committed with `"registry": "v2.1.0"`, `"theme": "utility"`, `"accent": "indigo"`. |
| AC-R1-4 | homepad's token blocks (index.css lines 12–209) move byte for byte into `src/styles/hp-tokens.css`. The one colliding name, `--accent`, is renamed `--hp-accent` everywhere it's read. After R1, every `:root` / `.dark` rule left in `index.css` is CLI-written and declares only v2 names; `hp-tokens.css` declares no v2 name (tests). |
| AC-R1-5 | A `Design system` workflow on every PR: ds-lock `--check` (a ui.shadcn.com outage retried once, then a warning, as fleet-feed's `ds-check.mjs`), and `shadcn add` of the locked items against Gitea reproduces the committed files with nothing changed and nothing new. `DS_REGISTRY_ORIGIN` = `${{ github.server_url }}` (§4.3). |
| AC-R1-6 | The built CSS contains theme-base's coarse-pointer floor and `:focus-visible` rule; computed `--primary` on `:root` = `oklch(0.544 0.191 267)` in light and dark, and `--link` = `oklch(0.509 0.172 267.2)` light / `oklch(0.776 0.114 273)` dark. |
| AC-R1-7 | **Pixel-near-identical**: the capture (AC-G3) on head vs base. Allowed differences, each listed: theme-base's `* { border-color }` where a border has no colour of its own, the coarse 44px floor, the focus ring, v2's radius/shadow ramps on the few Tailwind `rounded-*` / `shadow-*` utilities in TSX, and reduced motion: theme-base ends every animation and transition at 0.01ms under `prefers-reduced-motion: reduce` (`!important` in the base layer), so homepad's own reduced-motion opacity fades (the account menu, the avatar ring) become instant. That is the design system's motion rule, adopted as is; a browser test still checks homepad's own reduced-motion rules with that one rule taken out. And Tailwind 4's `hover:` applies only under `@media (hover: hover)`, so a tap on a touch screen no longer leaves a control in its hover colour (Tailwind 3 did); the registry components are built for this. Anything else is fixed before merge. |

### R2: Colour, ground and the accent (the alias round)

| ID | Criterion |
|---|---|
| AC-R2-1 | `src/styles/hp-aliases.css` replaces `hp-tokens.css`: each v15 token is a `var()` of a v2 token (table §10). No hex, `rgb()` or `oklch()` literal in it. |
| AC-R2-2 | Ground (§4.6): `.app-surface` paints `--background`; blobs, grain and the `--bg-*` gradient are deleted. `index.html`'s `<body>` uses `bg-background text-foreground`. |
| AC-R2-3 | Glass on the top bar only; the widget slots and group panels are solid `--card` with a `--border` rim and `--elevation-sm`; no `backdrop-filter` anywhere else (a test lists the selectors that may carry one). |
| AC-R2-4 | Accent picker removed (§4.5), `homepad.accent` in `removeLegacyKeys()`. |
| AC-R2-5 | Inter Variable (§4.4); `--mono` → `--font-mono`. |
| AC-R2-6 | `theme-color` and the manifest follow `--background` (§4.6), pinned by a test. |
| AC-R2-7 | axe `color-contrast` = 0 on the dashboard, settings and sign-in at all six widths × modes; the version footer (2.55:1 in the DS survey) passes. |

### R3: Top bar and account menu

`AppHeader`, `UserMenu`, the gear menu, the bell, the search trigger, `ThemeControl`. Registry: `button` (ghost / icon), `dropdown-menu`. Local: `Avatar`, `Kbd`, `Segment` (menu variant). U-6, U-8.
- The account button is a ghost icon button holding an `Avatar` (aria-hidden); its name is "Account: <name>".
- The theme control is a `menuitemradio` segment row (AC-SG09), System / Light / Dark, and keeps the server `themePref` with its rollback.
- Gear menu keeps its arrow keys (#725) and its items; menu items are 44px on touch.
- The kid's top bar keeps no gear and no bell.

### R4: Widget row

`WidgetArea`, the clock and weather widgets, `StatusBar` (Health), `GlanceStrip`, `AttentionFilterBar`. Registry: `card`, `badge`, `button`. Local: `StatusMeter summary`. U-7.
- Health leads with a status badge (`✓ Healthy` / `▲ Degraded` / `✕ Down`), the title, the service line and a large "N up"; the meter is the summary bar with a legend that has a symbol, word and count for all four states.
- Triage chips, locate and "Show only these" (AC-B04) are unchanged in behaviour.
- The slots keep their reserved heights (AC-B09).

### R5: Grid, groups and tiles

`AppGrid`, the group header, the tile, the favourites box, arrange mode, the skeleton grid. Registry: `card`, `badge`, `button`, `tooltip`. Local: `StatusMeter history`. U-1, U-2, U-3.
- A tile is a card: icon, name, the status glyph and word in the tier's text colour, and the response time; the tier is the tile's own rim and fill (§3.1, no badge inside the tile); the check strip is the history meter, wired to the tile link's `aria-describedby`.
- A group is a heading row (collapse chevron, name, count, group status badge) over a grid of tile cards; 2 tiles per row below 640px.
- Densities (Large / Compact / List) keep their meaning.
- AC-B01, AC-B03, AC-B05, AC-B11 are re-proven in the browser gates.
- If the round is too large to review, it splits into R5a (group header, badges, status) and R5b (tile card, densities, arrange mode).

### R6: Add app and tile edit

`TileEditModal`, `ServiceForm`, `LibraryBrowse` entry points. Registry: `dialog`, `sheet`, `field`, `input`, `select`, `button`, `spinner`. Local: `RadioGroup` (click action). U-4.
- Below 640px a bottom `sheet` with the fields in their own scroll area and a pinned footer (design-system #17's workaround, in app code); at 640px and up a centred `dialog`.
- All 7 fields (Name, Slug, URL, Category, Description, Icon URL, Gatus key), 16px inputs, inline errors through `field`.
- Remove app keeps its confirm and rollback (AC-B05).

### R7: Settings

`SettingsPanel` and its sections (My settings: appearance, density, widgets; Admin: system, sign-in, accounts entry, backup). Registry: `tabs`, `switch`, `select`, `field`, `input`, `button`, `card`, `alert`, `badge`. Local: `Segment`, `RadioGroup`. U-9.

### R8: Kid board and Accounts

The kid dashboard (big tiles, no edit controls, a badge only when an app isn't working, U-5), the kid editor and the Accounts section. Registry: `card`, `badge`, `button`, `dialog`, `table`. Local: `Avatar`, `IdentityDot`.

### R9: Sign-in, join and reset

`AuthForm`, `JoinScreen`, `ResetPasswordScreen`, `OidcTestResult`. Registry: `card`, `field`, `input`, `button`, `alert`, `spinner`.

### R10: Overlays, toasts and states

`Toasts`, `AlertHistoryPanel`, `UpdateBanner`, `ChangelogOverlay`, `CommandLauncher` (its status dot became words, "✕︎ Down · 6m", in 18.16.0, #721), `ChunkErrorBoundary`, the empty dashboard states and the remaining skeletons. Registry: `toast`, `sheet`, `dialog`, `alert`, `empty`, `skeleton`. Local: `Kbd`.

### R11: Clean-up

Dead legacy CSS removed (`index.css` holds only imports, the aliases still read, and layout rules no component owns), `--accent-ui*` and the other transitional aliases removed with their readers, the AC-R6 spacing lint and the AC-R7 colour check run in CI (advisory → blocking for the migrated views), and this spec's status updated.

## 10. The alias layer (R2)

Each v15 token → the v2 token it reads. The dark value is today's `.dark`, the light value is `:root`.

| v15 token | → v2 | Notes |
|---|---|---|
| `--v-txt` | `--foreground` | |
| `--v-muted`, `--v-muted-chip` | `--muted-foreground` | one muted text that passes on every surface |
| `--v-faint` | `--muted-foreground` | was 2.55:1 light (the version footer, DS survey §1.3) |
| `--v-up` / `--v-up-strong` | `--success` / `--success-text` | solid mark / words |
| `--v-down` / `--v-down-text` | `--danger` / `--danger-text` | |
| `--v-degraded` / `--v-degraded-text` | `--warning` / `--warning-text` | |
| `--v-unknown`, `--v-idle` | `--muted-foreground` | unknown is also dashed wherever it's a mark (AC-T03) |
| `--v-glass`, `--v-glass2`, `--v-tile`, `--v-chip`, `--v-field-fill` | `--card` | solid (decision 1) |
| `--v-field` | `--background` | an input sits on the card |
| `--v-brd`, `--v-tilebrd`, `--v-chipbrd`, `--v-rule`, `--v-kbdbrd`, `--v-tick-idle`, `--v-legend-idle` | `--border` | decorative only; a control's boundary uses `--input` |
| `--v-hover`, `--v-btnhover`, `--v-focus-fill` | `--accent` | v2's neutral hover fill |
| `--v-hi`, `--v-hi2`, `--v-tilehi`, `--v-ico-hi` | **drop** | glass highlights; their `inset` shadow layers are deleted with the glass |
| `--v-shadow`, `--v-shadow-tile` | **drop** | the shadows that read them become `var(--elevation-sm)` / `var(--elevation-md)` |
| `--v-sep` | `--background` | |
| `--hp-accent` (was `--accent`), `--accent-mid`, `--accent-3` | `--primary` (fills, rings), `--link` (text) | split by use, listed in the R2 PR |
| `--on-accent`, `--accent-ui-ink` | `--primary-foreground` | |
| `--accent-ui` | `--primary` | transitional, R11 removes |
| `--accent-ui-hover` | `color-mix(in oklch, var(--primary) 85%, var(--foreground))` (light), `… var(--background)` (dark) | transitional; R11 writes the two per-mode rules where it was read |
| `--accent-1`, `--accent-2`, `--amb`, `--bg-1`, `--bg-2` | **drop** | the blobs and the gradient go (decision 1, 2) |
| `--r-panel`, `--r-tile`, `--r-ico`, `--r-chip`, `--r-pill` | `--radius-2xl`, `--radius-xl`, `--radius-lg`, `--radius-lg`, `9999px` | 24 / 18 / 12 / 12; chip 14 → 12 |
| `--sans`, `--mono` | `--font-sans`, `--font-mono` | |

R11 rewrote every reader onto the v2 token in the right-hand column and deleted `src/styles/hp-aliases.css`; `color-scheme` moved to `src/styles/hp-compat.css`. The table stays as the record of the mapping.

## 11. Out of scope

- The Go API, migrations, and any endpoint. Nothing here needs one.
- New features and copy changes, other than the words the mock adds (status words, "N up").
- The getHomepad marketing site and its screenshots (a follow-up after release).
- Editing `Code/design-system`. Gaps are filed or commented there (§5).
- Releasing, version bumps, staging and production.

### 11.1 Not migrated in 18.15.0

These stay on homepad's own code, on v2 tokens where they paint, each for the reason given. The AC-R7 check (`tests/infra/colour-literals.test.ts`) lists the files that still carry literals, with a count that may only go down.

- **The Settings / Admin Panel shell** is still homepad's `Modal`, and has no tabs. The registry dialog's focus trap would block the nested dialogs it opens, which aren't Base UI. Tabs would change how Accounts opens, scrolled into view, and how each section's Escape works.
- **The Accounts dialogs** (kid editor, Add an adult, reset link, the confirms) use the same `Modal` shell, styled like the registry dialog. They move when the panel does.
- **The widget editor fields** (`WidgetSection`) are restyled on v2 tokens but are not registry components.
- **The chunk-error card** is hand-drawn. It lives in the entry chunk, and Base UI's dialog would add about 20 kB gzip there.
- **`IframeOverlay`** is unchanged.
- **Native `<select>`** stays: the registry `select` injects a `<style>`, which the CSP blocks (design-system #58).
- **Toasts** are homepad's own, restyled on v2 tokens. The registry `toast` has no "oldest N visible" queue (design-system #62).
- **The tile ★, pencil and grips** are local glyph buttons with 44px `::before` hit areas. Registry icon buttons would change their size and position.
- **The top bar's menus** use a local `HeaderMenuContent`, a verbatim copy of the registry popup classes with a fixed positioner, until the registry passes `positionMethod` through (design-system #65).
- **Smaller leftovers:**
  - `hp-legacy-floor.css` stays, for the legacy controls above.
  - The legacy rules in `index.css`, `backup-import.css` and `library-dup.css` remain.
  - A few `neutral-*` palette classes remain: the Library filter chips, the import plan toggle, the loading line and the version footer.
  - The monogram icon's SVG ink is a literal.

## 12. Release notes draft

Plain words, what users will notice in 18.15.0:

- **A new look.** homepad now uses the same design as the other household apps: cleaner cards, clearer type (Inter), and the same buttons, menus and dialogs everywhere.
- **Dark mode is gray now, not navy.** Light mode is a plain light gray.
- **Status says what it means.** Each app shows a symbol and a word: ✓ Online, ▲ Slow, ✕ Down, or ? Not monitored, and a slow, down or unmonitored app's card has its own edge. You no longer have to tell colours apart.
- **Controls stay still.** Picking an option recolours the whole button; nothing grows, shrinks or jumps when you tap it.
- **Groups are easier to scan.** Each group is a heading with its apps below as cards, and the heading shows how many are up ("✓ 6 up"). Phones show two apps per row.
- **Clock, weather and Health are solid cards.** Only the top bar is see-through.
- **Adding an app** opens a panel from the bottom on a phone and a centred window on an iPad or computer, with the Add button always in reach.
- **The accent colour picker is gone.** homepad's colour is indigo for everyone. If you had picked another colour, homepad ignores it; nothing else changes.
- **Kids' board**: still big tiles and nothing to edit; a badge appears only when an app isn't working.
- **Needs a recent browser.** homepad now needs Safari or iPadOS 16.4 or newer, Chrome or Edge 111 or newer, or Firefox 128 or newer. An older tablet will show the page without its styling.

## 13. Revision history

| Version | Date | Change |
|---|---|---|
| 0.1.0 | 2026-12-03 | First version: rounds R0–R11, the alias table, the local components for the v2.1 gaps, Caleb's three decisions written in. |
| 0.2.0 | 2026-12-03 | §3.1 Caleb's control rule (one shape per control, selected recolours the whole control, no movement), AC-G9, and how it changes the mock's tile status and group headers. |
| 0.2.1 | 2026-12-03 | AC-R1-7 lists the reduced-motion difference (theme-base's 0.01ms rule makes homepad's reduced-motion fades instant), found in #867 review. |
| 0.2.2 | 2026-12-03 | §4.2.1 browser baseline (Tailwind 4: Safari 16.4, Chrome 111, Firefox 128) and its release note, found in #867 review. |
| 0.2.3 | 2026-12-03 | AC-R1-7 lists Tailwind 4's hover-capable-only `hover:` (no sticky hover after a tap), found in #867 review. |
| 0.2.4 | 2026-12-03 | §4.2.1: Caleb decided the browser baseline (iPadOS/Safari 16.4+, Chrome/Edge 111+, Firefox 128+); the §12 release note stays. |
| 0.3.0 | 2026-12-03 | R11: status IMPLEMENTED (pending the 18.15.0 release). The alias layer is deleted (§10). The AC-R6 spacing lint runs in CI: blocking for the registry components, advisory for the rest of `src/`. The AC-R7 colour check is a ratchet test. §11.1 lists what was not migrated. |
