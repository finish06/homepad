# UX Design: Status history on a tile

**Spec:** [`specs/SPEC-tile-status-history.md`](../SPEC-tile-status-history.md)
**Status:** APPROVED
**Approved:** 2026-12-05 (Caleb, with Q1–Q4 = A)
**Iterations:** 1
**Mock:** [`docs/mocks/m14/status-history.html`](../../docs/mocks/m14/status-history.html) (phone 390, iPad 820, desktop 1440; light and dark; all five states)
**Maturity:** GA, so this covers every screen, every state, the three widths, and accessibility notes.

The wireframes follow Caleb's answers (spec §11, 2026-12-05): Q1 = A (the status is the button), Q2 = A (no panel for kids), Q3 = A (no "Open in Gatus"), Q4 = A (slow checks shown, with `durationMs` and `slow` from the API). Section 6 of the mock still shows the options that weren't chosen, for the record.

## Screens

### 1. The tile: where to press

Nothing on the tile changes size or place. The dashed box is the button; the rest of the tile is the link.

```
Large (150 × 120)              Compact (190 wide)                       List (one row)
┌┄┄┄┄┐────────────────┐        ┌──────────────────────────────┐        ┌───────────────────────────────────────────┐
┆ ✕  ┆            ★   │        │ ┌──┐ Sonarr                ★ │        │ ┌─┐ Grafana          ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐  ★ │
└┄┄┄┄┘   ┌────┐       │        │ │So│┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐ │        │ └─┘                  ┆ ?︎ Not monitored┆    │
│        │ So │       │        │ └──┘┆ ✕︎ Down · 6m           ┆ │        │                      └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘    │
│        └────┘       │        │     ┆ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯  ┆ │        └───────────────────────────────────────────┘
│        Sonarr       │        │     └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘ │
│  24h 97.2% · 7d 99% │        └──────────────────────────────┘
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯ │
└─────────────────────┘
```

- **Large:** the corner symbol. Hit area 44 × 44 on touch, anchored to the tile's top-left corner; it never reaches the icon or the name.
- **Compact and List:** the status line and the check strip. On a phone (Compact, two per row, 116px tall) that is the bottom third of the tile.
- **At rest** it looks exactly like 18.15.1. **Hover** (pointer that can hover): `--accent` fill on the button's own box. **Focus:** theme-base's `--ring` outline. **Open:** both, until the panel closes.
- **Arrange mode:** inert, drawn the same.
- **Kids:** no change at all.

### 2. The popover (iPad and desktop, ≥ 640px)

```
            ✕  ← the status that was pressed
            ◆
┌────────────────────────────────────────┐  340px wide (min(340px, 100vw − 32px))
│ [So] Sonarr                         ✕  │  56px  header: icon, name (heading), Close
├────────────────────────────────────────┤
│ ✕︎ Down                                 │  48px  status: symbol + word in tier colour
│ Down for 30 minutes                    │         detail (§6.2 of the spec)
│ ┌──────────┐ ┌──────────┐ ┌──────────┐ │  64px  uptime: three cells, fixed width
│ │24 hours  │ │7 days    │ │30 days   │ │
│ │97.2%     │ │99.1%     │ │99.6%     │ │
│ └──────────┘ └──────────┘ └──────────┘ │
│ Response time      Last check          │  48px
│ —                  13:39  1 min ago    │
│ Last 20 checks          12:04 → 13:39  │  36px  caption + 16px strip, newest right
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯                   │
│ ┌────────────────────────────────────┐ │  5 × 36px list, scrolls to all 20
│ │ 13:39  ✕︎ Failed                 —  │ │  newest first: time · result · response time
│ │ 13:34  ✕︎ Failed                 —  │ │
│ │ 13:29  ✕︎ Failed                 —  │ │
│ │ 13:24  ✕︎ Failed                 —  │ │
│ │ 13:19  ✕︎ Failed                 —  │ │
│ └────────────────────────────────────┘ │
│ [            Open app ↗             ]  │  60px  registry Button, primary
│ Updated 13:40                          │  28px  or "◷ Status may be out of date (…)"
└────────────────────────────────────────┘
```

- Anchored below the status; flips above when there's no room; shifts sideways at the edges; stays 8px inside the viewport. A portal, so no group or grid can clip it.
- Non-modal `role="dialog"`, named "Sonarr status". Focus goes to the title on open.

### 3. The sheet (phone, < 640px)

```
┌──────────────────────────────┐ 390
│ (page, dimmed)               │
│                              │
├──────────────────────────────┤ ← rounded top, max 85% of the height
│            ────              │
│ [So] Sonarr               ✕  │  52px, pinned; Close is 44 × 44
├──────────────────────────────┤
│ ✕︎ Down                       │
│ Down for 30 minutes          │
│ [24 hours][7 days][30 days]  │
│ Response time   Last check   │
│ Last 20 checks               │
│ ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▯▯▯▯▯▯         │
│ ┌──────────────────────────┐ │  rows 44px; the list area scrolls
│ │ 13:39 ✕︎ Failed        —  │ │
│ │ …                        │ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│ [        Open app ↗        ] │  pinned footer, 44px button
└──────────────────────────────┘
```

- Modal (focus trapped while open), the `FormDialog` pattern from Add app: one Base UI dialog restyled at 640px, so rotating an iPad doesn't remount it.
- Closes with Close, Escape (hardware keyboard), or a tap on the dimmed page.

### 4. Not monitored and Unknown

