import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

// 16px text on every pointer (iOS doesn't zoom a 16px field on focus), the --input boundary (3:1 on every surface it sits
// on, disabled --muted included), disabled = --muted / --muted-foreground (AC-C03), invalid = the --destructive boundary.
// Focus is theme-base's --ring outline; the coarse floor makes it 44 tall.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 text-base text-foreground transition-colors duration-(--duration-fast) file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
