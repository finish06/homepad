# UX Design: Smarter search (Ctrl-K)

**Spec:** [`specs/SPEC-command-palette-actions.md`](../SPEC-command-palette-actions.md)
**Status:** APPROVED
**Approved:** 2026-12-05 (Caleb: no Recent, empty box as today, picking a group jumps to it)
**Iterations:** 1
**Mock:** [`docs/mocks/m14/command-palette.html`](../../docs/mocks/m14/command-palette.html) (phone 390, iPad 820, desktop 1440; light and dark)
**Maturity:** GA, so this covers every screen, every state, the three widths, and accessibility notes.

The wireframes follow Caleb's answers (spec §11, 2026-12-05): **no Recent** (Q1), the empty box is today's list, Favorites then apps by group (Q2), and picking a group jumps to it (Q3).

## Screens

The palette is the one it is today (R10): a panel near the top of the page over a veil, `min(640px, 100vw − 32px)` wide. Two things change in its frame: a **hint line** under the search field, always one line tall, and a **fixed height**, `min(60vh, 520px)`, so the panel never grows or shrinks as you type.

### 1. Empty box

```
┌──────────────────────────────────────────────────────────────┐
│ 🔍  Search apps, groups and actions                          │  input (combobox)
├──────────────────────────────────────────────────────────────┤
│ Tip: > for actions · status:down · group:media · is:favorite │  hint line, 32px, always there
├──────────────────────────────────────────────────────────────┤
│ Favorites                                                    │
│ ▌Pl Plex                         Media      ✓︎ Online    [⏎] ▐│  selected: whole row --accent
│  HA Home Assistant               Home       ✓︎ Online         │
│  Im Immich                       Media      ▲︎ Slow · 1.9 s   │
│ Media                                                        │
│  So Sonarr                       Media      ✕︎ Down · 6m      │
│  Je Jellyfin                     Media      ✓︎ Online         │
│  …                                                (scrolls)  │
├──────────────────────────────────────────────────────────────┤
│   ↑ ↓ to move    ⏎ to open    > actions    Esc to close      │  footer: fine pointer only
└──────────────────────────────────────────────────────────────┘
```

Row anatomy (every kind of row): `[28px icon slot] [words, flex] [secondary text] [status words] [⏎ slot]`. Every slot is reserved in every row, so moving the selection moves nothing. Status, scope ("Admin", "Current") and counts are plain text, never a badge.

### 2. Typing text: apps, then groups, then actions

```
┌──────────────────────────────────────────────────────────────┐
│ 🔍  dark|                                                 ✕  │
├──────────────────────────────────────────────────────────────┤
│ Tip: > for actions · status:down · group:media · is:favorite │
├──────────────────────────────────────────────────────────────┤
│ Apps                                                         │
│ ▌Dt Darktable                    Tools      ✓︎ Online    [⏎] ▐│  rank 0, selected
│ Actions                                                      │
│  ◐  Theme: Dark                                              │
│  ◐  Theme: Light                            Current          │
│  ◐  Theme: System                                            │
│  🔍 Search the web for "dark"               DuckDuckGo ↗     │  web row last (AC-030)
└──────────────────────────────────────────────────────────────┘
live region: "5 results: 1 app, 3 actions and a web search"
```

### 3. `>`: actions only, by role