```
┌────────────────────────────────────────┐   ┌────────────────────────────────────────┐
│ [Gr] Grafana                        ✕  │   │ [Nc] Nextcloud                      ✕  │
├────────────────────────────────────────┤   ├────────────────────────────────────────┤
│ ?︎ Not monitored                        │   │ ?︎ Unknown                              │
│                                        │   │                                        │
│ homepad doesn't check this app, so     │   │ homepad has no result for this app yet.│
│ there's no history.                    │   │ That's normal for a few minutes after a│
│ To start checking it, add a Gatus key  │   │ check is added. If it lasts, Gatus may │
│ when you edit the app.   (admin)       │   │ not know this app's key.               │
│ An admin can turn on checks for it.    │   │                                        │
│                          (member)      │   │ (any checks it has are shown as usual) │
│ [            Open app ↗             ]  │   │ [            Open app ↗             ]  │
└────────────────────────────────────────┘   └────────────────────────────────────────┘
```

No empty uptime boxes, no empty strip.

## State Matrix

| State | Behaviour | Notes |
|---|---|---|
| Loading | No spinner. The panel opens on data already in memory. If the panel's chunk is still loading, the button keeps its pressed fill until it opens. | The chunk is prefetched when the browser is idle. |
| Empty: Not monitored | Copy only, role-specific hint, Open app. | AC-019 |
| Empty: Unknown | Copy, then any checks it has. | AC-020 |
| Empty: fewer than 20 checks | "4 checks so far"; the strip and list show only real checks; the list area keeps its height. | AC-015 |
| Error: status stale | Last line becomes "◷ Status may be out of date (last updated 16 min ago)". Same line, same height. | AC-014 |
| Error: chunk failed | The existing chunk-error card. | |
| Success: Online | "✓︎ Online", "Answered in 41 ms". | |
| Success: Slow | "▲︎ Slow", "Answered in 1.9 s. Slow means over 1 s." Slow checks are ▲ amber cells and "▲︎ Slow · 1.9 s" rows. | Q4 |
| Success: Down | "✕︎ Down", "Down for 30 minutes" / "Down for at least 1 hour". | Same helper as the tile and the Health chip. |
| Live update | In place, every section a fixed size; nothing announced. | Toasts already announce changes. |

## Flow

1. **Open.** Press (click, tap, Enter or Space) on the status → the popover (≥ 640px) or sheet (< 640px) opens → focus on its title.
2. **Read.** Tab: Close → check list (arrow keys scroll it) → Open app.
3. **Leave.**
   - Open app → the app opens with the tile's click action (new tab, same tab or overlay) → the panel closes.
   - Escape, Close, a press outside, or (popover only) Tab past Open app → the panel closes → focus returns to the status button (or moves on to the next tile when tabbing out).
4. **Another tile.** Pressing another tile's status closes the first panel and opens the second.
5. **Scroll.** The popover follows its tile; it closes when the tile leaves the view.

## Key Decisions

| Decision | Rationale | Alternatives considered |
|---|---|---|
| Bottom sheet below 640px, popover from 640px | A popover can't fit or avoid edges on a 390 phone and sits away from the thumb; the sheet is the Add app pattern people already know. A popover on iPad keeps the tile in view. | Sheet everywhere (loses the link to the tile on desktop); popover everywhere (clips on phones). |
| The status is the button (Q1, Caleb 2026-12-05) | Nothing new on the tile; people already read the status there. | A clock button on every tile (mock §6). Long-press (not discoverable; clashes with iOS link previews). |
| A text list of checks under the strip | The keyboard and screen-reader route to each check (#477) without 20 tab stops. | Focusable strip cells with a roving tabindex (harder to use, and a tooltip on each). |
| Fixed-height sections and list | Caleb's rule: nothing moves when status changes while the panel is open. | A list that grows (moves the footer). |
| Uptime cells drawn with a border, not a fill | In dark mode `--muted` equals `--popover`, so a filled cell would disappear. | `--muted` fill (fine in light only). |
| No "Open in Gatus" (Q3, Caleb 2026-12-05) | Gatus never reaches the browser (v1 A11, PRD). | An admin-set status page link (mock §6). |
| Kids get nothing new (Q2, Caleb 2026-12-05) | Kids get no troubleshooting surfaces. | A words-only kid panel (mock §6). |
| Panel ignores "Show uptime display" | The setting is about tile clutter; the panel is asked for. | Hide history in the panel too (then the panel is empty for those people). |

## Responsive and accessibility notes

- **390:** sheet; 44px rows and buttons; Close 44 × 44; the status hit area is ≥ 44px tall.
- **820 (iPad portrait):** popover; touch targets 44px on a coarse pointer; Compact tiles at the right edge get a popover shifted inward (mock §3).
- **1440:** popover; 36px controls on a fine pointer.
- **Colour:** the tier is always a symbol and a word (✓︎ ▲︎ ✕︎ ?︎ with U+FE0E). Down's text in the panel is `--danger-text` on `--popover` (on the tile it stays `--danger-subtle-foreground` on `--danger-subtle`). Strip cells use `--success`, `--warning`, `--danger` fills, ≥ 3:1 against `--popover`, to be measured in both modes by the build's contrast test.
- **Screen readers:** button "Status for Sonarr: Down, 6 minutes" (`aria-haspopup="dialog"`, `aria-expanded`); dialog "Sonarr status"; strip `role="img"` with the summary; the list is a real list of 20 rows in words.
- **Reduced motion:** the registry's open transition only, made instant by theme-base; nothing else animates.
- **Zoom 200%:** below 640 CSS px it becomes the sheet.

## Figma Reference

N/A. Wireframes in this file; the visual mock is `docs/mocks/m14/status-history.html`.

## Spec Notes

- Approved 2026-12-05. The spec (0.2.0) has its ACs rewritten to Caleb's answers, and AC-037 adds slow checks on the wire and in both strips.
- The mock shows "—" as the response time of a failed check. The API sends no failure reason, so none is shown.
