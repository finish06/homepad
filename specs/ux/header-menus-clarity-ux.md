# UX Design: Header menus, one meaning per icon

**Spec:** specs/SPEC-header-menus-clarity.md
**Status:** APPROVED
**Approved:** 2026-12-11 (Caleb approved the pencil/avatar split: "write up / update spec as needed and get it done")
**Iterations:** 1

## Screens

### 1. Top bar (desktop and phone)

```
Before:  homepad                       (⌕)  ⚙  🔔  (AR)
After:   homepad                       (⌕)  ✎  🔔  (AR)     ✎ = lucide Pencil SVG, same 44px round button
Arranging:                             (⌕) [✎] 🔔  (AR)     whole button recoloured (primary), as the gear was
Kid:     homepad                       (⌕)      🔔  (◉ Maya ▾)   no pencil
```

### 2. Edit menu ("Edit dashboard")

```
Admin                                 Member
┌──────────────────────────┐          ┌──────────────────────────────┐
│ ▢ Arrange apps           │          │ ▢ Arrange apps               │
│──────────────────────────│          │ These tiles and categories   │
│ 🛡 ADMINISTRATION (amber) │          │ are the shared homelab       │
│ + Add apps               │          │ catalog, managed by your     │
│ + Add custom app         │          │ admin. Favorite the ones you │
└──────────────────────────┘          │ use most and arrange them on │
                                      │ your home screen.            │
                                      └──────────────────────────────┘
```

### 3. Avatar menu

```
Admin                                    Member
┌────────────────────────────────┐       ┌────────────────────────────────┐
│ you@home.lan                   │       │ kim@home.lan                   │
│ [admin]                        │       │ [member]                       │
│────────────────────────────────│       │────────────────────────────────│
│ APPEARANCE                     │       │ APPEARANCE                     │
│ [ Light | Dark | System ]      │       │ [ Light | Dark | System ]      │
│────────────────────────────────│       │────────────────────────────────│
│ ⚙︎ My settings       PERSONAL   │       │ My settings         PERSONAL   │
│────────────────────────────────│       │────────────────────────────────│
│ 🛡 ADMINISTRATION (amber)       │       │ ⇥ Log out                      │
│ Admin settings        GLOBAL   │       └────────────────────────────────┘
│ Accounts              GLOBAL   │
│────────────────────────────────│
│ ⇥ Log out                      │
└────────────────────────────────┘
```

(My settings keeps its sliders icon.)

## State matrix

| State | Behavior |
|---|---|
| Loading | The pencil placeholder holds the slot until the menu chunk loads (same as the gear placeholder). |
| Arranging | Pencil recoloured; Arrange apps checked. |
| Not arranging | Pencil muted ghost button; Arrange apps unchecked. |
| Kid | No pencil. |
| Error | None new. |

## Flow

Unchanged: Arrange toggles arranging and hands focus to the toolbar (#831); leaving returns focus to the pencil (#869). Add apps opens the Library; Add custom app opens the form. My settings opens personal settings.

## Key decisions

| Decision | Rationale | Alternatives considered |
|---|---|---|
| Pencil instead of gear | A gear means settings; this menu edits the page. | Keep the gear and move settings into it (makes one big mixed menu; avatar would hold almost nothing). |
| One shield word, "Administration", in both menus | Shield = global state, one name. | "Admin editing" (the old split). |
| Member note moves to the edit menu | It explains arranging. | Drop the note. |

## Figma reference

N/A — wireframes generated in session.