```
Admin                                   Member                          Kid
┌───────────────────────────────┐       ┌───────────────────────────┐   ┌───────────────────────────┐
│ 🔍 >|                         │       │ 🔍 >|                     │   │ 🔍 >|                     │
├───────────────────────────────┤       ├───────────────────────────┤   ├───────────────────────────┤
│ Actions only. Delete > to …   │       │ Actions only. Delete > …  │   │ Actions only. Delete > …  │
├───────────────────────────────┤       ├───────────────────────────┤   ├───────────────────────────┤
│ ◐ Theme: System               │       │ ◐ Theme: System           │   │ ◐ Theme: System           │
│ ◐ Theme: Light                │       │ ◐ Theme: Light            │   │ ◐ Theme: Light            │
│ ◐ Theme: Dark       Current   │       │ ◐ Theme: Dark   Current   │   │ ◐ Theme: Dark   Current   │
│ ⊞ Arrange apps                │       │ ⊞ Arrange apps            │   │ ⇥ Log out                 │
│ ⌂ Go to my dashboard          │       │ ⌂ Go to my dashboard      │   │                           │
│ ⚙ My settings                 │       │ ⚙ My settings             │   │                           │
│ ↻ Refresh status              │       │ ↻ Refresh status          │   │                           │
│ ◔ Alert history               │       │ ◔ Alert history           │   │                           │
│ ✦ What's new                  │       │ ✦ What's new              │   │                           │
│ ▲ Show only apps that need …  │       │ ▲ Show only apps that …   │   │                           │
│ + Add apps          Admin     │       │ ⇥ Log out                 │   │                           │
│ + Add custom app    Admin     │       │                           │   │                           │
│ ⚙ Admin settings    Admin     │       │                           │   │                           │
│ ☺ Accounts          Admin     │       │                           │   │                           │
│ ⇥ Log out                     │       │                           │   │                           │
└───────────────────────────────┘       └───────────────────────────┘   └───────────────────────────┘
15 actions                               11 actions                      4 actions
```

"Show only apps that need attention" appears only when something is Down or Slow and you're not arranging. Admin rows are absent from the member's and kid's DOM, not disabled.

### 4. Filters (phone shown)

```
┌──────────────────────────────┐ 390
│ 🔍 status:down|           ✕  │
├──────────────────────────────┤
│ Showing: Down                │  hint line becomes the plain-words summary
├──────────────────────────────┤
│ Media                        │  filtered, no text → under group names, page order
│ ▌So Sonarr     ✕︎ Down · 6m ⏎▐│
│ Network                      │
│  Ph Pi-hole    ✕︎ Down · 20m+ │
│                              │  (rest of the fixed height stays empty)
└──────────────────────────────┘
live region: "2 apps are Down"
```

With filters: apps only (no groups, actions or web row). Keys: `status:` (down, slow, online, unmonitored, unknown), `group:` (prefix; quote names with spaces), `is:favorite`. Same key twice = either; different keys = both.

### 5. Completing a filter: `group:` or `status:`

```
┌──────────────────────────────────────────────────────────────┐
│ 🔍  group:|                                               ✕  │
├──────────────────────────────────────────────────────────────┤
│ Pick a group, or keep typing its name.                       │
├──────────────────────────────────────────────────────────────┤
│ Groups                                                       │
│  ★  group:Favorites               3 apps     ▲︎ 1 slow        │
│ ▌#  group:Media                   6 apps     ✕︎ 1 down    [⏎] ▐│
│  #  group:Home                    3 apps     ✓︎ 3 up          │
│  #  group:Network                 4 apps     ✕︎ 1 down        │
│  #  group:Tools                   4 apps     ?︎ 1 not monitored│
└──────────────────────────────────────────────────────────────┘
⏎ → the box reads "group:media " and lists Media's apps; the caret stays in the field.
```

### 6. No results

```
zzzz                         status:down (none down)          group:xyz                     status:sleepy
┌─────────────────────────┐  ┌─────────────────────────┐      ┌─────────────────────────┐   ┌─────────────────────────┐
│ 🔍 zzzz|             ✕  │  │ 🔍 status:down|      ✕  │      │ 🔍 group:xyz|        ✕  │   │ 🔍 status:sleepy|    ✕  │
│ Tip: > for actions · …  │  │ Showing: Down           │      │ There's no group "xyz". │   │ Unknown status "sleepy" │
│                         │  │                         │      │                         │   │                         │
│ No apps, groups or      │  │ ✓︎ Nothing is down.      │      │ There's no group called │   │ homepad doesn't know the│
│ actions match "zzzz".   │  │ Every monitored app     │      │ "xyz".                  │   │ status "sleepy".        │
│ Try part of a name, a   │  │ answered its last check.│      │ Type group: to see your │   │ Use down, slow, online, │
│ group, or > for actions.│  │                         │      │ groups.                 │   │ unmonitored or unknown. │
└─────────────────────────┘  └─────────────────────────┘      └─────────────────────────┘   └─────────────────────────┘
```

