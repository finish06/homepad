import { cn } from "@/lib/utils"

// The page-load placeholder (§6): a --muted block that pulses (upstream's --accent is a hover colour here). Decorative, so
// aria-hidden; mark the loading region aria-busy. Under prefers-reduced-motion theme-base stops the pulse.
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn("animate-pulse rounded-md bg-muted", className)} {...props} />
}

export { Skeleton }
