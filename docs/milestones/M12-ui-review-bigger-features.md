# Milestone: M12 — UI review, bigger features (edit-mode controls)

**Target Maturity:** GA (maintain)
**Status:** COMPLETE
**Horizon:** DONE
**Started:** 2026-12-07
**Completed:** 2026-12-08 (18.17.0 in production)
**Created:** 2026-12-02. Caleb moved the last four open issues from the 2026-11-24 UI review here and closed them, so the issue list could reach zero. This file now holds the ideas.

## Goal

The larger ideas from the 2026-11-24 UI review: more detail behind a tile's status, a command palette that can do more than search, simpler edit-mode controls, and four product directions. None of them is ready to build. Each needs a spec, and the UI ones need a UX sign-off, before any code.

## Success Criteria

- [x] Each item below gets a decision from Caleb: build, defer or decline (2026-12-07: build #723, decline the rest)
- [x] Each item approved for building gets a spec (`/add:spec`) and an approved UX artifact (`/add:ux`) before implementation (SPEC-edit-mode-controls and its UX artifact, both approved 2026-12-07)
- [x] Each built item ships with a real-browser gate (`tests/browser-gate/edit-mode-controls.spec.ts`, #915)

## Appetite

Large. Most items are a cycle or more each. Plan them one at a time, not as one batch.

**2026-12-05:** #719 and #721 moved to M14 (Caleb).

**2026-12-07 — Caleb's calls.** M12 is now active and its scope is #723 only. Spec it first (`specs/SPEC-edit-mode-controls.md`), then UX, then build. The four #726 ideas are declined:

- Incident focus mode: Health's "Show only these" (18.10.0) already shows only the affected apps.
- Latency and uptime trends: the status panel (18.16.0) shows uptime over 24 h, 7 d and 30 d and the last 20 checks.
- Saved views: declined. Favorites (18.13.0) covers the main need.
- Live status updates: declined. Polling every 60 s is enough for a home dashboard.

## Features

### Feature Detail

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Edit-mode controls: Rename/Delete in an overflow menu, a sticky "Editing · Done" toolbar, and one SVG icon set replacing the text glyphs (⠿ ✎ ★ ✕ ▢) | #723 | DONE | Built in #915; in production in 18.17.0 (2026-12-08) | — |
| Saved views (Home / Ops / Media as personal overlays) | #726 §1 | IDEA | DECLINED 2026-12-07 | — |
| Incident focus mode (show only affected groups during an outage) | #726 §2 | IDEA | DECLINED 2026-12-07 (Show only these covers it) | — |
| Latency and uptime trends (24h/7d/30d) | #726 §3 | IDEA | DECLINED 2026-12-07 (shipped in 18.16.0 status panel) | — |
| Live status updates (SSE/WebSocket instead of polling every 60s) | #726 §4 | IDEA | DECLINED 2026-12-07 | — |

The issue texts (motivation, file references, acceptance criteria) stay readable on the closed issues #719, #721, #723 and #726.

## Dependencies

- `/add:spec` and `/add:ux` first, for every item.
- #719 and #726 §3 should be decided together, since both show check history.
- M5 (non-admin arrange) touches the same edit-mode surface as #723.

## Risks

- Scope creep: #726 is four separate multi-cycle bets. Decide each one on its own.

**2026-12-08: M12 COMPLETE.** 18.17.0 (#915, release #916, `07e45eb`) is in production (homelab 3047949d). Rollback is f3c94e7-beta (homelab fca0cd6e). Carried: the drag grip overlaps the icon corner in Compact and List views. This bug predates M12 and was not fixed in #915.
