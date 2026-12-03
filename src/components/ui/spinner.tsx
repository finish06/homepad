import { Loader2Icon } from "lucide-react"

import { cn } from "@/lib/utils"

// Inline busy state (inside a busy button, never for a page load: use skeleton). It draws in currentColor, so it takes the
// button's on-fill colour; under prefers-reduced-motion theme-base stops it after one 0.01ms turn.
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return <Loader2Icon data-slot="spinner" role="status" aria-label="Loading" className={cn("size-4 animate-spin", className)} {...props} />
}

export { Spinner }
