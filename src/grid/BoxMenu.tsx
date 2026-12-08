import { useCallback, useRef } from 'react';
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
import { BOX_MENU_BUTTON, SPAN_WORD } from './boxMenuShared';
import { SPANS } from './appGridLayout';

// SPEC-edit-mode-controls §4.1 (D-1, D-2, D-8) — one `⋯` button per category
// box while an admin arranges. It opens the registry dropdown-menu, the Gear's
// model: Rename…, the Width radio group, Delete box…. A lazy chunk (AppGrid
// loads it when arranging starts), so the menu's code stays out of the entry
// and shares Base UI's menu chunk with the Gear.
//
// Focus (AC-004, AC-005): Escape or a press on `⋯` returns focus to it, as
// useMenuCloseFocus does for every menu; picking a width does too (the box
// stays, and so should the person's place). Rename… and Delete box… leave it
// to the row and the confirm they open, which take focus themselves.
export default function BoxMenu({
  title,
  width,
  onRename,
  onWidth,
  onDelete,
}: {
  title: string;
  width: number;
  onRename: () => void;
  onWidth: (span: number) => void;
  onDelete: () => void;
}) {
  const pickedWidth = useRef(false);
  const closeFocus = useMenuCloseFocus({
    returnAlso: () => {
      const back = pickedWidth.current;
      pickedWidth.current = false;
      return back;
    },
  });
  const closeOnOpenChange = closeFocus.onOpenChange;
  const onOpenChange = useCallback(
    (open: boolean, details?: { reason?: string }) => {
      if (open) pickedWidth.current = false;
      closeOnOpenChange(open, details);
    },
    [closeOnOpenChange],
  );
  const name = `Manage ${title}`;
  return (
    <DropdownMenu modal={false} loopFocus onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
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
        className="w-48"
      >
        <DropdownMenuItem data-testid="box-rename" onClick={onRename}>
          <PencilIcon />
          Rename…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Width</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={String(width)}
            onValueChange={(v) => onWidth(Number(v))}
          >
            {SPANS.map((span) => (
              <DropdownMenuRadioItem
                key={span}
                value={String(span)}
                closeOnClick
                data-testid={`width-btn-${span}`}
                // Set on every pick, the checked width included (that one
                // changes nothing, but the menu still closes to `⋯`).
                onClick={() => (pickedWidth.current = true)}
              >
                {SPAN_WORD[span]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" data-testid="box-delete" onClick={onDelete}>
          <TrashIcon />
          Delete box…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
