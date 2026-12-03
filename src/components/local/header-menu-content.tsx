import { Menu as MenuPrimitive } from '@base-ui/react/menu';

import { cn } from '@/lib/utils';

// SPEC-design-system-v2-migration R3 — the registry DropdownMenuContent with one
// change: the positioner is `position: fixed`. The top bar is sticky, so a
// menu hanging off it belongs to the viewport, not the document. The registry
// part is `absolute`: when the page scrolls under an open menu, the popup is
// re-placed one frame late, and a press in that frame lands on the item above
// (seen in the browser gate: the Gear's "Arrange apps" press hit "Add apps").
// Fixed, it never moves while the gear stays put. The popup classes are the
// registry's, copied verbatim; tests/infra/header-menu-content.test.ts fails
// if they drift from src/components/ui/dropdown-menu.tsx.
export const POPUP =
  'z-50 max-h-(--available-height) min-w-48 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg transition-[opacity,scale] duration-(--duration-fast) ease-(--ease-out) data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-(--duration-instant) data-ending-style:ease-(--ease-in) data-starting-style:scale-95 data-starting-style:opacity-0';

export function HeaderMenuContent({
  align = 'end',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 8,
  className,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, 'align' | 'alignOffset' | 'side' | 'sideOffset'>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-50"
        positionMethod="fixed"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup data-slot="dropdown-menu-content" className={cn(POPUP, className)} {...props} />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}
