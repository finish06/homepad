# Milestone: M12 — UI review, bigger features

**Target Maturity:** GA (maintain)
**Status:** NOT_STARTED
**Horizon:** LATER
**Started:** TBD
**Completed:** TBD
**Created:** 2026-12-02. Caleb moved the last four open issues from the 2026-11-24 UI review here and closed them, so the issue list could reach zero. This file now holds the ideas.

## Goal

The larger ideas from the 2026-11-24 UI review: more detail behind a tile's status, a command palette that can do more than search, simpler edit-mode controls, and four product directions. None of them is ready to build. Each needs a spec, and the UI ones need a UX sign-off, before any code.

## Success Criteria

- [ ] Each item below gets a decision from Caleb: build, defer or decline
- [ ] Each item approved for building gets a spec (`/add:spec`) and an approved UX artifact (`/add:ux`) before implementation
- [ ] Each built item ships with a real-browser gate

## Appetite

Large. Most items are a cycle or more each. Plan them one at a time, not as one batch.

## Features

### Feature Detail

| Feature | From | Position | Status | Cycle |
|---------|------|----------|--------|-------|
| Per-tile status drill-down: a popover from the status pip with a sparkline of recent checks, 24h/7d/30d uptime, latency and last check. Fixes the `specs/uptime-sparkline.md` "Shipped" drift (#477's focus criterion was never met) | #719 | SHAPED | Data already fetched; needs spec + UX | — |
| Command palette: actions (Add apps, Edit dashboard, Refresh status…), jump to a group, filters (`status:down`, `group:`, `is:favorite`), `>` for commands only, Recent | #721 | SHAPED | Needs spec + UX | — |
| Edit-mode controls: Rename/Delete in an overflow menu, a sticky "Editing · Done" toolbar, and one SVG icon set replacing the text glyphs (⠿ ✎ ★ ✕ ▢) | #723 | SHAPED | Needs spec + UX | — |
| Saved views (Home / Ops / Media as personal overlays) | #726 §1 | IDEA | Product decision first | — |
| Incident focus mode (show only affected groups during an outage) | #726 §2 | IDEA | Product decision first; overlaps the health triage | — |
| Latency and uptime trends (24h/7d/30d) | #726 §3 | IDEA | Product decision first; overlaps #719 | — |
| Live status updates (SSE/WebSocket instead of polling every 60s) | #726 §4 | IDEA | Product decision first; backend effort | — |

The issue texts (motivation, file references, acceptance criteria) stay readable on the closed issues #719, #721, #723 and #726.

## Dependencies

- `/add:spec` and `/add:ux` first, for every item.
- #719 and #726 §3 should be decided together, since both show check history.
- M5 (non-admin arrange) touches the same edit-mode surface as #723.

## Risks

- Scope creep: #726 is four separate multi-cycle bets. Decide each one on its own.
