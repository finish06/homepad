import { useCallback, useRef } from 'react';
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
import { ArrangeIcon, GearIcon, PlusIcon, ShieldIcon } from './menuIcons';
import { HeaderMenuContent } from '@/components/local/header-menu-content';
import { useMenuCloseFocus } from '@/components/local/menu-focus';

// v18 — the Gear menu: every edit-dashboard action for the user's role,
// grouped into My Dashboard (all users) and an amber "Admin editing" section
// (admins only). The gear highlights whenever arrange mode is on, so the
// ambient "editing is on" signal survives the menu being closed (D7).
//
// SPEC-design-system-v2-migration R3 — the registry `dropdown-menu` (Base UI
// Menu): Escape returns focus to the gear, arrows / Home / End walk every
// item, "Arrange apps" is a menuitemcheckbox whose check sits in a reserved
// slot (no movement, spec §3.1), and every action closes the menu. The active
// gear recolours as a whole (fill and glyph), never a smaller shape inside it.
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
  const closeFocus = useMenuCloseFocus();
  // Leaving arranging from the menu: Done (where focus would go) unmounts, so
  // focus comes back to the gear rather than dropping to <body> (#869 review).
  // Turning it on hands focus to the arrange controls (App, #831).
  const leftArrange = useRef(false);
  const closeFinalFocus = closeFocus.finalFocus;
  const finalFocus = useCallback(() => {
    const back = closeFinalFocus() || leftArrange.current;
    leftArrange.current = false;
    return back;
  }, [closeFinalFocus]);
  const closeOnOpenChange = closeFocus.onOpenChange;
  const onOpenChange = useCallback(
    (open: boolean, details?: { reason?: string }) => {
      // A fresh open starts clean: a flag from a press whose close never
      // reached finalFocus can't pull a later close back to the gear.
      if (open) leftArrange.current = false;
      closeOnOpenChange(open, details);
    },
    [closeOnOpenChange],
  );
  return (
    <DropdownMenu modal={false} loopFocus onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        data-testid="settings-gear"
        aria-label="Dashboard menu"
        data-active={editMode || undefined}
        render={
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full text-muted-foreground hover:text-foreground data-active:bg-primary data-active:text-primary-foreground data-active:hover:bg-primary data-active:hover:text-primary-foreground"
          />
        }
      >
        <GearIcon />
      </DropdownMenuTrigger>
      <HeaderMenuContent finalFocus={finalFocus} data-testid="gear-menu" aria-label="Dashboard menu" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel data-testid="gear-menu-section-personal">My Dashboard</DropdownMenuLabel>
          {/* SPEC-ui-quick-wins AC-017 — admins only (adding from the Library is
              admin-only on the server). A member keeps "Arrange apps". */}
          {isAdmin && (
            <DropdownMenuItem data-testid="gear-add-apps" onClick={onAddApps}>
              <PlusIcon />
              Add apps
            </DropdownMenuItem>
          )}
          {/* v29 AC-005 — visible to every user: the ★ is a control only in
              arrange mode, and what the mode grants is split by role in AppGrid. */}
          <DropdownMenuCheckboxItem
            data-testid="gear-edit-dashboard"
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
        </DropdownMenuGroup>

        {/* Admin editing section — admins only, amber/shield (D2/D5/D6). */}
        {isAdmin && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel data-testid="gear-menu-section-admin" className="flex items-center gap-1.5 text-warning-text">
                <ShieldIcon />
                Admin editing
              </DropdownMenuLabel>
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
