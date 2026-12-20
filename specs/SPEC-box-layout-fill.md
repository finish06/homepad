# Spec: Box layout that fills the gaps: packed boxes, narrower when it helps, tiles that fill their box

**Spec ID:** SPEC-box-layout-fill
**Version:** 1.0.2
**Created:** 2026-12-08
**Author:** Claude (spec agent for M15).
**Status:** SHIPPED 18.18.0 (PRs #930, #939). Approved by Caleb 2026-12-08 (Q1–Q6 as recommended, with Kare's amendments #921–#928). Kare's design co-sign: 1.0.0, on 2026-12-09. The 1.0.1 changes are the fixes she specified in that re-check; she has not re-checked 1.0.1 separately (§14). 1.0.2 (18.18.3) closes the build's review follow-ups (#944, §12.3); no designed behaviour changes.
**UX:** [`ux/box-layout-fill-ux.md`](ux/box-layout-fill-ux.md) (APPROVED). **Plan:** [`docs/plans/box-layout-fill-plan.md`](../docs/plans/box-layout-fill-plan.md).
**PRD reference:** `docs/prd.md`
**Issue:** none. Caleb's request, 2026-12-08 ("100%. This is important"). Design review: Kare on #920, issues #921–#928.
**Milestone:** M15, target 18.18.0
**Repo:** `Code/homepad`, web and API. **One migration (`0027`).**

---

## 1. Overview

The dashboard shows boxes (categories). Each box holds app tiles. Three things waste space today:

- **Rows are as tall as their tallest box.** Boxes sit in flex-wrap rows. A tall box leaves an empty area beside it, under every shorter box in its row.
- **A box's width is a share of a 12-column grid,** set in the box `⋯` menu as Quarter, Third, Half or Full. The share has nothing to do with how many tiles the box holds.
- **Tiles have a fixed width** (190px in Large, 236px in Compact). A box often has dead space to the right of its last tile column. A quarter box fits one tile column with nearly a second column's width left empty.

Caleb's real screen shows all three. Favorites (half, 3 apps), External (quarter, 3) and Media (quarter, 17). At 1920 wide in Large, Media is one tile across and 17 rows tall, about 2,430px. Under Favorites and External there is a void about 2,200px tall.

Caleb approved three changes, to be specced together as one spec:

1. **Fill the gaps.** Each box, in list order, goes to the highest place where its width fits. On a tie, the leftmost. Rows no longer force equal heights. The order in settings does not change; only the place on screen does, so a later box can sit higher than an earlier one. On a phone, boxes stack in list order as today.
2. **A box can get narrower when that puts it higher.** "A box can get narrow if screen space drives it to." The user's setting is the upper bound. It is never exceeded.
3. **Tiles stretch to fill their box.** Each box fits as many tile columns as it can at a minimum tile width. The tiles split the box's inner width evenly, so there is no dead space beside them.

Caleb also asked: "With it, the UI setting for 1/4, 1/3 etc. needs to be max tiles in row?" **Yes** (Q1 = A, §12). The `⋯` menu's Width group becomes **Tiles across: Auto, 1 tile … 6 tiles**, the most tiles a box shows in one row.

**This reverses part of an earlier decision.** `grid_width` was a tile count (1–6, then 1–8) until SPEC-app-grid §10.4 (Caleb, 2026-09-12, OQ-3) made it a 12-column span, so that a box's width "no longer depends on the tile size". Going back to tile counts undoes that. §3.13 says why the old objection mostly no longer applies, and what part of it remains. To avoid a third change of meaning for one column, the tile count goes in a **new column**, and `grid_width` stays as it is (§5).

### User stories

- As **Caleb on a 1920 monitor**, I want my 17-app Media box to stop being one tall column with empty space beside it.
- As **an admin**, I want to say "at most 3 tiles across" for a box, and have that mean the same thing on every screen.
- As **anyone**, I want tiles to fill their box, with no strip of empty card to the right.
- As **someone on a laptop**, I want the page to be shorter, so I scroll less to reach the boxes at the end.
- As **a keyboard or screen reader user**, I want the boxes in the order the admin set, whatever their place on screen.
- As **an admin arranging boxes**, I want the boxes to hold still while I drag one, so I can aim.

## 2. Checked against the code

Checked at `42148e6` (gitea/main, 18.17.0 plus docs) on 2026-12-08.

| Claim | What the code says |
|---|---|
| Page layout | `.app-grid` is `display: flex; flex-wrap: wrap; gap: 16px` (`src/index.css:1358`). Each box is `flex: var(--grow) 1 var(--floor); max-width: var(--cap)` (`:1391`). Rows are flex lines, so each is as tall as its tallest box. |
| Box width model | `categories.grid_width` holds a span: 3, 4, 6 or 12 (migration `0013`). `clampWidth` snaps anything else to the nearest span (`src/grid/appGridLayout.ts`). The floor is `(row + 16) × span / 12 − 16` in CSS (`boxFloorCss`, #773). |
| Growth on top of the floor | SPEC-pane-fill-reflow R3: a box grows by its app count (`--grow`) up to the width that shows all its apps in one row (`contentMaxPx`, 190-based). R4: a box alone in its row grows to 100%. Which boxes are alone comes from the spans (`spanRowCounts`, #854). At 1671px and up, a row whose boxes are all at their cap is centred (SPEC-ultrawide-fluid-frame R6). |
| Tile tracks | Large `repeat(auto-fill, 190px)`, Compact `repeat(auto-fill, 236px)`, List one `minmax(0, 1fr)` column per box (`src/index.css:1797`, `:2325`). Tiles never stretch (pane-fill R2). |
| Tile heights | Fixed per density. Measured in the built app: Large 124px, Compact 68px, List 44px. A box is 68px of chrome (16 padding, 24 header, 12 gap, 16 padding) plus its tile rows. Large adds a reserved line on widget tiles, and the uptime line and strip when "Show uptime display" is on. |
| Phone | Below 641px boxes stack full width (`flex: 1 1 100%`) and tiles are two across (`src/index.css:2830`). |
| The setting | The `⋯` menu (`src/grid/BoxMenu.tsx`, a lazy chunk) has a Width radio group: Quarter, Third, Half, Full, test ids `width-btn-{3,4,6,12}`. `changeWidth` saves through `PATCH /api/categories/{id}` with `{gridWidth}`, optimistic with rollback, and announces "Media is now half width." |
| API | `handleUpdateCategory` (`api/internal/api/categories.go`) accepts `name` and `gridWidth`; `validGridSpan` allows 3, 4, 6, 12. The decoder does not reject unknown fields. `CreateCategory` inserts without a width, so new boxes get the column default, 6. |
| Migrations | Each `*.up.sql` runs once and is recorded in `schema_migrations`. A 17.x database runs every file once, so files stay re-runnable. Down files are run by hand. |
| Backup | Each section in a backup is `{name, gridWidth}`, `schemaVersion` 2 (`api/internal/transfer/backup.go`). Import skips a section whose `gridWidth` isn't 3, 4, 6 or 12 (`validWidths`, `plan.go:290`). Homepage import creates sections at 6. Unknown keys are counted and reported, not refused. |
| Synthetic boxes | Favorites is first, not draggable, half (`DEFAULT_WIDTH`). Uncategorized is last, half. Neither has a `⋯`. |
| Skeleton | `src/grid/gridShapeCache.ts` stores `{span, count, collapsed, favorites?}` per box, version 1. The skeleton uses the real box classes, so it sizes like the loaded grid (SPEC-dashboard-empty-loading AC-002, AC-003). |
| Drag | Boxes: one `DndContext` with `rectSortingStrategy` and `sortableKeyboardCoordinates` (`AppGrid.tsx:1130`, `:283`). Tiles: one `DndContext` per box. |
| Widgets | The clock, weather and health widgets are `WidgetArea`, above the grid. They are not boxes. A tile can carry one widget line (SPEC-status-widgets). |
| Status panel | It portals itself (`StatusPanel`), so opening it never changes a box's height. |
| Bundle | Entry JS is 150,893 B gzip against a 152,000 B budget: 1,107 B of headroom (`tests/infra/bundle-budget.test.ts`, re-measured for 18.17.0). `AppGrid` is in the entry. |

### 2.1 Measuring the minimum tile width

Caleb's mockup used about 176px. The spec has to pick one per density, by measurement.

**Method.** The built app (`vite build` at `42148e6`), headless Chromium, mocked API. One box holds all 52 app names from the two seed files (`api/internal/storage/seed/`), from "Emby" to "Nginx Proxy Manager". Each app gets the widest status of its kind: "Online · 999 ms", "Slow · 1.9 s", "Offline · 1h", "Not monitored". The tile track is forced to a width W, from 120 to 400px. For each W the script counts:

- **cut names:** a Compact or List name wider than its box (it shows an ellipsis); a Large name over two lines, or with a word broken across lines;
- **cut status lines:** a Compact status line wider than its box.

| Density | Narrowest W with no cut status line | Cut names at that W | Notes |
|---|---|---|---|
| Large | (no status line) | 0 from 152px; 1 at 144 ("Audiobookshelf" breaks) | 2-line names, centred |
| Compact | 200px (13 of 52 cut at 196) | 1 ("Nginx Proxy Manager"; none from 236) | The status line is the point of Compact |
| List | (never cut; it doesn't shrink) | 1 from 320px ("Nginx Proxy Manager"); 3 at 304 | Measured without the uptime strip |

**Picked minimums:**

| Density | Minimum tile | Why |
|---|---|---|
| Large | **176px** | 24px over the measured 152, for the widget line (its first field never shrinks) and the corner controls in arrange mode. It is the mockup's number. |
| Compact | **208px** | 8px over the measured 200. The status line's numbers use the system monospace font (`ui-monospace, "SF Mono", Menlo, monospace`), which differs by platform; the measurement used one. |
| List | **320px** | One name cut, the same as Compact at its minimum. |

These are constants in one place (`MIN_TILE` in `src/grid/appGridLayout.ts`). Changing one later changes the column count and nothing in the data.

### 2.2 Modelling the packer

A model of the packer in §3.3 ran on 300 random boards (4 to 12 boxes, 1 to 25 apps, mixed settings), at 1440, 1920 and 2560, in Compact and Large. Against the same boxes laid out in equal-height rows:

- the page is 17–26% shorter;
- the empty area inside the layout (not counting the ragged bottom edge) falls by 68–86%.

Narrowing (change 2) does most of that. With no narrowing the page is about 15% taller than with it. Letting a box narrow all the way to one column is worse than not narrowing: it makes very tall boxes. The rule in §3.2 (narrow only while the box stays within 4 rows) came out best of the five rules tried.

## 3. Decisions made in this spec

| ID | Decision | Why |
|---|---|---|
| D-1 | **The page is a grid of tile-wide columns.** The column count C comes from the width and the density's minimum tile (§3.1). A box spans whole columns. | One column holds one tile, so "3 tiles across" is exactly 3 columns on every screen. Rows of boxes fill the frame exactly. |
| D-2 | **The 12-column grid goes.** Spans stay in the database only for rollback (§5). | A 12-column span rarely matches a tile count, which leaves dead space or very wide tiles (§3.1). |
| D-3 | **The setting is "Tiles across": Auto or 1–6, a maximum** (Q1). A box never shows more tiles across than its setting, its app count, or C. **The setting applies only when C ≥ 4.** At C ≤ 3 every box is Auto (#921). | Caleb's own reading of the setting. At C = 3 (iPad portrait), a setting of 2 leaves a one-column strip that the 4-row rule won't let later boxes fill: a 1,660px hole on Caleb's board (#921). The phone already ignores the setting (D-12). |
| D-4 | **Auto means as many across as the screen fits, up to the app count, balanced so the last row isn't short** (Q2 + #927). New boxes are Auto. | A 3-app box wants 3 across. A big box fills the row, as a lone box does today (pane-fill R4). Balanced: 17 apps at C = 7 is 6/6/5, not 7/7/3. |
| D-5 | **A box narrows only to sit strictly higher, and only while its row count stays within `max(4, rows at its wanted width)`** (Q4). An empty box never narrows. | The 4-row rule stops narrowing from making tall single columns, which is the problem Caleb started from. A box already taller than 4 rows may narrow only if that adds no row. |
| D-6 | **Skyline packing in JavaScript, sizes in CSS** (§3.5). JS picks each box's column, width in columns and top. CSS turns columns into pixels. | Pure CSS can't narrow a box or follow this rule (§3.5). Keeping pixel widths in CSS means no width is read at mount except the column count. |
| D-7 | **The layout is settled before the first paint.** One more pass fixes any height the model got wrong, before the browser paints. | No layout shift after first paint (#773). |
| D-8 | **Height changes only move boxes up or down.** Columns are chosen again only on a structural change (§3.6). | Calm. Folding a box never sends others sideways. |
| D-9 | **While dragging a box, nothing else moves.** The drop sets the list order; one re-pack follows (Q6). | Drop targets that jump can't be aimed at. |
| D-10 | **DOM order is list order.** Tab and screen readers follow it. | WCAG 1.3.2 and 2.4.3; §3.10. |
| D-11 | **A new column, `tiles_across`.** `grid_width` stays, kept in step by the API. | A rollback to 18.17.0 then needs no down migration (§5.6). |
| D-12 | **The phone layout doesn't change.** Below 641px, boxes stack in list order, two tiles across. | Caleb's rule. One column has nothing to pack. |
| D-13 | **List view keeps one column of rows per box** (Q5). The setting doesn't apply in List. | AC-DEN-007 stays true. |
| D-14 | **No animation.** Boxes move to their new place at once. | Matches the house rule (no new motion). |
| D-15 | **The box header row is 32px tall on a fine pointer and 44px on a coarse one, in view and arrange mode alike** (#922). Favorites' "Only you see this" moves into its header row (§3.14). | Arrange mode adds the grip and `⋯`, which made the header 24 → 32px. In a packed board that moved boxes by 0, 8, 24 or 32px, column by column. Reserving the height means entering arrange mode moves nothing. |
| D-16 | **Below a box width of 280px, the header's count and status chips go to a second line** (#923), and in arrange mode the numeral goes there too, under the grip (#935). Same header in both modes. | A one-column box is 208–279px wide. On one line, grip + title + chips + `⋯` left 10px for the title. On two lines, with the numeral on row 1, the title fell to 80px coarse at some widths (#935); with the numeral on row 2 it gets at least 96px coarse and 104px fine at every width. |
| D-17 | **Arrange mode shows each box's list position, and a box drag shows its target** (#924): a muted numeral before each title, a 2px `--ring` outline on the drop target (mouse, touch and keyboard), and a "Move to position N of M" caption. | In a packed board a later box can sit higher, so list order isn't visible, and a keyboard drag moved nothing on screen. |
| D-18 | **Tile widths differ a little between boxes of different widths** (#928, accepted). At 1920 Large they run 202–229px, so tiles in stacked boxes miss lining up by 4–10px. | Fixing it would break the box padding or need 48px tile gaps. Kare records it in the design-system doc as a deliberate change from A1's "same tile width everywhere". |

### 3.1 The layout grid: one column per tile

The grid divides the frame into C equal columns with 16px gaps. A box that spans w columns holds w tiles across.

- **Column count:** `C = max(1, floor((W + 16) / (m + 48)))`, where W is the grid's inner width and m is the density's minimum tile. The 48 is the box's own padding (16 + 16) plus the gap between boxes (16).
- **Column width:** `cw = (W + 16) / C − 16`.
- **A box of w columns** is `w × cw + (w − 1) × 16` wide. Its tiles are `cw − 32 / w` wide. A one-column box has the narrowest tiles, `cw − 32`, which is never below m.

| Viewport | Large (176) columns, tile range | Compact (208) columns, tile range | List (320) columns |
|---|---|---|---|
| 768 | 3, 203–224px | 2, 328–344px | 2 |
| 1024 | 4, 204–228px | 3, 288–309px | 2 |
| 1280 | 5, 205–230px | 4, 268–292px | 3 |
| 1440 | 6, 189–216px | 5, 237–262px | 3 |
| 1920 | 7, 202–229px | 6, 244–270px | 4 |
| 2560 | 10, 186–215px | 9, 212–240px | 6 |
| 3840 | 15, 186–216px | 13, 223–252px | 9 |

(Viewport widths with no classic scrollbar; the frame is `min(vw, max(1536, 92vw)) − 32`.)

A full-width box shows C tiles across. Compared with today's full-width box: Compact is the same at every width above. Large shows one tile fewer at 1920 (7, was 8), 2560 (10, was 11) and 3840 (15, was 16), with wider tiles instead. That is the cost of one column per tile: each column carries a box's padding.

**Column thresholds** (Large, no classic scrollbar; add the scrollbar's width, usually 15px, when there is one): 5 → 6 columns at a 1,360px viewport, 6 → 7 at about 1,722px. Below 1,536px the frame is the viewport, so W = vw − 32; above, W = 0.92 × vw − 32.

**Tile widths differ by box width** (D-18, #928): a tile is `cw − 32 / w`, so 202px in a one-column box and 229px in a seven-column box at 1920 Large. Accepted.

**Why not keep the 12-column grid.** A span is a share of the row, and a tile is a fixed minimum. They don't line up. At 1920 in Large, three tiles need 592px; a third (4 of 12) is 567px, too narrow, and a half is 859px, so three tiles would stretch to 266px each, or a fourth tile would fit and break "at most 3". Spans of any count 1–12 help a little, but a leftover column is still too narrow for any box, and the tiles still stretch by up to a column's width.

**Why not free pixel widths.** A box exactly as wide as N tiles leaves a ragged right edge on every row, and the skyline would work over fractional pixels, which is harder to keep the same from one load to the next.

### 3.2 How wide a box wants to be, and how narrow it may go

**Wanted tiles across** (W):

First, the **effective setting** s: the box's setting when C ≥ 4; **Auto when C ≤ 3** (#921). (On the phone the setting isn't used at all, D-12.)

| Box | W |
|---|---|
| Large or Compact, with n apps, s = 1–6 | `min(s, n, C)` |
| Large or Compact, with n apps, s = Auto | `ceil(n / ceil(n / min(n, C)))`: the fewest columns that give the same row count as `min(n, C)` (#927). 17 apps at C = 7 → 6 (6/6/5). 3 apps → 3. 8 apps at C = 6 → 4 (4/4). |
| Empty (no apps) | `min(s or 2, 2, C)`, so "No apps yet" and its button fit |
| List density | 1 (Q5) |

**Narrowest allowed** (F): the smallest w from 1 to W with `ceil(n / w) ≤ max(4, ceil(n / W))`. So a box that fits in 4 rows or fewer can narrow while it stays within 4. A box that already needs more than 4 rows at W can narrow only if its row count doesn't grow (25 apps at 6 across is 5 rows; at 5 across it is still 5 rows). **An empty box has F = W**: it never narrows, so its line and button always fit (AC-012). In List, F = W = 1.

Examples: 3 apps, Auto (W 3): may narrow to 1. 8 apps, setting 4 (W 4, 2 rows): may narrow to 2. 17 apps, setting 2 (W 2, 9 rows): never narrows. 17 apps, Auto at 6 columns (W 6, 3 rows): may narrow to 5 (4 rows).

A collapsed box has the same W and F as it would open: both come from its app count, never from its height. Its height is its header row (SPEC-group-header-collapse), so later boxes can sit under it.

### 3.3 The packing rule

```
C = column count for this width and density
column bottoms: all 0
for each box, in list order:
    W = wanted width (§3.2); F = narrowest allowed (§3.2)
    best = none
    for w from W down to F:
        for x from 0 to C − w:
            top = the highest column bottom among columns x … x+w−1
            if best is none, or top < best's top:      # a smaller y: higher on screen
                best = (x, w, top)
    place the box at best, with height = its height at width w (§3.5)
    set the bottoms of columns x … x+w−1 to top + height + 16
```

- **Highest first.** A smaller top (y, measured down from the grid's top edge) always wins. "Higher" in this spec always means a smaller y.
- **On a tie, wider first, then leftmost.** Trying widths from W down and x from left to right, and replacing only on a strictly lower top, gives this order. So a box narrows only when that puts it strictly higher (Caleb's "if screen space drives it to").
- **A box rests on the tallest box below it.** It can't slip into a hole under another box. A hole stays where no later box fits it.
- **Pure.** The same boxes, settings, app counts, heights and C give the same layout, every time.

**Worked example.** Caleb's board after the migration (§5.2), plus three later boxes, at 1920 in Large (C = 7). Favorites 3 apps, Auto. External 3 apps, setting 2 (was quarter). Media 17 apps, setting 2 (was quarter). Network 5 apps, setting 3 (was third). Tools 8 apps, setting 4 (was half). Home 2 apps, Auto. Heights from the height model with no uptime lines: a box is 76px of chrome (16 padding, the 32px header row of D-15, 12 gap, 16 padding) plus its tile rows (124px each, 16px apart).

| Box | Columns | Width in tiles | Top | Height | Note |
|---|---|---|---|---|---|
| Favorites | 0–2 | 3 | 0 | 200 | |
| External | 3–4 | 2 | 0 | 340 | |
| Media | 5–6 | 2 | 0 | 1,320 | 9 rows, was 17 rows and about 2,430px |
| Network | 0–2 | 3 | 216 | 340 | under Favorites |
| Tools | 3–4 | 2 | 356 | 620 | narrowed from 4: at 4 it would start at 572 |
| Home | 0–1 | 2 | 572 | 200 | |

The page is 1,320px tall, set by Media. (Draft 0.1.0 had a 24px view-mode header, so every height was 8px less; Kare's renders use those numbers.) With Media set to Auto instead, Media is 6 across (balanced, #927) under Favorites and External, 3 rows, and the page is 1,408px tall; Tools then bridges column 6, which stays empty beside Media.

**At iPad portrait** (768, C = 3) every box is Auto (#921): Favorites, External, Media (3 across, 6 rows), Network and Tools each take the row; Home is 2 across. No hole; the grid is 2,400px tall (2,912px with the draft's mapping, Kare's measurement on #921).

**At iPad landscape** (1024, C = 4) the settings apply: Favorites 0–2; External narrows to column 3; Media 0–1 under Favorites; Network and Tools 2–3 under External; Home 0–1 under Media.

### 3.4 Tiles fill their box

- Large and Compact: a box of w columns lays its tiles out as `repeat(w, minmax(0, 1fr))`. Every tile in the box is the same width, and the row reaches the box's inner edges.
- List: one row per line, as wide as the box (as today).
- Tile heights don't change. Wider tiles get more room for the name and the status line, nothing else.
- The phone keeps its rules (two tracks, Large tiles capped at 190px). D-12.

### 3.5 JavaScript or CSS, and the first paint

**Why JavaScript.** CSS grid with `grid-auto-flow: dense` can place boxes highest-then-leftmost, but only with row spans computed from measured heights, which needs JavaScript anyway. CSS can't try narrower widths (change 2), and can't cap a span at the column count. CSS masonry (`grid-lanes`) is not in every browser homepad supports. So JavaScript picks the place; CSS draws it.

**What each side does.**

- JS: reads the grid's inner width once and works out C. Picks (x, w, top) for each box. Sets the grid's height.
- CSS: each box gets `--x`, `--w`, `--top`, and the grid `--cols` and `--grid-h`. From 641px up, CSS places the box: `position: absolute; left: calc((100% + 16px) × x / cols); width: calc((100% + 16px) × w / cols − 16px); top: top px`. The pixel widths come from CSS at the real width, so a JS width read can only be wrong about C.
- At 640px and below, CSS ignores those variables. Boxes stack in normal flow, in list order (D-12). The breakpoint is CSS's, so a phone never paints the desktop layout first.
- Before the first pack, or if packing throws, boxes are in normal flow in list order (a plain stack). The page is never blank.

**Heights.** The packer needs a box's height at each width it may take. Height at w = the box's chrome (header, padding, gaps, any rename row or delete confirm) + the height of each tile row at width w + the 16px gaps between rows. A tile row is as tall as its tallest tile. A tile's own height doesn't depend on its width (fixed per density, plus a widget line or the uptime line and strip), so the model reads each tile's natural height once and computes the rows for any w exactly. Chrome is read from the rendered box.

**Before the first paint, in the same task React commits the grid** (a layout effect):

1. Read the width. Work out C. Pack with the height model. Apply.
2. Read the real heights. If any differs from the model, **pack again in full** with the measured heights (the model takes the measured tile and chrome heights). Before the first paint nothing has been seen, so a box may change columns here; the result is what §3.3 gives for the real heights, so the placement oracle (AC-003) holds.
3. Read the width again. With a classic scrollbar, the page may have started or stopped scrolling. If C changed, pack again. If C flips between two values (the scrollbar comes and goes), use the smaller. At most three passes in all.

After the first paint, a height-only change re-places tops only (D-8, §3.6).

The browser paints after that, so the first frame is the final one. `scrollbar-gutter: stable` was considered and not taken: it would change every page with a classic scrollbar, not just the grid.

**The skeleton** (SPEC-dashboard-empty-loading) packs the same way from the cached shape (§5.7). Its ghost tiles are the real tile's size, so a warm cache loads with no shift.

### 3.6 When the layout changes, and keeping it calm

| Change | What happens |
|---|---|
| **Height only:** fold or unfold a box, open its rename row or delete confirm, a font finishes loading, an empty box's line wraps | **Tops only.** Every box keeps its columns and width. In list order, each box drops to rest on the boxes below it. Entering or leaving arrange mode changes no height at all (D-15), so it is not even this. |
| **Structural:** a setting changes, an app is added, removed or moved, a box is added, deleted or reordered, the density changes, "Show only these" turns on or off, the width crosses a column-count threshold | **Full pack** (§3.3), in one frame. |
| **A status poll** | Nothing. Tile heights don't depend on status. |
| **Width changes inside one column count** | Nothing to pack. CSS scales the widths. If a height changes as a result, tops only. |

**Anchoring.** When the user acts on a box (fold, unfold, a new setting), that box's header keeps its place on screen. If the change moves it, the page scrolls by the same amount. Other boxes move around it.

The layout after a session of folds can differ from a fresh load of the same board, because a fresh load picks columns again. A fresh load is always the same for the same inputs.

### 3.7 Densities

| Density | Minimum tile | Tiles across | Setting applies |
|---|---|---|---|
| Large | 176px | w (box columns) | Yes |
| Compact | 208px | w | Yes |
| List | 320px (row) | 1 per box | No (Q5) |

Each density has its own column count, so switching density is a structural change. The setting is the household's (admin-set), and density is each person's. One setting serves every density: "at most 3 tiles across" means 3 Large tiles or 3 Compact tiles.

### 3.8 Special boxes

| Box | Behaviour |
|---|---|
| Favorites | First in list order, so it packs first, top left. Auto. No menu, not draggable (SPEC-favorites-recents). |
| Uncategorized | Last. Auto. No menu. |
| Empty box | §3.2: up to 2 columns. |
| Collapsed box | §3.2: open width, header height. |
| Kid board | The same packing. No menu, no folding (as today). |
| "Show only these" | Packs only the filtered boxes (structural). Leaving the filter packs the full board. |
| Widgets | Not boxes. The widget area sits above the grid, unchanged. A tile's widget line is part of its height. |
| Status panel | Portalled; never changes a box's height. |

### 3.9 Arrange mode and dragging

Q6 = A: packed and frozen, with the cues Kare asked for (#924).

- **Entering or leaving arrange mode moves no box, and changes no box's size.** The header row is already arrange height (D-15), and Favorites' "Only you see this" sits in its header row (§3.14). The toolbar pushes the whole grid down once, as today (SPEC-edit-mode-controls AC-024); positions relative to the grid don't change.
- **List positions.** In arrange mode, each category box's header shows its list position as a plain muted numeral before the title: "1", "2" … (13px, tabular figures, `--muted-foreground`; no pill). The count is the categories' order, the same numbers the announcements use (Favorites and Uncategorized can't move and have none). It is `aria-hidden`; screen readers get positions from the drag announcements. It sits in the header row, so it changes no height. Below 280px box width it sits on row 2, under the grip, and takes no pointer (§3.14, #935).
- **While a box is dragged, every other box stays where it is.** The box strategy shifts nothing; the drop targets are the boxes' frozen places. The dragged box follows the pointer as an overlay; its own place keeps a dashed outline at 40% opacity. The overlay is drawn in a fixed layer the size of the viewport that clips what runs past its edge, so dragging a wide box toward an edge never widens or lengthens the page: no scrollbar appears mid-drag, and a touch drag can't pan the page sideways (#937, AC-067).
- **The drop target** (the box the dragged one would take the place of) gets a 2px `--ring` outline, 2px outside its edge, for a mouse, touch **and keyboard** drag. Contrast measured by Kare: 5.21:1 light, 3.38:1 dark against the card. It stays 2px.
- **A caption** on the dragged box, on a `--popover` surface: "Move to position {n} of {total}", the same n and total the drop will announce. Over its own place, or over nothing, it says "Position {n} of {total}" (no move).
- **Dropping on a box takes that box's place in the list.** Then one full pack. The moved box may land somewhere other than where it was dropped, because its new list place decides where it goes. Afterwards it is scrolled into view, keeps focus on its grip (keyboard), gets the 2-second locate ring (SPEC-health-triage §4.3), and the grid says "Media moved to position 3 of 7." Positions count categories only, as today (`AppGrid.tsx`, `onDragEnd`).
- **Keyboard drag moves by list position,** not by screen direction: ← and ↑ one place earlier, → and ↓ one place later. Each step moves the outline and the caption to the box at that place and announces "Move to position {n} of {total}." Escape cancels with no change. (Screen direction would jump around the list in a packed layout.)
- Tile drag inside a box is unchanged (v28).
- **The picture follows the pointer through any scroll.** dnd-kit's delta counts the scroll of the page and of every scrolling box around the grid; the fixed picture takes off how far the page and those boxes have scrolled since the start, from their scroll offsets (#944: only the window's scroll was taken off).
- **A cancel changes nothing.** The board unfreezes with a normal check (heights included, since the observer's entries were set aside during the drag), not a forced full pack, so a cancelled drag packs nothing and a remembered scrollbar flip (AC-020) still holds. A drop changes the order, so it is a full pack (#944).
- **The locate ring restarts** when a box (or a tile) is ringed again within its 2 s. The box ring and the tile ring go through one helper: a tile's is one at a time, each moved box keeps its own 2 s, and every timer is cleared when the grid unmounts (#944).

### 3.10 Reading and focus order

- The DOM order of boxes is list order: Favorites, the categories in their order, Uncategorized. CSS positions them; it never reorders them. No `order`, no `aria-flowto`.
- Tab and screen readers follow list order. In a packed layout, Tab can go from a box at the top right to one lower left, then up again.
- **WCAG 2.4.3 (Focus Order).** The rule is that focus order keeps meaning and operation. The admin's list order is the meaningful order, and it is the order in settings, Ctrl-K's groups and the API. A focus order that followed screen position would change every time the width crossed a threshold. So focus follows list order. 1.3.2 (Meaningful Sequence) is met for the same reason.
- To keep it usable, focus is always visible (2.4.7) and never hidden under the top bar or toolbar (2.4.11): each focused item scrolls into view below them, using the existing `scroll-padding-top`.
- In arrange mode the list-position numerals (§3.9) show sighted keyboard users why Tab jumps.
- Boxes stay `<section>` elements labelled by their `<h2>` title. Nothing announces a box's screen position.

### 3.11 Resize and breakpoints

- **641px and up:** packed. C follows the table in §3.1.
- **640px and below:** the phone stack (D-12).
- On resize, C is worked out from a ResizeObserver on the grid. Inside one column count, nothing re-packs. Crossing a threshold is one full pack, in the frame the observer runs.
- The grid's height (`--grid-h`) is its bottom padding over a content box 0px tall, and the observer watches content boxes. So the height the observer's own callback writes never resizes the grid it observes, and a box's height change (a rename row, a late font) raises no "ResizeObserver loop" error (#944). One case remains: if that new height makes a classic scrollbar come or go, the grid's width changes at a shallower depth than the box that started the callback, so the browser delivers it a frame late and logs the notice. The callback reads the width again after it writes, and packs for the new column count in the same frame, so nothing is drawn wrong. A commit with the same boxes, settings and elements reads no layout at all (unless a box asked to keep its place): the observer reports width and height changes itself.
- If the box elements ever don't match the list (they come from the same commit, so this is a bug), the grid falls back to the plain stack in list order rather than leave old places on screen (#944).
- **While a box menu is open** and a resize or rotation changes the column count, the menu closes and focus returns to its `⋯` (§8). A column change with the window the same width (a scrollbar the open menu brought) leaves it open.
- No horizontal page scroll at any width from 320 to 3840.
- SPEC-ultrawide-fluid-frame's frame is unchanged. Its R6 (centre a row whose boxes are all at their cap) goes: the packed layout starts at the left edge, lined up with the header, at every width.

### 3.12 Bundle plan

The packer must be in the entry chunk. A lazy chunk would arrive after the first paint, so the grid would paint unpacked and then jump, which D-7 forbids.

- **Measured size.** A working draft of the packer and its layout hook (pack, tops-only settle, column count, the observer) minifies to 1,857 B, 1,031 B gzip on its own. Its cost inside the entry is lower, since it shares words with the rest.
- **Paid for by deleting** `boxWidthPx`, `boxFloorCss`, `CSS_ROUND_OK`, `contentMaxPx`, `rowFillCounts`, `spanRowCounts`, the lone-box map and the `--floor`/`--grow`/`--cap` style code. Together those are 694 B gzip on their own. `frameContentPx` stays (tests use it).
- **The menu** (Tiles across) is in the lazy `BoxMenu` chunk. No entry cost.
- **The arrange cues** (§3.9: numerals, outline, overlay and caption) are in the entry, since the grid draws them. They are small; the PR measures them with the packer.
- **Estimate:** the entry grows by about 700 B gzip net. This is an estimate, not a limit: the PR reports the measured growth. **The budget is the limit:** if the entry passes 152,000 B, the PR raises the budget with the measurement and the reason, as 18.17.0 and earlier releases did (`tests/infra/bundle-budget.test.ts`). It must not move the packer into a lazy chunk to make the number.

### 3.13 Going back to tile counts

SPEC-app-grid §10.4 made the width a span so that a box's width "no longer depends on the tile size". The tile-count model it replaced had three problems:

1. **A box could be wider than the screen.** Its floor was N × 190px. The width selector had to grey out choices that didn't fit (D-3, `fitsViewport`).
2. **Every tile-size change moved every box.** `boxWidthPx`, `contentMaxPx` and `frameContentPx` were all built on 190 + 16. When Compact went to 236px, the formulas were left at 206 (pane-fill §9.4), and Large and Compact stopped matching.
3. **Rows didn't fill the frame.** Tile-count widths didn't add up to the row, so rows had dead space at the right. Spans adding to 12 fixed that.

How this spec answers each:

1. **The count is a maximum, not a floor.** It is capped at C, which comes from the screen. A box can't be wider than the screen, and no choice is ever disabled.
2. **The tile size lives in one constant per density** (`MIN_TILE`). The grid is derived from it. Changing it changes C and the tile widths, and nothing in the data. No migration, no per-box formula.
3. **The grid fills the frame exactly.** Boxes are whole columns of a grid that divides the frame exactly, and tiles stretch to fill the box, so no box has a dead strip. A column can still be empty where no box fits it (a hole the skyline can't backfill, §3.3; a board of 2-app boxes at C = 7 leaves column 6 empty in each row). That is a hole between boxes, not dead space inside one.

**What remains of the objection.** A box no longer has a fixed share of the row. "Half" doesn't exist any more: the same box is wider in Compact than in Large, and a bigger share on a small screen than on a big one. That is the change Caleb asked for: the setting is about tiles, not about the row. Pane-fill R2's rule that tiles never stretch is also reversed (Caleb, 2026-12-08).

### 3.14 The box header (#922, #923)

**One height in both modes** (D-15). The header row is `min-height: 32px` on a fine pointer and `44px` under `pointer: coarse` (where `⋯` and the grip are 44px), in view and arrange mode alike. The grip, the chevron and `⋯` keep their negative margins, so none of them makes the row taller than that. In view mode the extra height is empty space above and below the title line; the title stays vertically centred.

**Favorites' "Only you see this"** (shown while an admin arranges) leaves its own line. It goes into the Favorites header row, after the count, in place of the status chip, as plain muted text (14px). The status chip comes back on Done. Favorites has no `⋯` and no grip, so the row has room. So the Favorites box is the same height in both modes.

**Narrow boxes** (D-16). The box is a size container (`container-type: inline-size`). Below 280px box width:

```
≥ 280px                                     < 280px
┌──────────────────────────────────────┐    ┌─────────────────────────┐
│ ⠿ 3 Media  17  ✕ 1 down           ⋯ │    │ ⠿  Infrastructure &…  ⋯ │  row 1: 32px (44 coarse)
│                                      │    │  3 27  ✓ 27 up          │  row 2: 20px, 4px gap
```

- Row 1: grip (arrange), chevron or Favorites ★, title, `⋯` (arrange). The grip owns its whole 44×44px square: nothing else in the header takes a pointer inside it.
- Row 2: the numeral (arrange), right-aligned under the grip, with `pointer-events: none`; then the count and the status chip (or "Only you see this"), starting at the title's x. Row 2 runs under the `⋯` column to the box's content edge, so the chips are never clipped: "27" with "✕ 2 down" fits in the narrowest box (#935).
- The title gets **at least 96px on a coarse pointer and 104px on a fine one, at every box width**, measured over a 660–2000px viewport sweep in 10px steps, Large, arrange mode, with one- and two-digit numerals (#935). That is about 12 characters before the ellipsis. In view mode it gets more (no grip, no `⋯`). (1.0.0 said 109–120px. That was measured at 1440 and 768 only and missed the 208px box, where the title fell to 80px coarse and 88px fine with the numeral on row 1.)
- The same two-line header in both modes, so arrange mode still changes no height.
- 280px is the box's width, so the same box can be one line at one screen width and two at another; that is a structural change (§3.6, a re-pack), since it changes the box's height at every width.
- The phone (one box per row, at least 288px wide at 320) always has the one-line header.

## 4. Acceptance criteria

Every browser check runs against the built app (`vite preview`) with the mocked API, with classic scrollbars on (no `--hide-scrollbars`, #518), unless it says otherwise. "The placement oracle" is a helper in the gate that takes the measured box rects in list order, rebuilds the column bottoms from them, and checks each box against §3.3.

### 4.1 Packing

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-001 | From 641px up, the grid has `C = max(1, floor((W + 16) / (m + 48)))` columns, where W is its inner width and m is 176 (Large), 208 (Compact) or 320 (List). The grid exposes C as `data-columns`. | Must | At 768, 1024, 1280, 1440, 1920, 2560 and 3840, each density: `data-columns` equals the formula from the grid's measured width. |
| AC-002 | Each box spans whole columns: its left edge is `x × (cw + 16)` and its width `w × cw + (w − 1) × 16` from the grid's left edge, ±1px. | Must | Every box's rect against the formula, same widths and densities. |
| AC-003 | Each box, in list order, is at the highest top (smallest y) where its width fits; on a tie, the wider width, then the leftmost (§3.3). On a fresh load this holds for the measured heights (§3.5 step 2). | Must | The placement oracle passes for three boards (Caleb's from §3.3, the 52-app demo board, a fixed 12-box board) at 1024, 1440, 1920 and 2560, Large and Compact, ±1px, and with "Show uptime display" on in Large. |
| AC-004 | No two boxes overlap. No box goes past the grid's edges. No horizontal page scroll. | Must | Pairwise rect intersection is 0 and `scrollWidth ≤ clientWidth` at 641, 700, 768, 900, 1024, 1280, 1366, 1440, 1536, 1728, 1920, 2560, 3440, 3840. |
| AC-005 | Caleb's board at 1920 in Large lands as in §3.3's table: Media at columns 5–6 from the top, Tools at columns 3–4 under External. A later box sits higher than an earlier one where the rule says so. | Must | Fixture from §3.3; each box's columns and top (±1px). |
| AC-006 | List order is unchanged: the order in settings, Ctrl-K's groups and the API. Only screen position changes. | Must | The `PUT /api/categories/order` body after a drag equals the DOM order. |
| AC-007 | At 640px and below, boxes stack full width in list order with tiles two across, as today. | Must | At 360, 390 and 640: every box's x equals the grid's, tops rise in list order, two tiles across. |
| AC-008 | The same inputs give the same layout. | Must | Load the same board twice at 1920: every rect equal. Unit: `pack()` property test (random boards; same output twice; no overlap; every box rests on a column bottom). |

### 4.2 Box width and narrowing

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-009 | From C ≥ 4, a box with a setting of 1–6 wants `min(setting, apps, C)` tiles across, and an Auto box wants `ceil(apps / ceil(apps / min(apps, C)))` (§3.2). | Must | A board with settings Auto and 1–6 and app counts 1–17, at 1440 and 2560: tiles in each box's first row as expected (17 apps, Auto, at C = 7: 6 across). Unit: `wantedAcross()` table test. |
| AC-010 | No box shows more tiles across than its setting, ever. | Must | The same board at every width in AC-004. |
| AC-011 | A box is narrower than it wants only when that puts its top strictly higher, and never to more than `max(4, rows at W)` rows (§3.2). | Must | Covered by the oracle (AC-003), plus a board where Tools narrows (§3.3) and one where a 17-app box set to 2 must stay 2 wide. Unit: `narrowest()` table test, including 25 apps at W 6 → 5. |
| AC-012 | An empty box spans `min(setting or 2, 2, C)` columns (Auto at C ≤ 3 counts as no setting), never narrower, and its "No apps yet" line and button show in full. | Should | At 1024 and 1920, with a higher one-column gap beside it: span; the button's rect is inside the box. |
| AC-013 | A collapsed box has the same W and F as open (from its app count) and is its header row tall. Later boxes may sit under it. A reload with the box folded passes the oracle. | Must | Fold a box at 1920; its width is unchanged; its height equals a header row. Reload: the oracle passes. |
| AC-060 | **At C ≤ 3 every box is Auto** (#921), whatever its setting; from C ≥ 4 the setting applies. | Must | §3.3's board at 768 (C = 3), Large and Compact: every box's width is its Auto width; the oracle passes; no column has a hole taller than one tile row. At 1024 (C = 4): External is 1 across (its setting of 2, narrowed). |

### 4.3 Tiles fill their box

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-014 | From 641px up, in every box, the first tile starts at the box's inner left edge, the last tile of a full row ends at its inner right edge, and all tiles are the same width, each ±1px. List rows span the inner width. | Must | Every box, every density, at 768, 1440 and 2560. |
| AC-015 | No tile is narrower than its density's minimum (176, 208, 320) at any width from 641 up. | Must | The width sweep in AC-004, every density. |
| AC-016 | In Large and Compact, a box's tiles across equals its width in columns. | Must | Count of distinct tile lefts in the first row equals the box's `--w`. |
| AC-017 | Content fits at the minimum: no Compact status line is cut, and no Large name breaks a word, for the 52 seed names. | Must | The §2.1 measurement as a gate, at each density's narrowest tile: `box-layout-fill.spec.ts` › "the 52 seed names and the widest status lines fit…" (track forced to 176 / 208px; also no Large name over two lines). |
| AC-018 | Tile heights don't change: Large 124px, Compact 68px, List 44px (no uptime display). The density specs' size tests still pass. | Must | Existing density gates, plus every tile at 641 and 3840. |

### 4.4 First paint and calm

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-019 | No layout shift after the first paint. A returning visit with a matching cache: the first frame the skeleton or grid paints has the same box rects as 2 seconds later, and layout-shift entries inside the grid add up to 0. | Must | Like `app-grid-skeleton-first-paint-773.spec.ts` (MutationObserver on the first frame, PerformanceObserver for `layout-shift`), at 768, 1024, 1280, 1440, 1920 and 2560, Compact and Large; and a 660–2000px sweep, a fresh load every 40px per density, the densities 20px apart (#944, L-029). |
| AC-020 | Near a column threshold, a classic scrollbar can't cause a shift. If C flips as the scrollbar comes and goes, the smaller C is used. | Must | A viewport within 15px of a threshold, with and without enough boxes to scroll: first-frame rects equal settled rects; `data-columns` is the smaller. |
| AC-021 | A status poll never moves a box. | Must | Change every status through the mocked poll; no rect changes. |
| AC-022 | A height-only change (fold, unfold, rename row, delete confirm) moves boxes only up or down: no box changes columns or width. The box acted on keeps its header's place on screen. | Must | Fold and unfold a box mid-page at 1920: every box's x and width equal; the folded box's header y in the viewport equal (±1px). |
| AC-023 | A structural change (§3.6) re-packs in one frame, with no frame in between. After a setting change, that box's header keeps its place on screen. | Must | Record rects every animation frame across the change: one change of layout; the box's header y equal (±1px). |
| AC-024 | No animation is added. Boxes move to their new place at once. | Must | No `transition` or `animation` on `.app-grid-box` position or size. |
| AC-025 | Resizing inside one column count changes no box's columns. Crossing a threshold re-packs once. | Must | Step the viewport 1px at a time across the two Large thresholds of §3.1 (about 1,360 and 1,722px, plus the scrollbar's width when there is one, worked out from the formula in the test): columns per box change only at the thresholds, and `data-columns` changes exactly there. |

### 4.5 Special boxes

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-026 | Favorites is first in the DOM, packs top left, is Auto, and has no menu and no grip. | Must | `favorites-box.spec.ts` "layout" updated: top left at 1440 and 1920. |
| AC-027 | Uncategorized is last in the DOM and Auto. | Must | Fixture with uncategorized apps: `box-layout-fill.spec.ts` › "Uncategorized is last in the DOM and Auto" (the oracle with it as an Auto box). |
| AC-028 | The kid board packs the same way, with no menu. | Must | `kid-board-ipad.spec.ts`: the oracle at iPad landscape (1180) and the 1920 desktop. |
| AC-029 | "Show only these" packs only the filtered boxes; leaving it packs the full board again. | Must | `health-triage.spec.ts`: the oracle in both states. |
| AC-030 | **From 280px box width the header is one line; below 280px the count and status chips are on a second line** (#923), in view and arrange mode alike, with the arrange-mode numeral on that line under the grip (#935). In a box under 280px, at every box width, the title shows at least 96px of text before the ellipsis on a coarse pointer and 104px on a fine one, in arrange mode, with a 27-character title and a one- or two-digit numeral. The chips' line is never clipped, the grip owns its whole 44px square, and the box is the same height in view and arrange mode. | Must | One-column boxes at 1440, 1024 and 768, Large, both modes: the chips' top is below the title's bottom; at 280px and up, all one line. And a sweep of the viewport from 660 to 2000px in 10px steps, coarse and fine pointer, view then arrange mode, measuring every box under 280px (one- and two-digit numerals, "27 · ✓ 27 up" and "27 · ✕ 2 down"): title width ≥ 96px coarse and ≥ 104px fine; the chips' `scrollWidth ≤ clientWidth` and their right edge at or inside the content edge; every hit-test point in the grip's 44×44 square lands on the grip; the numeral below the title and `pointer-events: none`; box height equal to view mode's at the same width (#935); `⋯` never reaches down into row 2 where the two overlap side to side, on either pointer (#944: measured, fine pointer touches, coarse leaves 2px). And a 101-box board, so the narrow box's numeral is three digits: the same floors from 1040 to 2000px, and the numeral stays under the grip (#944). Extends SPEC-edit-mode-controls AC-007. |
| AC-062 | **The header row is 32px (fine pointer) or 44px (coarse) in both modes** (#922). The Favorites box shows "Only you see this" in its header row while arranging, not on a line of its own. | Must | Every box's header height at 1440 (fine) and 1024 with `hasTouch` (coarse), view and arrange: equal, 32 or 44 (±0.5px). Favorites' height equal in both modes. |

### 4.6 Arrange mode and dragging

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-031 | Entering or leaving arrange mode moves no box and changes no box's size: every box rect relative to the grid, and every box height, is equal before and after (the toolbar moves the grid as a whole, edit-mode AC-024). | Must | §3.3's board at 1920 and 1024, fine and coarse pointer: rects relative to the grid equal (±0.5px) before, during and after arrange mode. |
| AC-032 | While a box is dragged by mouse, touch or keyboard, no other box moves. The current drop target has a 2px `--ring` outline at each step, keyboard steps included. | Must | Record every other box's rect at each step of a mouse drag, a touch drag (hasTouch) and a keyboard drag: equal (±1px). At each step, exactly one box has the target outline, and it is the box at the announced position. |
| AC-033 | Dropping a box on another gives it that box's list place, then one re-pack. The moved box is scrolled into view, keeps focus on its grip after a keyboard drag, gets the locate ring, and the grid says "{box} moved to position {n} of {total}." (categories only, as today). | Must | `app-grid-rearrange.spec.ts`: order PUT, announcement, focus, the ring, the box in view. |
| AC-063 | In arrange mode, each category box's header shows its list position (1 … total) as a muted numeral before the title, `aria-hidden`, with no pill. Favorites and Uncategorized show none. Outside arrange mode, none show. | Must | Numerals equal DOM order among `[data-box-id]`; their colour is `--muted-foreground`; no background or border; axe `color-contrast` 0 (light and dark). |
| AC-064 | During a box drag, a caption on the dragged box reads "Move to position {n} of {total}." with the same n and total as the drop's announcement, or "Position {n} of {total}" over its own place. The box's own place shows a dashed outline at 40% opacity. | Must | Mouse and keyboard drag: the caption text at each step equals the step's announcement; drop, and the final announcement has the same n. |
| AC-067 | **The drag overlay never changes the page's size.** During a box drag, `document.documentElement.scrollWidth` stays what it was before the drag, however far the overlay runs past the viewport's edge, and the overlay stays under the pointer when the page scrolls mid-drag (#937). | Must | At 768 (C = 3), mouse-drag Home (two columns wide) over the right side of Network in 8 steps: at each step `scrollWidth` equals its value before the drag (and `clientWidth`), while the overlay's right edge is past `clientWidth`. At 1440 × 700, mid-drag, scroll the page 100px and move the pointer 1px: the overlay moves 1px, not 100px. |
| AC-034 | In a keyboard drag, ← and ↑ move one place earlier in the list and → and ↓ one place later, whatever the screen positions. Escape cancels with no change and no PUT. | Must | A board where the next box in the list is up and to the left: → moves one place later. |
| AC-035 | Tile drag inside a box is unchanged (v28). | Must | Existing tile-drag tests pass, and `box-layout-fill.spec.ts` › "a tile drag inside a packed box…": a keyboard tile drag at 1920 reorders, saves the layout and moves no box (#944). |

### 4.7 Order and focus

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-036 | DOM order of boxes is list order at every width and density. | Must | `[data-box-id]` order equals the categories' order at each width in AC-004. |
| AC-037 | Tab order follows list order (WCAG 2.4.3). | Must | Tab through a board where list order goes up the page: box headers and tiles are reached in list order. |
| AC-038 | Every focused item is fully in view and below the top bar and toolbar (2.4.7, 2.4.11). | Must | After each Tab in AC-037, at 1440 and 1920, in view and arranging. |
| AC-039 | Each box is a `<section>` labelled by its title (`aria-labelledby` its `<h2>`, so a region with the box's name), read in list order. Nothing announces screen position. | Must | `box-layout-fill.spec.ts` › "each box is a region named by its title": regions in list order, view and arrange; axe has no serious or critical issues. (Until #944 only Favorites was labelled.) |

### 4.8 The setting

| ID | Criterion | Priority | Browser check (built app) |
|----|-----------|----------|---------------------------|
| AC-040 | The `⋯` menu's Width group becomes **Tiles across**: a vertical list of seven radio items (#926), with the visible labels and accessible names "Auto", "1 tile", "2 tiles" … "6 tiles" (test ids `across-btn-0` to `across-btn-6`). The current one is checked. Each item is 36px tall on a fine pointer and at least 44px under `pointer: coarse`. ↑ and ↓ move through all seven. | Must | `edit-mode-controls.spec.ts` updated: open, check the items, labels, the checked one, item heights fine and coarse, arrow keys. |
| AC-041 | Picking one closes the menu, saves it (optimistic, rollback on failure), returns focus to `⋯`, and the grid says "Media now shows up to 3 tiles across." (Auto: "Media is now set to Auto."). A failure says "Couldn't save. Media is back to 2 tiles across." | Must | Mouse and keyboard; the save mocked to fail. |
| AC-042 | The layout follows at once (a structural re-pack, AC-023). | Must | Tiles across in that box after picking 3. |
| AC-043 | A new box is Auto. | Must | Add box, then open its menu: Auto checked. |
| AC-044 | The menu's code stays out of the entry chunk (edit-mode AC-009). | Must | `bundle-budget.test.ts` LAZY_CHUNKS. |
| AC-045 | In List density the group stays, with a line under the label: "List view shows one column." | Should | Open the menu in List. |
| AC-065 | When a box with a setting of 1–6 shows a different number of tiles across than `min(setting, apps)`, the menu shows a muted line under the label. Fewer: "Showing {n} here to fit the space." More (only at C ≤ 3, where every box is Auto, #921): "Showing {n} here. Tiles across applies on wider screens." (#936). It is tied to the group by `aria-describedby`. Otherwise (Auto, or showing the full amount) there is no line. In List the List line shows instead (#925). | Should | §3.3's board at 1920: Tools (4, showing 2) has "Showing 2 here to fit the space."; Network (3, showing 3) has none. At 768 (C = 3): Tools (4) shows 3 at its Auto width and has "Showing 3 here to fit the space."; Media (2) shows 3 and has "Showing 3 here. Tiles across applies on wider screens."; Network (3, showing 3) has none. |

### 4.9 API, data and rollback

These are checked by Go integration tests and, where a browser can see it, by a gate with the mocked API.

| ID | Criterion | Priority | Checked by |
|----|-----------|----------|------------|
| AC-046 | `GET /api/categories` returns `tilesAcross` (0–6, 0 = Auto) and `gridWidth` (the span) for each category. | Must | `api/internal/api/tiles_across_test.go` |
| AC-047 | `PATCH /api/categories/{id}` takes `tilesAcross`, an integer 0–6. Anything else is 400 "tilesAcross must be 0 (Auto) or 1 to 6". The JSON token itself must be an integer: `3.0` and `3e0` are refused like `2.5` (#944). It also sets `grid_width` to the matching span (§5.4). | Must | Go test: each value, junk, a string, a float; `storage.TestParseAcross` for `3.0` and `3e0`. |
| AC-066 | Every `INSERT INTO categories` in the API's Go code names both `tiles_across` and `grid_width`, so no path relies on the two column defaults (which are out of step: 0 and 6, read back as 4). This covers `CreateCategory`, the demo seed (`seed_demo.go`) and the transfer import. | Must | A Go source test that finds every such INSERT outside `_test.go` and fails if one doesn't name both; plus a test that a demo-seeded box reads back as Auto. |
| AC-048 | A `PATCH` with only `gridWidth` (an 18.17.0 client) is still checked as a span and also sets `tiles_across` (§5.4). With both, `tilesAcross` wins. | Must | Go test. |
| AC-049 | `POST /api/categories` creates a box with `tiles_across` 0 and `grid_width` 12. | Must | Go test. |
| AC-050 | Migration `0027` maps 3 → 2, 4 → 3, 6 → 4, 12 → 0; a second run changes nothing; the down file removes the column and deletes its own `schema_migrations` row, so a later 18.18.0 boot adds the column back. | Must | `api/internal/storage/migration_0027_test.go`: up, up again, down, boot again. |
| AC-051 | 18.17.0 runs on a migrated database: its category SELECT, INSERT and UPDATE work and its constraints hold. A box created or changed by 18.17.0 reads correctly after going forward again (§5.6). | Must | Go test that runs 18.17.0's three category statements against a migrated database, then reads through the new code. |
| AC-052 | The web app tolerates an API without `tilesAcross`: it maps `gridWidth` (§5.5). A junk `tilesAcross` becomes Auto. Neither throws or overflows. | Must | Unit tests; a gate with the mocked API sending only `gridWidth`. |
| AC-053 | The web app's `PATCH` sends `tilesAcross` and the matching `gridWidth`, so an 18.17.0 API in a split deploy still saves a span. | Must | Unit test on the request body. |
| AC-054 | Backup: export writes `tilesAcross` and `gridWidth` per section. Import takes files with or without `tilesAcross`; without it, it maps `gridWidth`. An invalid `tilesAcross` skips the section as an invalid item. The preview names a changed `tilesAcross`. Homepage import creates Auto sections. | Must | `api/internal/transfer` tests with an 18.17.0 fixture and an 18.18.0 fixture. |
| AC-055 | The skeleton cache moves to version 2 (`across` per box). A version-1 entry is converted (span → tiles across, §5.2), so the first load after the upgrade doesn't shift. | Must | `app-grid-skeleton.spec.ts`: a v1 entry, then the AC-019 check. |

### 4.10 Gates and budgets

| ID | Criterion | Priority |
|----|-----------|----------|
| AC-056 | A new gate, `tests/browser-gate/box-layout-fill.spec.ts`, holds AC-001 to AC-025, AC-027, AC-030 to AC-039, AC-059, AC-060 to AC-065 and AC-067, with classic scrollbars on, in light and dark. The placement oracle lives in `boxOracle.ts`, shared with the kid and triage gates (AC-028, AC-029). | Must |
| AC-057 | The entry JS stays inside its budget in `bundle-budget.test.ts`, or the PR raises the budget with the measurement and the reason (§3.12). The PR reports the measured growth against the ~700 B estimate. The packer and the arrange cues are not lazy. | Must |
| AC-058 | The gates listed in §10.2 are updated in the same PR, each with a line saying what the new layout changes. | Must |
| AC-059 | The screenshot checkpoints in §6.4 pass axe with no serious or critical issues and `color-contrast` 0. | Must | `box-layout-fill.spec.ts` › "§6.4 checkpoints, light / dark" (#944). |

## 5. Data model and API

### 5.1 The new column

`categories.tiles_across INTEGER NOT NULL DEFAULT 0`, `CHECK (tiles_across BETWEEN 0 AND 6)`. 0 is Auto; 1–6 is the most tiles across.

`grid_width` stays: its values (3, 4, 6, 12), its CHECK, its default (6) and `grid_width_legacy` (from `0013`) are untouched. The API keeps it in step (§5.4), so 18.17.0 can run on the same database. This is how 18.8.0 kept `show_health_bar` beside `hidden_widgets` (`0026`). `gridWidth` leaves the API in 19.0.0, with the other fields kept until then.

### 5.2 Migration `0027_tiles_across`

Span to tiles across (Q3 = A), sized at a 1920 screen in Large (7 columns) and rounded up, so that no box's setting is below its span's floor there:

| `grid_width` | Share of the row | × 7 columns | `tiles_across` |
|---|---|---|---|
| 3 (quarter) | 1/4 | 1.75 | **2** |
| 4 (third) | 1/3 | 2.33 | **3** |
| 6 (half) | 1/2 | 3.5 | **4** |
| 12 (full) | 1 | 7 | **0 (Auto)**, which fills the row when the box has the apps |

**What this does not promise.** Today a box can show more tiles than its span's floor: it grows with its app count (pane-fill R3), and a box alone in its row fills it (R4). On wider screens a span also holds more tiles. After the mapping those boxes show at most their setting. Examples: a lone Half box with 17 apps at 1920 Large shows 8 across today and 4 after; a Half box at 3840 shows up to 8 today and 4 after; a Third box at 3840, 5 today and 3 after. The admin can set such a box to Auto (or a bigger number). Caleb took the mapping (Q3 = A) over "every box Auto" (B), which would drop every width an admin chose. The release notes say so.

```sql
-- 0027_tiles_across.up.sql — SPEC-box-layout-fill §5: a box's width setting
-- becomes "tiles across", the most tiles in one row: 0 = Auto, 1–6.
-- grid_width (the 12-column span) stays, kept in step by the API, so 18.17.0
-- still runs on this database after a rollback.
--
--   span 3 → 2   span 4 → 3   span 6 → 4   span 12 → 0 (Auto)
--
-- Guarded so a second run is a no-op (a 17.x database runs every file once).
ALTER TABLE categories ADD COLUMN IF NOT EXISTS tiles_across INTEGER;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'categories_tiles_across_check'
          AND conrelid = 'categories'::regclass
    ) THEN
        UPDATE categories
           SET tiles_across = CASE grid_width
                   WHEN 3 THEN 2
                   WHEN 4 THEN 3
                   WHEN 6 THEN 4
                   ELSE 0
               END
         WHERE tiles_across IS NULL;
        ALTER TABLE categories ALTER COLUMN tiles_across SET DEFAULT 0;
        ALTER TABLE categories ALTER COLUMN tiles_across SET NOT NULL;
        ALTER TABLE categories
            ADD CONSTRAINT categories_tiles_across_check
            CHECK (tiles_across BETWEEN 0 AND 6);
    END IF;
END $$;
```

```sql
-- 0027_tiles_across.down.sql — reverse of 0027_tiles_across.up.sql.
-- grid_width was kept in step, so each box keeps its nearest span.
-- Run by hand (the runner never runs downs). It deletes its own
-- schema_migrations row, so a later 18.18.0 boot adds the column back.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_tiles_across_check;
ALTER TABLE categories DROP COLUMN IF EXISTS tiles_across;
DELETE FROM schema_migrations WHERE name = '0027_tiles_across.up.sql';
```

The runner records ups in `schema_migrations` and never runs downs. So the down file also deletes its own row (its last line), or a later 18.18.0 boot wouldn't add the column back.

### 5.3 API

| Endpoint | Change |
|---|---|
| `GET /api/categories` | Each category gains `tilesAcross` (the effective value, §5.4). `gridWidth` stays. |
| `POST /api/categories` | Creates with `tiles_across` 0 and `grid_width` 12 (the span that matches Auto, §5.4). Every other insert does the same (the demo seed) or writes the pair it imports (the transfer); none relies on the column defaults (AC-066). |
| `PATCH /api/categories/{id}` | New optional `tilesAcross`: an integer 0–6, else 400 "tilesAcross must be 0 (Auto) or 1 to 6". `name` or `gridWidth` or `tilesAcross` is required. With `tilesAcross`, the API writes both columns (§5.4); a `gridWidth` in the same body is checked as a span and then ignored. With only `gridWidth` (an 18.17.0 client), the API writes the span and the matching `tiles_across`. Admin only, as today. |
| Storage | `ListCategories`, `CreateCategory`, `RenameCategory`, `SetCategoryWidth` return `tiles_across`. New `SetCategoryTilesAcross`. The transfer queries (`storage/transfer.go`) read and write it. |

### 5.4 Keeping the two columns in step

Two maps:

- **span → tiles across:** 3 → 2, 4 → 3, 6 → 4, 12 → 0.
- **tiles across → span:** 0 → 12, 1–2 → 3, 3 → 4, 4 → 6, 5–6 → 12.

Each span maps to a value that maps back to the same span, so the migration leaves every row in step.

- **Every write the new API makes sets both:** `grid_width = span(tiles_across)`.
- **Every read checks they are in step:** if `grid_width = span(tiles_across)`, the box's value is `tiles_across`. If not, an older version changed `grid_width`, so the value is `tiles across(grid_width)`.

That second rule is what makes a rollback lossless (§5.6). It is a few lines in `newCategoryView` and the transfer export.

**The column defaults are out of step** (`tiles_across` 0, `grid_width` 6, which reads back as 4). That is on purpose: a box 18.17.0 creates after a rollback is Half there, and reads back as 4 (Half's mapping) after going forward. So every insert the new code makes names both columns (AC-066).

### 5.5 The web app's safety net

`clampWidth` is replaced as the main path. Two small functions in `appGridLayout.ts`:

- `clampAcross(v)`: an integer 0–6 passes. Anything else (missing, negative, 7 and up, a fraction, not a number) becomes 0, Auto. Auto never overflows, so a bad value can't break the layout.
- `acrossOf(category)`: `tilesAcross` through `clampAcross` when the field is there. When it isn't (an 18.17.0 API in a split deploy), `gridWidth` is snapped to a span by today's `clampWidth`, then mapped span → tiles across. `clampWidth` stays for this one path and goes in 19.0.0.

`saveCategoryWidth` becomes `saveTilesAcross(id, n)` and sends `{tilesAcross: n, gridWidth: span(n)}`. An 18.17.0 API ignores the unknown field and saves the span.

**Known loss in a split deploy** (new web, 18.17.0 API): the span holds less than the setting, so 1 and 2 both come back as 2, and 5 and 6 both come back as Auto, after a reload. Accepted: a split deploy lasts minutes, the layout never breaks, and the admin can set it again once the API is 18.18.0.

### 5.6 Rollback

| What rolls back | What happens |
|---|---|
| **Web only to 18.17.0**, API stays 18.18.0 | The old web reads `gridWidth`, which is in step, and lays out spans as before. When it saves a width, it sends `gridWidth`; the new API also sets `tiles_across` (§5.3). Nothing is lost. |
| **Web and API to 18.17.0**, database migrated | No down migration is needed. 18.17.0 names its columns in every category statement, so it never sees `tiles_across`. Its constraints on `grid_width` hold, since that column is untouched. A box it creates gets `tiles_across` 0 from the default. A width it saves changes only `grid_width`. `0027` stays recorded in `schema_migrations`, and 18.17.0 doesn't know the file, so it does nothing with it. |
| **Forward again to 18.18.0** | `0027` is recorded, so it doesn't run again. The in-step check (§5.4) finds every box 18.17.0 created or changed and reads it from `grid_width`. A box 18.17.0 created (span 6, `tiles_across` 0) reads as 4. Nothing else changed. |
| **Permanent revert** | Run the down file and delete its `schema_migrations` row (§5.2). |

An 18.17.0 browser tab left open after the upgrade keeps working the same way as the web-only case: it reads and writes spans.

**The one known gap, kept (#944).** If 18.17.0 saves a box to the span it already has, or changes it and changes it back, the columns stay in step and 18.18.0 keeps its own `tiles_across`. Closing this needs a marker column ("changed by an old version") written by every 18.18.0 write and read by every category query. Not done: it adds a migration and a column for a case that loses nothing anyone sees (the box keeps the setting it had in 18.18.0, which an admin chose), and the 18.17.0 rollback window passed when 18.18.2 reached production. `EffectiveAcross` in `api/internal/storage/widthmap.go` names the gap.

### 5.7 Backup and import

- **Export:** each section is `{name, gridWidth, tilesAcross}`. `schemaVersion` stays 2: the new field is optional in a v2 file, as earlier additions were.
- **Import of an 18.18.0 file:** `tilesAcross` 0–6 is used and `gridWidth` is derived from it. A `tilesAcross` that isn't an integer 0–6 skips the section with the existing "invalid item" reason.
- **Import of an older file** (no `tilesAcross`): `gridWidth` is checked as today and mapped span → tiles across.
- **The preview** lists `tilesAcross` among a matched section's changed fields (instead of `gridWidth`).
- **Homepage import** creates sections as Auto.
- **An 18.18.0 file imported into 18.17.0:** 18.17.0 counts `tilesAcross` as an unknown key, says so in the preview, and imports the span.
- The decoder's known-key list (`backup.go`, the section shape) gains `tilesAcross`, so 18.18.0 doesn't report it as unknown.

### 5.8 The skeleton cache

`homepad.gridShape` goes to version 2: `{ v: 2, user, boxes: [{ across, count, collapsed, favorites? }] }`, where `across` is the box's setting (0–6). A version-1 entry is read, and each `span` is mapped to `across` as in §5.2, which is the value the server now holds. So the first load after the upgrade draws the right skeleton. The fallback shape becomes three Auto boxes of 3, 3 and 4 apps.

## 6. UI behaviour

### 6.1 The `⋯` menu

Rename…, a separator, the **Tiles across** group, a separator, Delete box…. The group is a **vertical list of seven radio items** (#926): "Auto", "1 tile", "2 tiles" … "6 tiles". The visible label is the accessible name. Items are 36px tall on a fine pointer, 44px under `pointer: coarse`; the menu is about 414px and 470px tall, and Base UI's collision flip keeps it on screen. The radio items reserve a check slot, as the Width items do (edit-mode AC-039). No glyph beside the labels in 18.18.0 (Kare marked it optional).

Under the group label, at most one muted line (`aria-describedby` on the group):

- **"Showing {n} here to fit the space."** when the box has a setting of 1–6 and shows fewer tiles across than `min(setting, apps)`: it narrowed (§3.2), the screen has fewer columns, or C ≤ 3 makes it Auto (#925).
- **"Showing {n} here. Tiles across applies on wider screens."** when it shows more than `min(setting, apps)`. That happens only at C ≤ 3, where every box is Auto (#921): nothing had to fit, the setting just doesn't apply there (#936).
- **"List view shows one column."** in List density, instead.

On a phone the setting is kept and saved, but the phone layout doesn't use it (D-12). The menu doesn't hide it, since the same box is packed on a wider screen.

### 6.2 Copy

| Place | Words |
|---|---|
| Group label | Tiles across |
| Items | Auto · 1 tile · 2 tiles · 3 tiles · 4 tiles · 5 tiles · 6 tiles (visible labels and names) |
| Fewer shown (#925) | Showing {n} here to fit the space. |
| More shown, C ≤ 3 (#936) | Showing {n} here. Tiles across applies on wider screens. |
| List density hint (Q5 = A) | List view shows one column. |
| Favorites, arranging | Only you see this (now in the header row, §3.14) |
| Drag caption (#924) | Move to position {n} of {total} · Position {n} of {total} (over its own place) |
| Keyboard drag step | Move to position {n} of {total}. |
| Announcement | {box} now shows up to {n} tiles across. · {box} is now set to Auto. |
| Save failed | Couldn't save. {box} is back to {n} tiles across. · Couldn't save. {box} is back to Auto. |
| After a drop | {box} moved to position {n} of {total}. (unchanged) |

### 6.3 States

- **Packed:** 641px and up.
- **Stacked:** 640px and below, and before the first pack.
- **Arranging:** list-position numerals in the headers; header heights unchanged (D-15).
- **Dragging a box:** frozen; the dragged box follows the pointer with its caption, clipped at the viewport's edge (the page never widens, #937); its place is dashed at 40%; a 2px `--ring` outline on the target.
- **Saving a setting:** the box takes the new setting at once; on failure it goes back, and the box re-packs again.

### 6.4 Screenshot checkpoints

| Step | Description | Path |
|------|-------------|------|
| 1 | Caleb's board, Large, 1920, light | `tests/screenshots/box-layout-fill/step-01-caleb-1920-large-light.png` |
| 2 | Caleb's board, Compact, 1440, dark | `tests/screenshots/box-layout-fill/step-02-caleb-1440-compact-dark.png` |
| 3 | The 52-app demo board, Compact, 2560, light | `tests/screenshots/box-layout-fill/step-03-demo-2560-compact-light.png` |
| 4 | List density, 1920, dark | `tests/screenshots/box-layout-fill/step-04-list-1920-dark.png` |
| 5 | The box menu with Tiles across, 3 checked, 1440, light and dark | `tests/screenshots/box-layout-fill/step-05-menu-{theme}.png` |
| 6 | Mid-drag: numerals, the target outline, the caption, the dashed origin, 1440, light and dark | `tests/screenshots/box-layout-fill/step-06-drag-1440-{theme}.png` |
| 9 | A one-column box with a long title, arranging, 1440 and 768, light and dark | `tests/screenshots/box-layout-fill/step-09-narrow-header-{width}-{theme}.png` |
| 10 | iPad portrait, every box Auto, Large, 768, light | `tests/screenshots/box-layout-fill/step-10-ipad768-large-light.png` |
| 7 | Phone stack, 390, light (unchanged) | `tests/screenshots/box-layout-fill/step-07-phone-390-light.png` |
| 8 | Kid board, iPad landscape, light | `tests/screenshots/box-layout-fill/step-08-kid-ipad-light.png` |

## 7. User test cases

### TC-001: Caleb's board fills the gap

**Precondition:** Admin, 1920, Large. Boxes as in §3.3, after the migration.
**Steps:**
1. Load the dashboard.
**Expected Result:** Media sits at the top right, two tiles across, 9 rows. Network sits under Favorites, Tools under External, Home under Network. No box is more than 16px below the box above it in its columns. The page is about 1,320px tall.
**Screenshot Checkpoint:** step 1 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "Caleb's board at 1920 lands as §3.3 (AC-003, AC-005)"

### TC-002: Set tiles across

**Precondition:** Admin, arranging, 1440, Compact. Media has 17 apps, set to 2.
**Steps:**
1. Open Media's `⋯`, choose Auto.
2. Open it again, choose 3.
**Expected Result:** Step 1: the menu closes, focus is on `⋯`, the grid says "Media is now set to Auto.", Media's header stays where it was on screen and Media grows to 5 across (17 apps at C = 5: 5/5/5/2 balances to 5). Step 2: Media shows 3 across; the grid says "Media now shows up to 3 tiles across." With the save mocked to fail, Media goes back and the failure is announced.
**Screenshot Checkpoint:** step 5 of §6.4
**Maps to:** `edit-mode-controls.spec.ts` › "tiles across: Auto and 3 apply, are announced, keep focus; a failed save goes back"; `box-layout-fill.spec.ts` › "a setting change re-packs in one frame; the box's header stays put (AC-023)"

### TC-003: A box narrows to sit higher

**Precondition:** 1920, Large, the §3.3 board.
**Steps:**
1. Load.
2. Set Tools to 1 tile across, then back to 4.
**Expected Result:** Step 1: Tools is 2 across at columns 3–4 (narrower than its setting, higher than at 4). Step 2: at 1 it is 1 across (its setting); back at 4 it is 2 across again.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "narrows only to sit higher, never past the 4-row rule (AC-011)"

### TC-004: Tiles fill their box

**Precondition:** Member, Compact, then Large, then List.
**Steps:**
1. View the board at 768, 1440 and 2560.
**Expected Result:** In each box the tiles reach both inner edges and are the same width (±1px). No tile is below its minimum. No status line is cut.
**Screenshot Checkpoint:** steps 2–4 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "tiles fill the inner width (AC-014)", "no tile under its minimum at any width (AC-015)", "status lines whole at the minimum (AC-017)"

### TC-005: Phone is unchanged

**Precondition:** Phone context with touch, 390 and 360.
**Steps:**
1. Load the §3.3 board.
**Expected Result:** Boxes stack full width in list order; two tiles across; no horizontal scroll.
**Screenshot Checkpoint:** step 7 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "phone: list-order stack, two across (AC-007)"

### TC-006: No shift on load

**Precondition:** A returning visit with a matching cache; classic scrollbars; 1024 and 1920.
**Steps:**
1. Load the dashboard. Record the first frame. Wait 2 seconds.
**Expected Result:** Every box rect in the first frame equals the settled one. Layout-shift inside the grid is 0. The same with a viewport 10px from a column threshold.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "first frame is final (AC-019)", "a scrollbar near a threshold causes no shift (AC-020)"

### TC-007: Folding stays calm

**Precondition:** Adult, 1920, a board with a box mid-page.
**Steps:**
1. Fold the box. Unfold it.
**Expected Result:** No box changes columns or width. Boxes under it in its columns move up, then back down. The folded box's header stays at the same place on screen.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "a fold moves boxes only up or down; the header stays put (AC-022)"; `app-grid-group-header-718.spec.ts` › the "neighbours stay put" test, updated

### TC-008: Drag a box with the mouse

**Precondition:** Admin, arranging, 1440, the §3.3 board.
**Steps:**
1. Drag Home by its grip over External, and drop.
**Expected Result:** In arrange mode the headers show 1 (External) to 5 (Home); Favorites has none. While dragging, no other box moves; External shows the 2px outline; the caption on Home says "Move to position 1 of 5"; Home's place is dashed. On drop, Home takes External's list place (the first category), the board re-packs once, Home is in view with the locate ring, and the grid says "Home moved to position 1 of 5." The order PUT matches the DOM order.
**Screenshot Checkpoint:** step 6 of §6.4
**Maps to:** `app-grid-rearrange.spec.ts` › "mouse: nothing moves while dragging; the drop takes the list place (AC-032, AC-033, AC-063, AC-064)"

### TC-009: Drag a box with the keyboard

**Precondition:** Admin, arranging, 1920, a board where the next box in the list is up and to the left.
**Steps:**
1. Focus a box's grip, press Space.
2. Press → twice, then ←.
3. Press Space. Repeat, then press Escape.
**Expected Result:** Each arrow moves one list place: the outline and caption move to the box at that place, and "Move to position {n} of {total}." is announced; other boxes don't move during the drag. Space drops (one re-pack, focus on the grip). Escape cancels, with no PUT.
**Screenshot Checkpoint:** none
**Maps to:** `app-grid-rearrange.spec.ts` › "keyboard: arrows move by list place; Escape cancels (AC-034)"

### TC-010: Focus order is list order

**Precondition:** 1920, a board where a later box sits higher than an earlier one.
**Steps:**
1. Tab from the top of the page through every box.
**Expected Result:** Box headers and tiles are reached in list order. Each focused item is fully in view and below the top bar.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "Tab follows list order; focus never hidden (AC-037, AC-038)"

### TC-011: Resize

**Precondition:** Large, the §3.3 board.
**Steps:**
1. Resize from 1920 down to 1300, 1px at a time.
**Expected Result:** Boxes change columns only when the column count changes (7 → 6 → 5); in between, only widths scale. No horizontal scroll at any step.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "resize re-packs only at thresholds (AC-025)"

### TC-012: Switch density

**Precondition:** Member, 1440.
**Steps:**
1. Switch Large → Compact → List.
**Expected Result:** Each switch re-packs once with that density's columns (6, 5, 3). In List each box is one column of rows.
**Screenshot Checkpoint:** step 4 of §6.4
**Maps to:** `tile-density.spec.ts` › "switching density re-packs with its column count"

### TC-013: Upgrade and roll back

**Precondition:** A database at 18.17.0 with boxes at 3, 4, 6 and 12.
**Steps:**
1. Start 18.18.0. Read the categories.
2. Run 18.17.0's category statements: create a box, set a box to 6.
3. Read through 18.18.0 again.
**Expected Result:** Step 1: tiles across 2, 3, 4 and Auto; every `gridWidth` unchanged. Step 2 works with no error. Step 3: the new box reads as 4, the changed box reads as 4, the rest unchanged.
**Screenshot Checkpoint:** none
**Maps to:** `migration_0027_test.go` › "maps spans; second run is a no-op; down removes the column"; `tiles_across_test.go` › "18.17.0 statements on a migrated database; forward again reads them"

### TC-014: Restore an old backup

**Precondition:** Admin. A backup file from 18.17.0 (sections with `gridWidth` only) and one from 18.18.0.
**Steps:**
1. Preview and restore each.
**Expected Result:** The 18.17.0 file's sections map span → tiles across. The 18.18.0 file's sections take `tilesAcross`. A hand-edited `tilesAcross: 9` skips that section as invalid.
**Screenshot Checkpoint:** none
**Maps to:** `api/internal/transfer/plan_restore_test.go` › the AC-054 cases

### TC-016: iPad portrait ignores the setting

**Precondition:** 768 × 1024, Large, the §3.3 board.
**Steps:**
1. Load. 2. Rotate to 1024 × 768.
**Expected Result:** Step 1: every box at its Auto width (Media 3 across, 6 rows); no one-column strip. Step 2: the settings apply (External 1 across, narrowed from 2; Media 2 across).
**Screenshot Checkpoint:** step 10 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "C ≤ 3: every box is Auto (AC-060)"

### TC-017: Arrange mode moves nothing

**Precondition:** Admin, 1920 (fine pointer) and 1024 with touch (coarse), the §3.3 board.
**Steps:**
1. Record every box rect relative to the grid. 2. Enter arrange mode. 3. Leave it.
**Expected Result:** Every rect and height equal in all three states. Header rows are 32px (fine) or 44px (coarse) throughout. Favorites says "Only you see this" in its header row while arranging.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "arrange mode moves and resizes nothing (AC-031, AC-062)"

### TC-018: A narrow box keeps a readable title

**Precondition:** Admin, a box named "Infrastructure & Monitoring" set to 1 tile across, Large, coarse and fine pointer; viewport 660–2000px (and 1440, 1024, 768 for the screenshots).
**Steps:**
1. View it. 2. Enter arrange mode. 3. Resize the window across the range.
**Expected Result:** The count and status chips are on a second header line, with the numeral under the grip; at every width the title shows at least 96px of text (coarse) or 104px (fine), about 12 characters, in arrange mode; no chip is cut off; the box's height is equal in both modes.
**Screenshot Checkpoint:** step 9 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "a narrow box keeps a readable title (AC-030, TC-018)" and "the narrow header across the width sweep (AC-030, #935)"

### TC-019: The menu says when it shows fewer

**Precondition:** Admin, arranging, 1920, Large, the §3.3 board.
**Steps:**
1. Open Tools' `⋯`. 2. Open Network's `⋯`.
**Expected Result:** Tools: "4 tiles" checked, and "Showing 2 here to fit the space." under the label. Network: "3 tiles" checked, no line. The items are a vertical list, 36px each. At 768, Media (2 tiles, showing 3): "Showing 3 here. Tiles across applies on wider screens." (#936).
**Screenshot Checkpoint:** step 5 of §6.4
**Maps to:** `box-layout-fill.spec.ts` › "Tiles across: seven items, the fewer-shown line, a re-pack that keeps the header put (AC-040, AC-042, AC-065, TC-019)" and "the line gives the right reason: more shown at 768 says wider screens (AC-065, #936)" (#944: it named the wrong file)

### TC-015: A new web app on an old API

**Precondition:** The mocked API returns categories with `gridWidth` only.
**Steps:**
1. Load at 1920. Change a box's setting.
**Expected Result:** Boxes lay out with mapped values (quarter → 2 and so on). The PATCH body has `tilesAcross` and the matching `gridWidth`.
**Screenshot Checkpoint:** none
**Maps to:** `box-layout-fill.spec.ts` › "an API without tilesAcross maps gridWidth (AC-052, AC-053)"

## 8. Edge cases

| Case | Expected behaviour |
|---|---|
| One box | It packs top left at its wanted width. With Auto and enough apps, it is full width (like a lone box today). |
| Many one-app boxes | Each is one column; they fill the row, then the next row. |
| A box with 200 apps | Auto: C across, many rows. It never narrows (more than 4 rows already). |
| A setting larger than the screen allows | Capped at C. The setting is kept and used on a wider screen. |
| All boxes folded | Every box is its header row, at its open width. |
| A box's height changes while a drag is in progress (a poll adds an app) | The drag keeps the frozen layout. The change applies after the drop or cancel. |
| A drop while the order save fails | The order goes back (as today), and the board re-packs to the old order. |
| The width crosses a threshold while a menu is open | The menu closes, as it does for any layout change under it; focus returns to `⋯`. Inside one column count it stays open, and so does a column change with the window the same width (#944: `BoxMenu.tsx` watches the grid's `data-columns` and the window size; unit and browser tests). |
| Tiles across picked again while a save is out | Saves to one box go one at a time: the newest waiting pick is sent when the one out answers, so the server always ends on the last pick sent. Only the last save's failure rolls back, to what the server holds (#944). |
| A drag is cancelled | Nothing re-packs; the layout is what it was before the pick-up (§3.9). |
| C drops to 3 or below (iPad rotates to portrait) | Every box is Auto (#921); a full pack. Rotating back applies the settings again. |
| A box crosses 280px wide | Its header goes to one or two lines (D-16): a structural change, a full pack. |
| A keyboard drag past the first or last place | It stays at the first or last place; the announcement repeats the position. |
| Uptime display on (Large) | Rows with an uptime line are taller; the real heights are read, and tops are fixed before paint (§3.5 step 2). |
| A font loads late | A height-only change: tops only. No one acted on a box, so the page doesn't scroll to hold one in place. |
| An empty dashboard | No boxes, no packing. The empty states show as today. |
| A width exactly at a threshold | `floor` decides; the same width always gives the same C. |
| Print | Out of scope; the page prints the packed layout as it is on screen. |
| Rolled back to 18.17.0, then forward | §5.6. |
| Phone rotates to landscape (over 640px) | Packed with C for that width; back to the stack when it rotates back. |

## 9. Dependencies and infrastructure

- **UX:** `specs/ux/box-layout-fill-ux.md` (APPROVED with this version). It draws the menu (#925, #926), the header in both modes and below 280px (#922, #923), and the arrange cues (#924), from Kare's renders in `docs/design/assets/box-layout-fill/`.
- **Plan:** `docs/plans/box-layout-fill-plan.md`. Order: API and migration first (they work with today's web app), then the packer with its unit tests, then the grid, the header, the menu, the arrange cues, the gates.
- SPEC-dashboard-empty-loading (skeleton, AC-002, AC-003), SPEC-group-header-collapse (folding), SPEC-favorites-recents (the Favorites box), SPEC-edit-mode-controls (the menu, the toolbar, AC-007), SPEC-health-triage (the locate ring, "Show only these"), v28 (drag), SPEC-backup-import.

| Category | Requirement |
|----------|-------------|
| Environment variables | N/A |
| Registry images | N/A |
| Cloud quotas | N/A |
| Network reachability | N/A |
| CI status | Browser gate, e2e and Go integration tests green |
| External secrets | N/A |
| Database migrations | `0027_tiles_across` (up and down, §5.2) |

**Verification before implementation:** re-read §2's claims against `main` before the plan; re-run the §2.1 measurement if any tile CSS changed.

## 10. Superseded and changed specs

### 10.1 Specs

| Spec | What changes |
|---|---|
| `SPEC-app-grid.md` §10.4 | The 12-column span model is superseded on layout. Spans stay in the database for rollback only. Amendment A1's fixed tile track and AC-001-A1 (a tile is the same width in every box) are superseded: tiles fill their box (within about 32px of each other across boxes, §3.1). |
| `SPEC-pane-fill-reflow.md` | R1 (the grid fills the frame) stays. **R2** (tiles never stretch) is reversed. **R3** (weighted grow, content-max cap) and **R4** (lone box 100%) are superseded by §3.2: the app-count cap survives as "never wider than its apps", and Auto fills the row as R4 did. AC-G1 (phone) stays. AC-G2 (≤1024 unchanged) and AC-G3 (the width selector) are superseded. `contentMaxPx` and `rowFillCounts` are deleted. |
| `SPEC-ultrawide-fluid-frame.md` | The frame is unchanged. R6 and AC-R6-1 (centre a row of capped boxes at 1671px and up) are retired: the packed layout starts at the left edge. |
| `SPEC-tile-density.md` | Compact is no longer a fixed 236px tile: at least 208px, filling its box. Large is no longer a fixed 190px tile: at least 176px. AC-DEN-007 (List is one column) stays (Q5 = A). AC-DEN-013 (Large unchanged) now means the tile's look, not its width. |
| `SPEC-edit-mode-controls.md` | AC-003, AC-005 and the copy in §6.2: the Width group (Quarter, Third, Half, Full) becomes Tiles across (Auto, 1–6), with new announcements. AC-007 gains the two-line header below 280px (AC-030 here). The header row is arrange height in both modes (AC-062). TC-004 changes. |
| `ux/edit-mode-controls-ux.md` | §2's menu drawing and the "Width in the menu" note are superseded by `ux/box-layout-fill-ux.md`. |
| `SPEC-favorites-recents.md` OQ-4 | "Half the row as a floor" becomes Auto. |
| `SPEC-dashboard-empty-loading.md` | The cache is version 2 (§5.8); the fallback shape is three Auto boxes. AC-002 and AC-003 are unchanged in what they ask. |
| `SPEC-group-header-collapse.md` | Folding a box moves the boxes under it up, in its columns (it no longer leaves a row as tall as before). |
| `SPEC-backup-import.md` | A section is `{name, gridWidth, tilesAcross}` (§5.7). |
| `archive/SPEC-category-pane-width-layout.md` | Already superseded. Its `PANE_MIN = 176px` happens to match the Large minimum here; nothing else of it returns. |
| `large-monitor-grid.md` | Its goal (columns grow with the screen) holds, in a new form. No change needed. |

### 10.2 Browser gates that change

| Gate | Why |
|---|---|
| `app-grid-pane-fill.spec.ts` | Asserts R3/R4 (grow, lone box 100%, span floors). Retired; its frame checks (R1) move to `box-layout-fill.spec.ts`. |
| `app-grid-fixed-tiles.spec.ts` | Asserts 190px tiles, two width-3 boxes two-up, wrapping at 1280. Rewritten for filled tiles and columns. |
| `app-grid-skeleton.spec.ts` | Cache fixtures use `span`; the fallback shape changes. No-shift assertions stay. |
| `app-grid-skeleton-first-paint-773.spec.ts` | Fixture spans become settings; the first-frame assertion stays and is the model for AC-019. |
| `favorites-box.spec.ts` | "half the row as its floor at 1440" becomes "top left, Auto". |
| `app-grid-group-header-718.spec.ts` | "neighbours stay put" after a fold becomes AC-022's rule. |
| `edit-mode-controls.spec.ts`, `edit-mode-controls-shots.spec.ts` | Width radios (`width-btn-*`, "Half") become Tiles across (`across-btn-*`). |
| `app-grid-rearrange.spec.ts` | Box drag: frozen layout, list-order keyboard moves. |
| `tile-density.spec.ts` | Compact 236px assertions, and the density switch re-packing. |
| `header-zindex.spec.ts`, `mockApi.ts` | Fixture comments and `gridWidth` defaults. `makeBoxes` takes a setting. |
| `kid-board-ipad.spec.ts`, `health-triage.spec.ts` | Gain the oracle check (AC-028, AC-029). |

Unit and source tests that change: `src/grid/appGridLayout.test.ts`, `src/grid/AppGrid.test.tsx`, the shape-cache tests, `tests/infra/ultrawide-frame.test.ts` (R6 retired).

## 11. Non-goals

- Changing the phone layout.
- Animating boxes to their new places.
- Letting a box move into a hole under another box (the rule is a skyline, §3.3).
- Per-user box widths. The setting stays the household's, set by admins.
- Free-form placement (drag a box to any spot). The list order still decides.
- Changing tile heights, the tile's look, or the density switch.
- Dropping `grid_width` before 19.0.0.
- CSS masonry. It can replace the JS placement later if it reaches every browser homepad supports and can express §3.2.

## 12. Open questions for Caleb

| # | Question | Recommended | Alternatives |
|---|---|---|---|
**Answered by Caleb, 2026-12-08: every question as recommended, with Kare's amendments.** The answers are folded into §3 and §4; this table is the record.

| # | Question | Answer | Where it lands |
|---|---|---|---|
| Q1 | The `⋯` menu's width setting | **A: "Tiles across": Auto, 1–6, a maximum; Auto is the default.** The menu is a vertical list of seven items with labels "Auto", "1 tile" … "6 tiles" (#926), and says when the box shows fewer (#925). | D-3, §6.1, AC-040, AC-065 |
| Q2 | Auto for a box with many apps | **A + #927: as many across as the screen fits, up to the app count, balanced**: the fewest columns giving the same row count (17 apps at C = 7 → 6/6/5). | D-4, §3.2, AC-009 |
| Q3 | How existing widths carry over | **A + #921: map them (Quarter → 2, Third → 3, Half → 4, Full → Auto), and the setting applies only from C ≥ 4**; at C ≤ 3 every box is Auto. The mapping does not keep every box as wide as today: see §5.2, "What this does not promise". | D-3, §3.2, §5.2, AC-060 |
| Q4 | How narrow a box may get | **A: only to sit strictly higher, within `max(4, rows at W)` rows.** | D-5, §3.2, AC-011 |
| Q5 | List view | **A: one column of rows per box; the setting doesn't apply.** | D-13, AC-045 |
| Q6 | Arranging | **A + #924: packed and frozen while dragging**, with list-position numerals, a target outline for every input, and a "Move to position N of M" caption. With #922, entering arrange mode moves nothing. | §3.9, §3.14, AC-031, AC-032, AC-062–AC-064 |

### 12.1 Kare's design review (#920, issues #921–#928)

| Issue | Severity | Finding | Where it's folded in |
|---|---|---|---|
| #921 | major | iPad portrait (C = 3) leaves a 1,660px one-column hole under the mapping | D-3, §3.2 (effective setting), §3.3 (768 example), AC-060, TC-016 |
| #922 | major | Arrange mode grows headers 24 → 32px; packed boxes shift unevenly; AC-031 couldn't pass | D-15, §3.14, §3.9, AC-031 (amended), AC-062, TC-017; §3.3 heights now use the 32px header |
| #923 | major | A one-column box shows 10–21px of title in arrange mode | D-16, §3.14, AC-030 (amended), TC-018 |
| #924 | major | A packed, frozen drag doesn't show where a box will land; no keyboard target | D-17, §3.9, AC-032 (amended), AC-063, AC-064, TC-008, TC-009 |
| #925 | minor | The menu says "4 tiles" while the box shows 2 | §6.1, §6.2, AC-065, TC-019 |
| #926 | minor | Menu layout: vertical list, visible "N tiles" labels, 36/44px items | §6.1, §6.2, AC-040 (amended) |
| #927 | advisory | Auto leaves a short last row | D-4, §3.2, AC-009 (amended) |
| #928 | advisory | Tile widths differ by box width (202–229px at 1920); near-miss alignment | D-18, §3.1 (accepted; no AC) |

### 12.2 Code-review findings on the 0.1.0 draft (#920)

| Finding | Fixed in |
|---|---|
| Inserts that name neither width column read back as 4, not Auto (the demo seed) | §5.3, §5.4, AC-066 |
| The mapping narrows Half and Third boxes on wide screens and boxes that grew past their floor | §5.2 "What this does not promise", Q3 |
| TC-008's announcement counted Favorites | §3.9, TC-008 ("position 1 of 5") |
| D-5 and §3.2 disagreed on the row rule | D-5, AC-011 |
| AC-057 capped growth below the point where its own raise could apply | §3.12, AC-057 |
| An empty box could narrow to one column | §3.2 (F = W), AC-012 |
| A tops-only settle could break the oracle when the model was wrong | §3.5 step 2 (full re-pack before first paint), AC-003 |
| AC-025's thresholds weren't thresholds | §3.1, AC-025 |
| 3840 also loses a Large tile | §3.1 |
| "Lower top" could be read backwards | §3.3 |
| "Rows fill exactly" overstated | §3.13 |
| Split deploy loses 1 vs 2 and 5–6 vs Auto | §5.5 |
| Collapsed boxes: which height decides narrowing | §3.2, AC-013 |

### 12.3 Build review follow-ups (#944, 18.18.3)

From the code reviews of #930 and #939. Each one is fixed, or decided here.

| Finding | What was done |
|---|---|
| The ResizeObserver wrote `--grid-h` on the grid it observes ("ResizeObserver loop" errors) | Fixed: the height is bottom padding over a 0-tall content box (§3.11). Gate: no such error through a rename row, a delete confirm and three resizes. A height change that also brings a classic scrollbar can still log the notice; the columns are right in that frame (§3.11). |
| Every drag, a cancelled one too, ended with a forced full pack that ignored the scrollbar flip | Fixed (§3.9). Gate: a cancel packs nothing; a drop packs. |
| A second drop within 2 s didn't restart the ring | Fixed (§3.9). Gate: the animation's time starts over. |
| Mismatched box elements left the old layout on screen | Fixed: the plain stack (§3.11). |
| The Tiles across save bookkeeping had five fields per box | Simplified to three: one save per box at a time (§8). |
| An older save that succeeded after a newer one was ignored, even when the server applied it last | Can't happen now: saves to one box are serialised, so the server ends on the last pick sent (§8). Unit tests. |
| The width was read on every render | Fixed: a commit with the same boxes, settings and elements reads no layout (§3.11). |
| `ParseAcross` accepted `3.0` | Fixed: it decodes into an int (AC-047). The backup restore shares it, so a hand-edited `3.0` there is an invalid item (AC-054); homepad's own exports write integers. Noted in the changelog's upgrade line. |
| The "integer 0–6" check was duplicated in `gridShapeCache` | Fixed: one `isAcross` in `appGridLayout.ts`. |
| The box ring and the tile ring used separate timers; the box ring's wasn't cleared on unmount | Fixed: one helper; a tile's ring is one at a time, each moved box keeps its own, and every timer is cleared on unmount (§3.9). |
| The drag picture copies the header markup | Kept as a hand-built picture: the real header holds controls, ids and test ids the picture must not have. Its chips come from the header's own `BoxStatusMeta` (with no test ids or screen-reader text), and it uses the same classes; the gate measures its header against the real one (height; grip, numeral, title and count offsets), so drift is caught. |
| The category list was filtered twice for each drag | Fixed: once per render. |
| §8 "menu closes when the column count changes" wasn't handled | Fixed (§8). |
| No dedicated checks for AC-017, 027–029, 035, 039 and 059 | Added (§4). AC-039 found a real gap: only Favorites was labelled; every box is now a region named by its title. AC-059's mid-drag checkpoint leaves out the lifted box's own place, drawn at 40% by design (§3.9, #924): a placeholder, under WCAG 1.4.3's exception for inactive components. The caption and every other box are checked. |
| The drag picture compensated only for window scroll | Fixed (§3.9): the scroll offsets of the page and every scrolling box around the grid, recorded at the start and read once per scroll event (never per pointer move, and never the box's rect, so a re-layout isn't taken for a scroll). Gate: the grid's section made the scroller. |
| Use dnd-kit's `DragOverlay` instead of the hand-built layer | Not taken. It was measured at +1.5 kB in the entry (`bundle-budget.test.ts`), and it would still need the clipping layer (AC-067) and the scroll handling above. The hand-built layer meets AC-067 and is gated. |
| Whether `⋯` overlaps row 2 on a fine pointer was not measured | Measured: it touches row 2 (0px) on a fine pointer and leaves 2px on a coarse one; never overlaps. Now asserted at every step of the AC-030 sweep. |
| Numerals of 100 or more weren't covered | Gated: a 101-box board (AC-030). |
| TC-019 pointed to the wrong test file | Fixed. |
| The no-layout-shift gate measured four widths | Extended to a 660–2000px sweep (AC-019). |
| Rollback: an 18.17.0 save of the same span keeps 18.18.0's `tiles_across` | Kept, with the reason (§5.6). |

## 13. Revision history

| Date | Version | Author | Changes |
|------|---------|--------|---------|
| 2026-12-08 | 0.1.0 | Claude | First draft for M15 from Caleb's 2026-12-08 calls: skyline packing, narrowing, tiles that fill. Checked against `42148e6`. Minimum tiles measured (Large 176, Compact 208, List 320). Migration `0027` with a new column; rollback without a down migration. 59 ACs, 15 test cases, six questions for Caleb. |
| 2026-12-08 | 1.0.0 | Claude | APPROVED. Caleb's answers (Q1–Q6 = A) and Kare's review folded in: the setting applies from C ≥ 4 (#921), arrange-height header in both modes (#922), two-line header below 280px (#923), arrange cues (#924), the fewer-shown line (#925), the vertical menu (#926), balanced Auto (#927), the tile-width near-miss accepted (#928). The 0.1.0 code-review findings fixed (§12.2). §3.3 heights now use the 32px header. The down migration deletes its own `schema_migrations` row. New: D-15–D-18, §3.14, AC-060–AC-066, TC-016–TC-019. 66 ACs, 19 test cases. |
| 2026-12-09 | 1.0.1 | Claude | Kare's re-check of the build (PR #930): the narrow header's numeral moves to row 2 under the grip, and row 2 runs under `⋯` (#935; §3.14's 109–120px was measured at 1440 and 768 only, so AC-030 now names the 96px coarse / 104px fine floor at every width and a 660–2000px sweep). The more-shown line gets its own copy (#936; AC-065, §6.1, §6.2, TC-019). The drag overlay is drawn in a fixed, clipping layer (#937; new AC-067). 67 ACs. |
| 2026-12-09 | 1.0.1 | Claude | M15 close (#942): Kare's design co-sign of 1.0.0 recorded in §14 from her re-check on PR #930. Her PR #938 conflicted with the 1.0.1 edits, so it is superseded. No spec content changed. |
| 2026-12-19 | 1.0.2 | Claude | 18.18.3: the build's review follow-ups (#944), each fixed or decided in §12.3. Every box is now a region named by its title (AC-039). New checks for AC-017, AC-027, AC-028, AC-029, AC-035, AC-039 and AC-059; AC-019 and AC-030 sweep wider. §3.9, §3.11, §5.6, §8 and TC-019 updated. No designed behaviour changed. |

## 14. Sign-off

| Role | Who | Status |
|---|---|---|
| Product (owner) | Caleb | Approved 2026-12-08 (Q1–Q6 = A, with Kare's amendments) |
| Design | Kare | **Design GO, 2026-12-09.** Re-checked 1.0.0: #921–#928 are folded in correctly (D-3/D-4/D-15–D-18, §3.2, §3.3, §3.9, §3.14, §6.1–§6.2, AC-009/030/031/032/040/060/062–065). Both changes from her renders are accepted: numerals count categories only, so they match the announcements, and "Only you see this" sits in the Favorites header row. One amendment came from the built UI (PR #930 re-check, #935): §3.14's single-row layout could not meet AC-030's 96px at the narrowest box; fixed in #939 (1.0.1). The 1.0.1 changes (#935, #936 and #937, with AC-067) are the fixes Kare asked for in that same re-check, built as she specified in #939. Source: her design re-check comment on PR #930, 2026-12-09. |
