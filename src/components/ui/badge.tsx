import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// default · secondary · outline, plus the ops statuses ok · warn · down · unknown · info (AC-T03, AC-C04). A status badge
// triple-encodes: the glyph (rendered here, so it can't be left out; aria-hidden, U+FE0E so iOS doesn't draw an emoji),
// the word (children) and the fill tier. Only down, the loudest state, is solid; ok/warn/info are the subtle tint with a
// 1px rim; unknown has no fill and a dashed --muted-foreground rim, so it can never read as ok.
const badgeVariants = cva(
  "inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 rounded-full border border-transparent px-2 text-xs leading-4 font-semibold whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        outline: "border-border text-foreground",
        ok: "border-success-border bg-success-subtle text-success-subtle-foreground",
        warn: "border-warning-border bg-warning-subtle text-warning-subtle-foreground",
        down: "bg-danger text-danger-foreground",
        unknown: "border-dashed border-muted-foreground text-muted-foreground",
        info: "border-info-border bg-info-subtle text-info-subtle-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const glyphs: Partial<Record<NonNullable<VariantProps<typeof badgeVariants>["variant"]>, string>> = {
  ok: "✓︎",
  warn: "▲︎",
  down: "✕︎",
  unknown: "?︎",
  info: "ℹ︎",
}

function Badge({ className, variant = "default", children, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  const glyph = variant ? glyphs[variant] : undefined
  return (
    <span data-slot="badge" data-variant={variant} className={cn(badgeVariants({ variant }), className)} {...props}>
      {glyph && <span data-slot="badge-glyph" aria-hidden="true">{glyph}</span>}
      {children}
    </span>
  )
}

export { Badge, badgeVariants }
