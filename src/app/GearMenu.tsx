import { useCallback, useId, useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ArrangeIcon, EditPencilIcon, PlusIcon, ShieldIcon } from './menuIcons';
import { HeaderMenuContent } from '@/components/local/header-menu-content';
import { useMenuCloseFocus } from '@/components/local/menu-focus';

// The edit menu ("Edit dashboard"), behind the header's pencil. It was the v18
// Gear; SPEC-header-menus-clarity made it a pencil (a gear means settings, and
// this menu edits the page). The file, the component and the `settings-gear` /
// `gear-*` test ids keep the old name (D-7). Arrange apps comes first, for
// everyone; the admin's Add apps and Add custom app sit under the shield
// "Administration", the same word and amber the account menu uses (D-3),
// because both change the catalog everyone shares. A member gets the
// shared-catalog note under Arrange apps instead (D-4). The pencil highlights
// whenever arrange mode is on, so the ambient "editing is on" signal survives
// the menu being closed (v18 D7, D-8).
//
// SPEC-design-system-v2-migration R3 — the registry `dropdown-menu` (Base UI
// Menu): Escape returns focus to the pencil, arrows / Home / End walk every
// item, "Arrange apps" is a menuitemcheckbox whose check sits in a reserved
// slot (no movement, spec §3.1), and every action closes the menu. The active
// pencil recolours as a whole (fill and glyph), never a smaller shape inside it.
export default function GearMenu({
  isAdmin,
  editMode,
  onAddApps,
  onAddCustomApp,
  onToggleEdit,
}: {
  isAdmin: boolean;
  editMode: boolean;
  onAddApps: () => void;
  onAddCustomApp: () => void;
  onToggleEdit: () => void;
}) {
  // Choosing an item leaves focus to the action: "Arrange apps" hands it to the
  // arrange controls in App (#831), the others to the overlay they open.
  // Leaving arranging from the menu: Done (where focus would go) unmounts, so
  // focus comes back to the pencil rather than dropping to <body> (#869 review).
  // Turning it on hands focus to the arrange controls (App, #831). Like every
  // close, only while the menu still owns focus (#898 review).
  const leftArrange = useRef(false);
  const closeFocus = useMenuCloseFocus({
    returnAlso: () => {
      const back = leftArrange.current;
      leftArrange.current = false;
      return back;
    },
  });
  // D-4 — a member's menu carries the shared-catalog note. It is text, not a
  // menu item, so arrow keys never land on it; it describes Arrange apps
  // (aria-describedby), so a screen reader reads it with the item. One flag
  // says whether it renders and whether the item points at it.
  const showNote = !isAdmin;
  const noteId = useId();
  const closeOnOpenChange = closeFocus.onOpenChange;
  const onOpenChange = useCallback(
    (open: boolean, details?: { reason?: string }) => {
      // A fresh open starts clean: a flag from a press whose close never
      // reached finalFocus can't pull a later close back to the pencil.
      if (open) leftArrange.current = false;
      closeOnOpenChange(open, details);
    },
    [closeOnOpenChange],
  );
  return (
    <DropdownMenu modal={false} loopFocus onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        data-testid="settings-gear"
        aria-label="Edit dashboard"
        data-active={editMode || undefined}
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full text-muted-foreground hover:text-foreground data-active:bg-primary data-active:text-primary-foreground data-active:hover:bg-primary data-active:hover:text-primary-foreground"
          />
        }
      >
        <EditPencilIcon />
      </DropdownMenuTrigger>
      <HeaderMenuContent {...closeFocus.contentProps} data-testid="gear-menu" aria-label="Edit dashboard" className="w-56">
        {/* v29 AC-005 — visible to every user: the ★ is a control only in
            arrange mode, and what the mode grants is split by role in AppGrid.
            First for everyone, with no heading over it (D-2). The group holds
            the item and, for a member, its note: a role=menu owns only menu
            roles and groups, never a bare paragraph. */}
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            data-testid="gear-edit-dashboard"
            aria-describedby={showNote ? noteId : undefined}
            checked={editMode}
            closeOnClick
            onCheckedChange={() => {
              leftArrange.current = editMode;
              onToggleEdit();
            }}
          >
            <ArrangeIcon />
            Arrange apps
          </DropdownMenuCheckboxItem>
          {showNote && (
            // D-4 — what arranging can and can't change, next to Arrange apps
            // (it sat in the account menu before; v19 #265 copy, verbatim).
            <p id={noteId} data-testid="gear-menu-note" className="px-2 pb-2 pt-1 text-xs text-muted-foreground">
              These tiles and categories are the shared homelab catalog, managed
              by your admin. Favorite the ones you use most and arrange them on
              your home screen.
            </p>
          )}
        </DropdownMenuGroup>

        {isAdmin && (
          // D-3 — Administration: admins only, amber/shield. Both items change
          // the shared catalog. SPEC-ui-quick-wins AC-017: adding from the
          // Library is admin-only on the server, so a member gets no Add apps.
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel data-testid="gear-menu-section-admin" className="flex items-center gap-1.5 text-warning-text">
                <ShieldIcon />
                Administration
              </DropdownMenuLabel>
              <DropdownMenuItem data-testid="gear-add-apps" onClick={onAddApps}>
                <PlusIcon />
                Add apps
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="gear-add-custom-app" onClick={onAddCustomApp}>
                <PlusIcon />
                Add custom app
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </HeaderMenuContent>
    </DropdownMenu>
  );
}
