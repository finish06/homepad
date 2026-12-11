# Milestone: M15 — Box layout that fills the gaps

**Target Maturity:** GA (maintain)
**Status:** COMPLETE
**Horizon:** DONE
**Started:** 2026-12-08
**Completed:** 2026-12-09 (18.18.0 in production)
**Created:** 2026-12-08, on Caleb's call. He approved three layout changes, to be specced together as one spec ("100%. This is important").

## Goal

Stop wasting the dashboard's space. Boxes pack into the gaps that tall boxes leave, a box can get narrower when that puts it higher, and tiles stretch to fill their box. Ships as 18.18.0.

## Success Criteria

- [x] Each box, in list order, sits at the highest place its width fits (leftmost on a tie). Rows no longer force equal heights. The order in settings is unchanged
- [x] A box gets narrower only when that puts it higher, and never wider than its setting
- [x] Tiles fill their box's width in every density, with no strip of empty card beside them, and never go below the measured minimum
- [x] The width setting is settled with Caleb ("Tiles across: Auto, 1–6", a maximum; Q1–Q6 = A, 2026-12-08)
- [x] Existing widths carry over by a migration that a rollback to 18.17.0 survives
- [x] No layout shift after the first paint, with classic scrollbars, at laptop and wide-screen sizes: AC-019 measures 768, 1024, 1280, 1440, 1920 and 2560. Below 640px the phone layout is CSS only and unchanged (next criterion). A continuous width sweep and a phone width for the shift check are a follow-up, #944
- [x] Keyboard and screen-reader order stays list order; focus is never hidden
- [x] The phone layout is unchanged
- [x] An approved spec (1.0.0, with Kare's #921–#928) and approved UX (`specs/ux/box-layout-fill-ux.md`) before code
- [x] Kare's design co-sign of 1.0.0 (2026-12-09, her verdict on #930; recorded in spec §14)
- [x] Arranging moves nothing, and a box drag shows its target for mouse, touch and keyboard (#922, #924). The separate grip-over-icon overlap in Compact and List predates M15 and is #943
- [x] Real-browser gate tests measure the built app, light and dark; the entry JS stays in its budget or the raise is measured and explained
- [x] 18.18.0 is in production (2026-12-09 16:05Z)

## Appetite

Medium to large. One spec covers web and API. About two cycles: answers and UX first, then the API and migration, then the packer and the grid.

## Features

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Box layout fill: packing, narrowing, tiles that fill, "Tiles across" ([`SPEC-box-layout-fill.md`](../../specs/SPEC-box-layout-fill.md)) | Caleb, 2026-12-08 | DONE | Built in #930, fixes in #939; in production in 18.18.0 (2026-12-09; plan [`box-layout-fill-plan.md`](../plans/box-layout-fill-plan.md)) | 1 |

## Dependencies

- SPEC-edit-mode-controls (18.17.0): the `⋯` menu and the toolbar that this changes.
- SPEC-dashboard-empty-loading: the skeleton and its cache, which move to a new version.
- SPEC-app-grid §10.4 and SPEC-pane-fill-reflow R2–R4: superseded by this spec.

## Risks

- **This reverses §10.4's move to spans.** The spec puts the tile count in a new column and keeps `grid_width` in step, so the meaning of an existing column doesn't change a third time.
- **Bundle.** Entry JS has about 1.1 kB of headroom. The packer must be in the entry (a lazy chunk would paint unpacked first). It is paid for by deleting the old row code; a raise may still be needed.
- **First paint.** A JS layout must not bring back the #773 jump. The spec settles the layout before the browser paints.
- **Arranging.** Drop targets in a packed layout could move under the pointer. The spec freezes the layout while dragging (Q6), shows list positions and the target (#924), and keeps the header at arrange height in both modes (#922).
- **iPad portrait.** The width mapping left a one-column hole at 3 columns; the setting now applies only from 4 columns (#921).

## Decisions

- 2026-12-08, Caleb: Q1–Q6 = A as recommended, with Kare's amendments #921–#928. Recorded in `specs/DECISIONS.md` and spec §12.

## Production

- **2026-12-09: M15 COMPLETE.** 18.18.0 (#930, #939; release #941, `09c8076`) is in production since 16:05Z (homelab c2d17718). Migration 0027 applied. A dump was taken before the roll. Rollback is the 18.17.0 pins `07e45eb-beta` (0027's column can stay). Follow-ups: #943 (grip overlaps the icon corner in Compact and List, carried from M12) and #944 (non-blocking review notes from #930/#939 and the width-sweep gate).