With web search on, "zzzz" shows the web row instead (today's behaviour).

## State Matrix

| State | Behaviour | Notes |
|---|---|---|
| Loading (apps not loaded yet) | Actions and groups only; hint line "Loading apps…". No spinner. | Rare: the palette usually opens after the grid. |
| Empty box | Favorites, then apps by group (today's list). No Recent, no actions until you type. | Q1, Q2 |
| Text | Apps, Groups, Actions, web row. Rank 0 selected. | D-3 |
| `>` | Your role's actions. | AC-023 |
| Filters | Apps only, under group names, with the summary in the hint line. | AC-017–AC-021 |
| Completing `status:` / `group:` | Value rows with counts. | AC-024 |
| No results | Honest copy per case, centred in the results area. | §6.2 of the spec |
| Error (an action fails) | The palette is already closed; the action's own failure path shows (theme rollback toast, Health's refresh message). | AC-013 |
| Success | The action runs; focus goes to what it opened, or back. | D-11 |

## Flow

1. **Open:** ⌘K / Ctrl-K / `/` (not while typing) or the search button → focus in the field → the empty box.
2. **Find:** type → sections update; ↑ ↓ move through every row as one list; Home and End jump.
3. **Act:**
   - App row → opens the app like its tile → palette closes.
   - Group row → palette closes → the page scrolls to the group's heading and focuses it (Q3).
   - Action row → palette closes → the action runs → focus goes to what it opened.
   - Value row → fills the filter into the field → stays open.
4. **Leave:** Escape or the veil → closes → focus returns where it was.
5. **Nothing is recorded.** There is no Recent; the next open starts from the same empty box (Q1).

## Key Decisions

| Decision | Rationale | Alternatives considered |
|---|---|---|
| Apps first, then groups, then actions | Enter on the first row still opens the best app; nobody's habit breaks. | One mixed ranked list (an action could beat an app on Enter). |
| Filters as plain text plus a hint line | Chips inside the field are shapes inside a control (Caleb's rule). | Token chips in the input. |
| Fixed panel height | Today the bottom edge jumps as results narrow; Caleb's rule says nothing moves. | Height follows results (today). |
| Hint line always there | Recognising a filter must not push results down. | Show it only when a filter is typed. |
| Status words, not dots | The tile's words, no dot inside a row, and a real word for screen readers. | Keep the dot with better sr-only text. |
| Top-anchored dialog on phones, not a sheet | The keyboard covers the bottom half; a sheet would hide results under it. | Bottom sheet like Add app. |
| Value rows for `status:` and `group:` | How people learn the filters, especially on a phone. | Documentation only. |
| One action list with roles, parity-tested against the menus | The palette can never offer more than the menus. | Hand-kept list per role. |

## Responsive and accessibility notes

- **390:** the panel is `100vw − 32px` wide; key-hint footer hidden; hint line truncates with an ellipsis; rows 44px.
- **820:** coarse pointer on iPad: footer hidden, rows 44px.
- **1440:** footer with keys, including "> actions".
- **Screen readers:** combobox + `aria-activedescendant`; listbox "Results"; each section a labelled group; the live region gives the count and split ("7 results: 4 apps, 1 group, 2 actions") or the no-results title. The hint line is `aria-hidden` (the live region carries the same news).
- **Selected row:** `--accent` fill with `--accent-foreground` on every part, edge to edge; status words keep their glyph and word, so colour is not the only signal; contrast ≥ 4.5:1 measured in both modes.
- **Reduced motion:** the existing fade only, instant under theme-base's rule.

## Figma Reference

N/A. Wireframes in this file; the visual mock is `docs/mocks/m14/command-palette.html`.

## Spec Notes

- Approved 2026-12-05. The spec (0.2.0) drops Recent: AC-026 is the empty box, AC-027 asserts nothing is recorded, AC-028 and AC-029 are removed.
- A kid can open the changelog from the page footer today (`App.tsx`, the version button has no role check). The palette still doesn't offer "What's new" to kids: D-13 matches the kid's menu, not the footer. The footer is unchanged.
