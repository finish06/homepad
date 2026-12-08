# Implementation Plan: Box layout fill (M15)

**Spec:** [`specs/SPEC-box-layout-fill.md`](../../specs/SPEC-box-layout-fill.md) 1.0.0 (APPROVED 2026-12-08, Q1–Q6 = A, Kare's #921–#928 folded in)
**UX:** [`specs/ux/box-layout-fill-ux.md`](../../specs/ux/box-layout-fill-ux.md) (APPROVED 2026-12-08). Renders: `docs/design/assets/box-layout-fill/`
**Created:** 2026-12-08
**Team:** one build agent, in its own worktree (`../homepad-m15-build`, branch `feat/box-layout-fill`)
**Estimated effort:** 48h of task time + 15% contingency ≈ **55h, about 7 working days** for one agent
**Target:** 18.18.0 (minor: one additive migration, new API field, new layout). The feature PR doesn't bump the version or edit `CHANGELOG.md` / `src/changelog.json`; the release PR does.
**Maturity:** GA. All gates are blocking, strict TDD (RED before GREEN), 90% coverage on `src`.

---

## Overview

One PR, in four layers, each working on its own before the next lands:

1. **API and data:** migration `0027_tiles_across`, the two-column sync, `PATCH` / `POST` / `GET`, every insert naming both columns, backup and import. Works with the 18.17.0 web app.
2. **The packer:** pure functions in `src/grid/appGridLayout.ts` (column count, wanted and narrowest widths, `pack`, `settleTops`), replacing the span/flex-wrap code, which is deleted.
3. **The grid:** a layout hook (layout effect before first paint, ResizeObserver, tops-only updates, frozen while dragging), CSS placement from 641px, tiles that fill, the header (#922, #923), the skeleton cache v2.
4. **Arrange and the menu:** list-position numerals, the target outline, overlay and caption, list-order keyboard moves (#924); Tiles across with the fewer-shown line (#925, #926).

## Findings from reading the code (gitea/main `0b60e8b`, 18.17.0 + docs)

- **Row code to delete** (`src/grid/appGridLayout.ts`): `boxWidthPx`, `boxFloorCss`, `CSS_ROUND_OK`, `contentMaxPx`, `rowFillCounts`, `spanRowCounts`; in `AppGrid.tsx` `boxFlexStyle`, the `loneById` map and the `lone` prop; in `index.css` the flex rules on `.app-grid` / `.app-grid-box` and the ≥1671px `justify-content: center` (ultrawide R6). `clampWidth` and `SPANS` stay for the 18.17.0-API path (§5.5).
- **Tile track:** `.app-grid-tools` is `repeat(auto-fill, 190px)` (Compact 236px, List one `1fr` column). It becomes `repeat(var(--w), minmax(0, 1fr))` from 641px.
- **Header:** `.app-grid-box-header` is a flex row with `.app-grid-box-meta` (grip, chevron, title, count, status) and the `⋯`. Grip and `⋯` are 44px with negative margins, giving a 32px row in arrange mode and 24px in view mode. The Favorites "Only you see this" is a `<p>` under the header.
- **Drag:** one `DndContext` for boxes with `rectSortingStrategy` and `sortableKeyboardCoordinates`; `onDragEnd` announces "{name} moved to position {pos} of {n}." counting categories only.
- **Inserts** that name neither width column: `CreateCategory` (`storage/categories.go:38`) and the demo seed (`storage/seed_demo.go:123`). The transfer import names `grid_width` only (`storage/transfer.go:399`).
- **Migration runner** records each up in `schema_migrations(name)`; downs are never run.
- **Budget:** entry JS 150,893 B gzip of 152,000 B (`tests/infra/bundle-budget.test.ts`).

## Acceptance criteria analysis

| AC group | Tasks | Complexity | Notes |
|---|---|---|---|
| AC-046–AC-054, AC-066 (API, data) | TASK-001–006 | Medium | Go, additive; rollback test runs 18.17.0's statements |
| AC-001–AC-013, AC-060 (packing) | TASK-007–009 | Medium | Pure functions first, property test |
| AC-014–AC-025 (fill, first paint, calm) | TASK-010–013 | **Complex** | Layout effect before paint, scrollbar flip, tops-only |
| AC-026–AC-030, AC-062 (special boxes, header) | TASK-014 | Medium | Container query; Favorites line into the header |
| AC-031–AC-039, AC-063, AC-064 (arrange, order) | TASK-015–016 | **Complex** | Frozen strategy, list-order keyboard getter, overlay |
| AC-040–AC-045, AC-065 (menu) | TASK-017 | Simple | Lazy chunk |
| AC-055 (skeleton cache v2) | TASK-012 | Simple | |
| AC-056–AC-059 (gates, budget) | TASK-018–020 | Medium | New gate; retired gates rewritten |

## Phase 1: RED, the failing tests first (10h)

| Task | Test (file → name) | AC | Effort |
|---|---|---|---|
| TASK-001 | `api/internal/storage/migration_0027_test.go`: spans map 3→2, 4→3, 6→4, 12→0; second run no-op; down drops the column and its `schema_migrations` row; boot again re-adds it | AC-050 | 1.5h |
| TASK-002 | `api/internal/api/tiles_across_test.go`: GET returns both; PATCH 0–6, junk → 400; `gridWidth`-only PATCH still works and syncs; both → `tilesAcross` wins; POST is 0/12; 18.17.0's statements on a migrated DB, then forward reads them (grid_width wins on disagreement) | AC-046–AC-049, AC-051 | 2h |
| TASK-003 | `api/internal/storage/category_inserts_test.go`: every `INSERT INTO categories` outside tests names both columns; a demo-seeded box reads as Auto | AC-066 | 0.5h |
| TASK-004 | `api/internal/transfer` tests: export writes `tilesAcross`; import with and without; invalid skips; preview names the change; homepage import is Auto | AC-054 | 1.5h |
| TASK-007 | `src/grid/appGridLayout.test.ts`: `columnCount`, `effectiveAcross` (C ≤ 3 → Auto), `wantedAcross` (balanced Auto), `narrowest`, `pack` (the §3.3 table at C = 7, 4, 3), `settleTops`, a property test (same output twice, no overlap, each box rests on a column bottom); `clampAcross`, `acrossOf`, `spanOf`, `acrossOfSpan` | AC-001, AC-003, AC-005, AC-008–AC-013, AC-052, AC-060 | 2.5h |
| TASK-010a | `src/grid/AppGrid.test.tsx` and friends: grid exposes `data-columns`; boxes get `--x/--w/--top`; saving sends `{tilesAcross, gridWidth}`; numerals only in arrange mode; Favorites "Only you see this" in the header | AC-053, AC-062, AC-063 | 1h |
| TASK-017a | `src/grid/box-menu.test.tsx`: seven radio items, labels, the fewer-shown line, the List line | AC-040, AC-045, AC-065 | 0.5h |
| TASK-018a | `tests/browser-gate/box-layout-fill.spec.ts`: failing skeleton of every Phase 4 test | — | 0.5h |

## Phase 2: GREEN, API and data (6h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-005 | `api/migrations/0027_tiles_across.{up,down}.sql` (spec §5.2). | 0.5h | TASK-001 |
| TASK-006 | `storage/categories.go`: SELECTs and RETURNINGs read `tiles_across`; `CreateCategory` inserts 0/12; new `SetCategoryTilesAcross` writes both; `SetCategoryWidth` writes the span and its mapping. A `widthmap` helper (span ↔ across, the in-step read rule). `seed_demo.go` and `transfer.go` name both. `api/categories.go`: `tilesAcross` on the view and in PATCH. `transfer/backup.go`, `plan.go`: the optional field. | 5.5h | TASK-002–005 |

## Phase 3: GREEN, the packer and the grid (21h)

| Task | Description | Effort | Depends on |
|---|---|---|---|
| TASK-008 | `appGridLayout.ts`: `MIN_TILE`, `columnCount`, `effectiveAcross`, `wantedAcross`, `narrowest`, `pack`, `settleTops`, `clampAcross`, `acrossOf`, `spanOf`. Delete the row code (above). `Box.width` becomes `Box.across`. | 3h | TASK-007 |
| TASK-009 | `src/api.ts`: `Category.tilesAcross?`; `saveTilesAcross(id, n)` sends both fields. | 0.5h | TASK-008 |
| TASK-010 | `src/grid/useBoxPack.ts` (entry): reads the grid width, works out C, models heights from each box's chrome and tile heights, packs and writes `--x/--w/--top` and the grid's `--grid-h` / `data-columns` **in a layout effect** (before paint); re-measures and re-packs before paint (§3.5); a ResizeObserver re-packs only when C changes or a box crosses 280px; tops-only after a height change; nothing while a box is dragged; anchoring of the box acted on. | 6h | TASK-008 |
| TASK-011 | `index.css`: from 641px the grid is `position: relative; height: var(--grid-h)`, boxes are absolute at `--x/--w/--top`; tiles `repeat(var(--w), minmax(0, 1fr))`; ≤ 640px the phone stack as today; before the first pack a plain stack. Delete the flex rules and the ultrawide centring. | 3h | TASK-010 |
| TASK-012 | Skeleton (`GridSkeleton`) packs with the same hook from the cached shape; `gridShapeCache.ts` version 2 (`across`), v1 converted; fallback three Auto boxes. | 2h | TASK-010 |
| TASK-013 | Width change → `changeAcross` (optimistic, rollback, announcements §6.2). | 1h | TASK-009 |
| TASK-014 | Header (#922, #923): header row min-height 32 / 44 coarse in both modes; the box is a size container; below 280px the chips wrap to a second row at the title's x; Favorites' "Only you see this" in the header row in place of the status chip. | 3h | TASK-011 |
| TASK-015 | Arrange cues (#924): numerals; a no-shift sortable strategy; `DragOverlay` with a light copy of the box and the caption; dashed 40% origin; `--ring` outline on the `over` box; a list-order keyboard coordinate getter; per-step announcements; scroll into view and locate ring after a drop. | 2.5h | TASK-010 |

## Phase 4: The menu, gates and budget (9h)

| Task | Description | Effort |
|---|---|---|
| TASK-017 | `BoxMenu.tsx`: Tiles across (seven items, 36/44px), the fewer-shown line (`aria-describedby`), the List line. | 1h |
| TASK-018 | `tests/browser-gate/box-layout-fill.spec.ts` with the placement oracle: AC-001–AC-025, AC-030–AC-039, AC-060–AC-064, classic scrollbars, light and dark. | 4h |
| TASK-019 | The gates of spec §10.2: retire `app-grid-pane-fill.spec.ts`, rewrite `app-grid-fixed-tiles.spec.ts`, update skeleton, favorites, group-header, edit-mode-controls, rearrange, tile-density, kid-board, health-triage, `mockApi.ts`; unit and infra tests (`ultrawide-frame.test.ts`). Each changed expectation gets a line saying why. | 3h |
| TASK-020 | Build and measure the entry (`bundle-budget.test.ts`); raise the budget only with the measurement. | 1h |

## Phase 5: Verify (2h)

`npm run lint`, `npm run typecheck`, `npx vitest run --coverage`, `npm run test:gate`, `npm run test:e2e`, the visual capture, `go vet ./...`, `make test-db`. PR body: ACs covered, changed expectations, bundle numbers, anything not done.

## Effort summary

| Phase | Hours |
|---|---|
| 1 RED | 10 |
| 2 API | 6 |
| 3 Packer and grid | 21 |
| 4 Menu, gates, budget | 9 |
| 5 Verify | 2 |
| **Total** | **48h + 15% ≈ 55h (≈ 7 days, one agent)** |

Critical path: TASK-007 → 008 → 010 → 011 → 014 → 018. The API (Phase 2) is independent and lands first in the branch.

## Risks

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| A layout shift after first paint (#773 again) | Medium | High | Layout effect before paint; the AC-019 first-frame gate at six widths and two densities, classic scrollbars |
| The scrollbar flips C near a threshold | Medium | Medium | The smaller-C rule (§3.5 step 3), AC-020 |
| Many existing gates assert the old layout | High | Medium | TASK-019 rewrites them in the same PR, each with a reason |
| dnd-kit measures droppables after the overlay mounts and something moves | Medium | Medium | A strategy that returns no transform; AC-032 records rects at each step |
| Entry budget | Medium | Low | Measure; delete the old row code; raise with the measurement if needed (AC-057) |
| Tile heights stretched by the grid make the model read the row height, not the tile's | Medium | Medium | Read heights with `align-self: start` tiles or from the row's tallest child; the oracle with uptime on catches it |
