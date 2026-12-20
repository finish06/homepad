import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMenuCloseFocus } from '@/components/local/menu-focus';
import { MoreIcon, PencilIcon, TrashIcon } from '@/components/local/icons';
import { acrossPhrase, BOX_MENU_BUTTON } from './boxMenuShared';
import type { TileDensity } from './tileDensity';

// SPEC-box-layout-fill §6.1 (#926) — Auto, then 1 to 6 tiles: seven radio
// items in one vertical list, so ↑ and ↓ reach every one.
const ACROSS = [0, 1, 2, 3, 4, 5, 6] as const;

// SPEC-edit-mode-controls §4.1 (D-1, D-2, D-8) — one `⋯` button per category
// box while an admin arranges. It opens the registry dropdown-menu, the Gear's
// model: Rename…, the Tiles across radio group (SPEC-box-layout-fill §6.1),
// Delete box…. A lazy chunk (AppGrid
// loads it when arranging starts), so the menu's code stays out of the entry
// and shares Base UI's menu chunk with the Gear.
//
// Focus (AC-004, AC-005): Escape or a press on `⋯` returns focus to it, as
// useMenuCloseFocus does for every menu; picking a setting does too (the box
// stays, and so should the person's place). Rename… and Delete box… leave it
// to the row and the confirm they open, which take focus themselves.
//
// SPEC-box-layout-fill §8 — when the window is resized (wider or narrower)
// or rotated while the menu is open and the grid's column count changes, every box re-packs under
// it: the menu closes and focus goes back to `⋯`, as for a pick (#944). Its
// "Showing N here" line would be stale otherwise. A column change with the
// window the same width (a classic scrollbar that came because the open menu
// made the page longer) leaves it open: else a menu near a threshold would
// close as soon as it opened.
export default function BoxMenu({
  title,
  across,
  count,
  density,
  shown,
  onRename,
  onAcross,
  onDelete,
}: {
  title: string;
  // The box's setting: 0 (Auto) or 1–6.
  across: number;
  // How many apps the box holds, and the tiles across it shows right now
  // (read when the menu opens; null before the grid is packed).
  count: number;
  density: TileDensity;
  shown: () => number | null;
  onRename: () => void;
  onAcross: (across: number) => void;
  onDelete: () => void;
}) {
  const pickedWidth = useRef(false);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeFocus = useMenuCloseFocus({
    returnAlso: () => {
      const back = pickedWidth.current;
      pickedWidth.current = false;
      return back;
    },
  });
  const closeOnOpenChange = closeFocus.onOpenChange;
  const onOpenChange = useCallback(
    (next: boolean, details?: { reason?: string; trigger?: Element }) => {
      if (next) pickedWidth.current = false;
      setOpen(next);
      closeOnOpenChange(next, details);
    },
    [closeOnOpenChange],
  );
  useEffect(() => {
    const grid = open ? triggerRef.current?.closest('[data-testid="app-grid"]') : null;
    if (!grid) return;
    const cols = grid.getAttribute('data-columns');
    // The width only: a height change (a mobile toolbar folding) never
    // changes the column count on its own (review of #959).
    const width = window.innerWidth;
    const mo = new MutationObserver(() => {
      if (grid.getAttribute('data-columns') === cols) return;
      if (window.innerWidth === width) return;
      pickedWidth.current = true;
      onOpenChange(false, { reason: 'columns', trigger: triggerRef.current ?? undefined });
    });
    mo.observe(grid, { attributes: true, attributeFilter: ['data-columns'] });
    return () => mo.disconnect();
  }, [open, onOpenChange]);
  const name = `Manage ${title}`;
  return (
    <DropdownMenu modal={false} loopFocus open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        ref={triggerRef}
        data-testid="box-menu"
        aria-label={name}
        title={name}
        render={<Button variant="ghost" size="icon" className={BOX_MENU_BUTTON} />}
      >
        <MoreIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...closeFocus.contentProps}
        align="end"
        data-testid="box-menu-content"
        aria-label={name}
        className="w-52"
      >
        <DropdownMenuItem data-testid="box-rename" onClick={onRename}>
          <PencilIcon />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <AcrossGroup across={across} count={count} density={density} shown={shown} onPick={() => (pickedWidth.current = true)} onAcross={onAcross} />
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" data-testid="box-delete" onClick={onDelete}>
          <TrashIcon />
          Delete box…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The Tiles across group. It mounts when the menu opens, so the "Showing N
// here" line reads the box as it is then (#925, AC-065): a setting of 1–6
// with a different number across than min(setting, apps). Fewer: it
// narrowed, or the screen has fewer columns, so it fits the space. More: at 3
// columns or fewer every box is Auto (#921), so nothing had to fit and the
// line says where the setting applies (#936). In List the line says the
// setting doesn't apply there (AC-045).
function AcrossGroup({
  across,
  count,
  density,
  shown,
  onPick,
  onAcross,
}: {
  across: number;
  count: number;
  density: TileDensity;
  shown: () => number | null;
  onPick: () => void;
  onAcross: (across: number) => void;
}) {
  const noteId = useId();
  const now = shown();
  const set = Math.min(across, count);
  const note =
    density === 'list'
      ? 'List view shows one column.'
      : across === 0 || count === 0 || now === null || now === set
        ? null
        : now > set
          ? `Showing ${now} here. Tiles across applies on wider screens.`
          : `Showing ${now} here to fit the space.`;
  return (
    <DropdownMenuGroup aria-describedby={note ? noteId : undefined}>
      <DropdownMenuLabel>Tiles across</DropdownMenuLabel>
      {note && (
        <p id={noteId} className="box-menu-note" data-testid="box-menu-note">
          {note}
        </p>
      )}
      <DropdownMenuRadioGroup value={String(across)} onValueChange={(v) => onAcross(Number(v))}>
        {ACROSS.map((n) => (
          <DropdownMenuRadioItem
            key={n}
            value={String(n)}
            closeOnClick
            className="box-menu-across"
            data-testid={`across-btn-${n}`}
            // Set on every pick, the checked one included (that one changes
            // nothing, but the menu still closes to `⋯`).
            onClick={onPick}
          >
            {acrossPhrase(n)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenuGroup>
  );
}
