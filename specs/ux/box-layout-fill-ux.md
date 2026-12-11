# UX Design: Box layout fill

**Spec:** [`specs/SPEC-box-layout-fill.md`](../SPEC-box-layout-fill.md) 1.0.1
**Status:** APPROVED
**Approved:** 2026-12-08 (Caleb, Q1–Q6 = A, with Kare's amendments #921–#928). Kare co-signed 1.0.0 on 2026-12-09 (spec §14); narrow-header follow-up #935, fixed in #939.
**Iterations:** 1 (Kare's design check on #920, folded in)
**Renders:** Kare's, in [`docs/design/assets/box-layout-fill/`](../../docs/design/assets/box-layout-fill/). They were made from the 0.1.0 draft with an in-page prototype of the packer, so their heights are 8px less per box than 1.0.0 (the view-mode header is now 32px, D-15). Magenta marks are Kare's notes, not UI.
**Supersedes:** the "Width" group in [`edit-mode-controls-ux.md`](edit-mode-controls-ux.md) §2.
**Maturity:** GA, so this covers every screen, every state, the three widths, and accessibility notes.

## Screens

### 1. The packed board (1920, Large)

Render: `02-after-1920-large-light.png` (before: `01-before-1920-large-light.png`), dark `02-after-1920-large-dark.png`.

```
┌ Favorites 3 ───────────────┐ ┌ External 3 ────┐ ┌ Media 17 ──────┐
│ [Plex] [Grafana] [HA]       │ │ [Cl]  [Ta]     │ │ [Pl]  [Je]     │
└─────────────────────────────┘ │ [Pa]           │ │ [Em]  [So]     │
┌ Network 5 ─────────────────┐ └────────────────┘ │  …   9 rows    │
│ [Un] [Pi] [Ad]              │ ┌ Tools 8 ───────┐ │                │
│ [Ng] [Tr]                   │ │ [Gi]  [Gr]     │ │                │
└─────────────────────────────┘ │ …    4 rows    │ │                │
┌ Home 2 ──────┐                │                │ │                │
│ [Me] [Fr]    │                └────────────────┘ │                │
└──────────────┘                                   └────────────────┘
  columns 0–2                      3–4                5–6        (C = 7)
```

- Boxes go, in list order, to the highest place their width fits. Media (set to 2) is a tall box at the right; the others fill under Favorites and External.
- Tools is set to 4 but shows 2: at 2 across it sits higher (§3.3 of the spec).
- Tiles fill their box. No strip of empty card beside the last tile.
- Every box starts at the frame's left edge; there is no centring at ultrawide widths.

### 2. iPad portrait and landscape

Renders: drafted `05-after-ipad768-large-light.png` (the one-column hole of #921), proposed `05b-proposed-ipad768-allauto-large-{light,dark}.png`; landscape `05-after-ipad1024-large-{light,dark}.png`.

- **768 (C = 3):** every box is Auto. Each box takes the row its apps fill (Media 3 across, 6 rows; Home 2 across). No hole.
- **1024 (C = 4):** the settings apply. External narrows to one column beside Favorites.
- **Phone (≤ 640px):** unchanged. Boxes stack in list order, two tiles across.

### 3. The box header

One height in both modes (D-15): 32px on a fine pointer, 44px on a coarse one. Entering arrange mode adds the grip, the numeral and `⋯` into space that is already there.

```
View, ≥ 280px                               Arrange, ≥ 280px
┌──────────────────────────────────────┐    ┌──────────────────────────────────────┐
│ ˅ Media  17  ✕ 1 down                │    │ ⠿ 3 Media  17  ✕ 1 down           ⋯ │  32px (44 coarse)
│ [tile] [tile]                        │    │ [tile] [tile]                        │

View, < 280px                               Arrange, < 280px
┌─────────────────────────┐                 ┌─────────────────────────┐
│ ˅ Infrastructure & Mo…  │                 │ ⠿  Infrastructure &…  ⋯ │  row 1: 32px (44 coarse)
│   27  ✓ 27 up           │                 │  1 27  ✓ 27 up          │  row 2: 20px, 4px above
│ [tile]                  │                 │ [tile]                  │
```

Renders: `09-narrow-header-1440-arrange-drafted.png` (10px of title) and `09-narrow-header-1440-arrange-proposed.png` (109px); `09-narrow-header-ipad768-arrange-{drafted,proposed}-dark.png` (21px → 120px).

- Below 280px box width (a container query), the count and status chips go to a second line, starting at the title's x and running under `⋯` to the content edge, so no chip is cut off. Same in both modes.
- **Arranging, below 280px (#935):** the numeral goes to row 2, right-aligned under the grip, and takes no pointer, so the grip owns its whole 44px square and the title keeps at least 96px on a coarse pointer and 104px on a fine one at every box width (measured over a 660–2000px sweep; the 109px and 120px above were measured at 1440 and 768 only). Kare's comparison: `c-narrow-header-compare.png` on #935.
- The title keeps the ellipsis and its `title` attribute (full name on hover).
- **Favorites, arranging:** "Only you see this" sits in the header row, after the count, in place of the status chip (muted, 14px). It used to be a line of its own, which made the box 24px taller in arrange mode. The status chip comes back on Done.

### 4. Arranging and dragging a box

Renders: `07-arrange-drag-1920-{light,dark}.png`, `07-arrange-drag-ipad1024-light.png`.

```
┌ ⠿ 1 External 3 ───┐   ← 2px --ring outline, 2px outside: the drop target
│                    │
│  ┌─────────────────────────────┐
│  │ Move to position 1 of 5     │  ← caption, --popover surface
│  │ ⠿ 5 Home  2          ⋯      │  ← the dragged box, following the pointer
│  │ [Me] [Fr]                   │
│  └─────────────────────────────┘
└────────────────────┘
┌╌ ⠿ 5 Home 2 ╌╌╌╌╌╌┐   ← its own place: dashed outline, 40% opacity
╎ [Me] [Fr]          ╎
└╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘
```

- **Numerals:** each category box's list position, before the title: 13px, tabular figures, `--muted-foreground` (5.92:1 light, 8.48:1 dark on the card). Plain text, no pill. Favorites and Uncategorized have none, so the numbers match the announcements ("position 1 of 5" is the first category). Kare's render numbered Favorites 1; 1.0.0 counts categories only.
- **Frozen:** no other box moves while one is dragged.
- **Clipped at the viewport (#937):** the dragged box's picture keeps its width and is drawn in a fixed layer that clips at the screen's edge. Dragging a wide box to the right never widens the page, so no scrollbar appears mid-drag and an iPad page can't pan sideways under the finger.
- **Target outline:** 2px `--ring`, 2px offset, for mouse, touch and keyboard (5.21:1 light, 3.38:1 dark against the card; keep it 2px).
- **Caption:** "Move to position N of M", the same N and M the drop announces. Over its own place: "Position N of M".
- **Drop:** the box takes the target's list place, the board re-packs once, the box scrolls into view with the locate ring, and "Home moved to position 1 of 5." is announced.
- **Keyboard:** Space on the grip picks up. ← ↑ one place earlier, → ↓ one place later, whatever the screen positions. The outline and caption move to the box at that place, and the step is announced. Space drops; Escape cancels.

### 5. The `⋯` menu: Tiles across

Renders: `08-menu-tiles-across-1920-{light,dark}.png`, `08-menu-tiles-across-ipad768-light.png`.

```
                     [⋯]
          ┌───────────────────────────┐
          │ ✎ Rename…                 │
          │───────────────────────────│
          │ Tiles across              │ ← group label
          │ Showing 2 here to fit     │ ← muted; only when it shows fewer (#925) or more (#936)
          │ the space.                │
          │   Auto                    │ ← 36px items (44px coarse)
          │   1 tile                  │
          │   2 tiles                 │
          │   3 tiles                 │
          │ ✓ 4 tiles                 │ ← current one checked
          │   5 tiles                 │
          │   6 tiles                 │
          │───────────────────────────│
          │ 🗑 Delete box…             │
          └───────────────────────────┘
```

- A vertical list of seven radio items (#926): ↑ and ↓ reach all seven, as in any `role=menu`.
- The visible label is the accessible name: "Auto", "1 tile" … "6 tiles".
- No glyph beside the labels in 18.18.0.
- About 414px tall at fine, 470px at coarse; Base UI's collision flip keeps it on screen at iPad landscape.
- When the box shows more than its setting (only at 3 columns or fewer, where every box is Auto), the line reads "Showing N here. Tiles across applies on wider screens." (#936). Nothing had to fit, so "to fit the space" would give the wrong reason.
- In List density the muted line reads "List view shows one column." instead.

## State Matrix

| State | Behaviour | Notes |
|---|---|---|
| Loading | The skeleton packs from the cached shape (version 2), so the loaded grid paints in the same places. | AC-019, AC-055 |
| Empty box | Up to 2 columns, never narrowed; "No apps yet" and the button fit. | AC-012 |
| Empty dashboard | No boxes, no packing; the empty states as today. | |
| Error: a setting fails to save | The box goes back, re-packs, and "Couldn't save. Media is back to 2 tiles across." is announced. | AC-041 |
| Error: the order fails to save | The order goes back and the board re-packs. | §8 |
| Success: setting changed | One re-pack in one frame; the box's header keeps its place on screen. | AC-023 |
| Folded box | Its header row, at its open width; boxes below move up in its columns. | AC-013, AC-022 |
| Arranging | Numerals; no box moves or resizes on entering. | AC-031, AC-062, AC-063 |
| Dragging | Frozen; target outline; caption; dashed origin; the picture clips at the viewport, the page never widens. | AC-032, AC-064, AC-067 |
| Fewer shown than set | The menu's "Showing N here to fit the space." | AC-065 |
| More shown than set (C ≤ 3) | The menu's "Showing N here. Tiles across applies on wider screens." | AC-065, #936 |

## Flow

1. **View.** The packed board loads with no shift. Tab and screen readers follow list order.
2. **Arrange.** Gear → Arrange. The toolbar appears; the numerals appear; nothing else moves.
3. **Change a setting.** `⋯` → Tiles across → "3 tiles". The menu closes, focus returns to `⋯`, the board re-packs once, the box's header stays put, and the change is announced.
4. **Move a box.** Drag its grip (or Space, arrows, Space). The target outline and caption show where it goes; the drop re-packs once and rings the box.
5. **Done.** The numerals go; nothing moves.

## Key Decisions

| Decision | Rationale | Alternatives considered |
|---|---|---|
| Setting applies from C ≥ 4 (#921) | At C = 3 a setting of 2 left a 1,660px hole on the primary device. | Hole-aware placement (still 305k px² of holes); keeping the mapping at every width. |
| Header row at arrange height in both modes (#922) | A packed board turns any height change into uneven shifts. | Shifting the boxes on entering arrange mode (fails AC-031). |
| "Only you see this" in the Favorites header row | Keeps Favorites the same height in both modes. | Reserving the line in view mode too (an empty line on every view). |
| Chips to a second line below 280px (#923) | The title is the box's identity. | Hiding the count or status chip (loses information). |
| Numerals count categories only | They match the drag announcements and the order PUT. | Numbering Favorites 1 (Kare's render), which would disagree with "position 1 of 5". |
| Vertical menu with "N tiles" labels (#926) | ↑↓ reach every item; a bare digit doesn't explain itself when zoomed. | Auto above a row of 1–6 (breaks arrow keys, doesn't fit 12rem). |
| Accept the 202–229px tile spread (#928) | The alternatives break the box padding or the grouping. | 12px box padding; 48px tile gaps. |

## Accessibility notes

- DOM order is list order; focus follows it (WCAG 2.4.3, 1.3.2). Focus is never hidden under the top bar or toolbar (2.4.11).
- New colours are existing tokens: `--muted-foreground` numerals, `--ring` outline, `--popover` caption. All measured by Kare (see §4).
- Menu items are 44px under `pointer: coarse`; the grip and `⋯` keep their 44px hit areas.
- No new motion: boxes move to their new place at once.
