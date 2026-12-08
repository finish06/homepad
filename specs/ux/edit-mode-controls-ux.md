# UX Design: Edit-mode controls

**Spec:** specs/SPEC-edit-mode-controls.md
**Status:** APPROVED
**Approved:** 2026-12-07 (Caleb: "looks great")
**Iterations:** 1, plus one fix after approval (below)

## Screens

### 1. Admin arranging, desktop (1440)

```
┌──────────────────────────────────────────────────────────┐
│ homepad                         (⌕)  ⚙  🔔  (AR)          │ ← glass top bar (unchanged)
├──────────────────────────────────────────────────────────┤
│ ✎ Editing for everyone    [+ Add apps] [+ Add box] [Done]│ ← solid, sticky under the top bar
└──────────────────────────────────────────────────────────┘
┌─ ⠿ Media  5   ✓ 5 up ──────────────────────── [⋯] ─┐  ← header on one line
│ ┌─────────────┐ ┌─────────────┐                      │
│ │⠿ Jellyfin ✎☆│ │⠿ Plex     ✎★│   grip, pencil, star are SVG icons
```

- The bar replaces the arrange banner. It is a solid surface (only the top bar is glass).
- The bar sticks directly under the top bar. `scroll-padding-top` covers both, so a focused item is never hidden under them (AC-021, AC-023).
- "+ Add box" moves here. The dashed grid row is removed (Q3 = A).
- Done is the primary button. Add apps and Add box are secondary.

### 2. The box menu (`⋯`)

```
                              [⋯] ← the whole button is recoloured while open
                     ┌──────────────────┐
                     │ ✎ Rename…        │
                     │──────────────────│
                     │ Width            │ ← group label
                     │   Quarter        │
                     │   Third          │
                     │ ✓ Half           │ ← radio items, current one checked
                     │   Full           │
                     │──────────────────│
                     │ 🗑 Delete box…    │ ← destructive colour
                     └──────────────────┘
```

- Same registry `dropdown-menu` and `useMenuCloseFocus` as the Gear.
- Rename… and Delete box… open today's rename row and delete confirm under the header.
- Escape closes the menu, the rename row or the confirm. Focus goes back to that box's `⋯`.
- Picking a width applies at once and closes the menu. Focus goes back to `⋯`.

### 3. Phone (390 and 360)

```
Admin                                   Member
┌────────────────────────────────┐     ┌────────────────────────────────┐
│ For everyone [+ Apps][+ Box][Done]│   │ ☆ Picking favorites      [Done]│
└────────────────────────────────┘     └────────────────────────────────┘
┌ ⠿ Media 5  ✓ 5 up         [⋯] ┐      no ⋯, grips, pencils or Add buttons;
                                         only the ☆ on each tile
```

- The bar is one line at 360, 390, 820 and 1440 (AC-022).
- Below 640px the admin label is "For everyone" and the buttons read "+ Apps" and "+ Box". Their accessible names stay "Add apps" and "Add box".
- If "For everyone" plus the three buttons does not fit at 360, the label drops its icon first. The buttons never shrink below 44px tall.

### 4. Kid

No bar. The header's "Pick favorites" star toggle already enters and leaves the mode.

## State Matrix

| State | Behavior | Notes |
|-------|----------|-------|
| Not arranging | No bar, no `⋯`, no grips or pencils. No "+ Add box" row. | View mode loses Add box (Q3 = A) |
| Arranging, admin | Bar: "Editing for everyone" · Add apps · Add box · Done. Each category box has `⋯`. | Favorites and Uncategorized boxes have no `⋯` |
| Arranging, member | Bar: "Picking favorites" · Done. Stars only. | Q2 = A |
| Arranging, kid | No bar. Header star toggle. | |
| Menu open | `⋯` recoloured as a whole. Nothing else moves or resizes. | One shape, no movement |
| Width saving | Box takes the new width at once. On failure it goes back and the existing error runs. | |
| Rename / delete confirm open | Under the header, as today. Escape closes. | |
| Deleting | Box leaves at once; rollback on failure. Focus: next box's `⋯`, else previous, else Done. | AC-014 |
| Done | Leaves arrange mode. Focus goes to the Gear. | AC-020 |
| Entering the mode | From the Gear or Ctrl-K, focus goes to Done. | AC-025 |

## Flow

Gear → "Arrange apps" (or Ctrl-K, or the kid star) → arranging, focus on Done → `⋯` → Rename… / Width / Delete box… → back to `⋯` → Done → focus on the Gear.

## Key Decisions

| Decision | Rationale | Alternatives Considered |
|----------|-----------|------------------------|
| Width in the `⋯` menu as four radio items (Q1 A) | One button per header fits one line at 360; width is set rarely | A separate width button beside `⋯` |
| Members get a bar with "Picking favorites" and Done (Q2 A) | Today members have no visible way out; M5 will add to this bar | Members leave through the Gear only |
| Add box only in the bar (Q3 A) | All shared-catalog box changes happen in one mode, under "for everyone" | Keep the grid row too |
| Admin label "Editing for everyone", "For everyone" below 640px | The spec requires the admin bar to say changes affect everyone; the member bar must not | "Editing the shared catalog" (today's banner wording, too long for a phone) |
| Bar is one line on a phone | AC-022, and a two-line sticky bar covers too much of a small screen | Two lines on a phone (shown in the first draft) |

## Figma Reference

N/A — wireframes generated in session.

## Spec Notes

- §6.2 copy: admin bar "Editing for everyone" ("For everyone" below 640px; buttons "+ Apps", "+ Box"); member bar "Picking favorites". Updated in the spec.
- **Fix after approval:** the approved draft showed the admin phone bar on two lines. AC-022 requires one line, so the phone label is shortened instead. Nothing else changed.
