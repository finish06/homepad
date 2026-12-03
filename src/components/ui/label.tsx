import * as React from "react"

import { cn } from "@/lib/utils"

// A disabled control's label turns --muted-foreground (AC-C03), never faded with opacity: in a disabled Field (group), after a
// disabled native peer, or wrapping a disabled Base UI Checkbox/Switch (its root carries data-disabled). 20px line on the 4px grid.
function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-5 font-medium text-foreground select-none group-data-[disabled=true]:cursor-not-allowed group-data-[disabled=true]:text-muted-foreground peer-disabled:cursor-not-allowed peer-disabled:text-muted-foreground has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Label }
