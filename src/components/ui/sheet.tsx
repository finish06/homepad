import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

// A Base UI dialog that slides in from an edge. AC-C05: focus trap, focus return, Escape (Base UI); enter --duration-base,
// exit --duration-fast. The default side, "responsive", is a bottom sheet below 640px and a right-hand panel at 640px and
// up (fleet-feed quick dispatch, pillo add-med on phone). top/right/bottom/left pin one edge on every viewport.
function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-background/80 transition-opacity duration-(--duration-base) ease-(--ease-out) data-ending-style:opacity-0 data-ending-style:duration-(--duration-fast) data-ending-style:ease-(--ease-in) data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

const SIDE = {
  bottom: "inset-x-0 bottom-0 max-h-[85vh] rounded-t-xl border-t data-ending-style:translate-y-10 data-starting-style:translate-y-10",
  top: "inset-x-0 top-0 max-h-[85vh] rounded-b-xl border-b data-ending-style:-translate-y-10 data-starting-style:-translate-y-10",
  right: "inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm data-ending-style:translate-x-10 data-starting-style:translate-x-10",
  left: "inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm data-ending-style:-translate-x-10 data-starting-style:-translate-x-10",
  responsive:
    "inset-x-0 bottom-0 max-h-[85vh] rounded-t-xl border-t data-ending-style:translate-y-10 data-starting-style:translate-y-10 sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:h-full sm:max-h-none sm:w-3/4 sm:max-w-sm sm:rounded-none sm:border-t-0 sm:border-l sm:data-ending-style:translate-x-10 sm:data-ending-style:translate-y-0 sm:data-starting-style:translate-x-10 sm:data-starting-style:translate-y-0",
}

function SheetContent({
  className,
  children,
  side = "responsive",
  showCloseButton = true,
  container,
  ...props
}: SheetPrimitive.Popup.Props & { side?: keyof typeof SIDE; showCloseButton?: boolean; container?: SheetPrimitive.Portal.Props["container"] }) {
  return (
    <SheetPortal container={container}>
      <SheetOverlay />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-50 flex flex-col gap-4 overflow-y-auto border-border bg-popover text-sm text-popover-foreground shadow-lg transition-[opacity,translate] duration-(--duration-base) ease-(--ease-out) data-ending-style:opacity-0 data-ending-style:duration-(--duration-fast) data-ending-style:ease-(--ease-in) data-starting-style:opacity-0",
          SIDE[side],
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close data-slot="sheet-close" aria-label="Close" render={<Button variant="ghost" size="icon" className="absolute top-4 right-4" />}>
            <XIcon />
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-header" className={cn("flex flex-col gap-1 p-6 pr-16", className)} {...props} />
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-footer" className={cn("mt-auto flex flex-col gap-2 p-6", className)} {...props} />
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("font-display text-lg leading-7 font-semibold text-popover-foreground", className)} {...props} />
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-sm leading-5 text-muted-foreground", className)} {...props} />
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription }
