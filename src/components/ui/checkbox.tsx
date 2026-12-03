import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { CheckIcon } from "lucide-react"

import { cn } from "@/lib/utils"

// The role=checkbox root IS the hit area: 16px on a fine pointer, lifted to 44x44 on a coarse one by the theme-base floor.
// The 16px box is drawn inside it (::before, centred), so the box never stretches. Unchecked = --input boundary on --card,
// checked = --primary with a --primary-foreground check, disabled = --muted / --muted-foreground (AC-C03), invalid = a
// --destructive boundary. Focus is theme-base's --ring outline on the root.
function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative inline-grid size-4 shrink-0 cursor-pointer place-items-center rounded-[4px] before:absolute before:inset-0 before:m-auto before:size-4 before:rounded-[4px] before:border before:border-input before:bg-card before:transition-colors before:duration-(--duration-instant) data-checked:before:border-primary data-checked:before:bg-primary aria-invalid:before:border-destructive data-disabled:cursor-not-allowed data-disabled:before:border-input data-disabled:before:bg-muted",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="relative grid place-content-center text-primary-foreground group-data-disabled:text-muted-foreground data-disabled:text-muted-foreground [&>svg]:size-3.5"
      >
        <CheckIcon />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
