import { Switch as SwitchPrimitive } from "@base-ui/react/switch"

import { cn } from "@/lib/utils"

// The role=switch root IS the hit area (lifted to 44x44 on a coarse pointer by the theme-base floor); the 36x20 track is
// drawn inside it, so it never stretches. Off = --input track + --card thumb, on = --primary track + --primary-foreground
// thumb (3:1 graphics on card and glass), disabled = --muted track behind an --input boundary (AC-C03).
function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn("group/switch peer relative inline-grid h-5 w-9 shrink-0 cursor-pointer place-items-center rounded-full data-disabled:cursor-not-allowed", className)}
      {...props}
    >
      <span
        data-slot="switch-track"
        className="flex h-5 w-9 items-center rounded-full border border-transparent bg-input transition-colors duration-(--duration-instant) group-data-checked/switch:bg-primary group-aria-invalid/switch:border-destructive group-data-disabled/switch:border-input group-data-disabled/switch:bg-muted"
      >
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="pointer-events-none block size-4 translate-x-px rounded-full bg-card shadow-sm transition-transform duration-(--duration-instant) data-checked:translate-x-[17px] data-checked:bg-primary-foreground data-disabled:bg-muted-foreground data-disabled:shadow-none"
        />
      </span>
    </SwitchPrimitive.Root>
  )
}

export { Switch }
