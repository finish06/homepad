import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { CircleXIcon, InfoIcon, TriangleAlertIcon } from "lucide-react"

import { cn } from "@/lib/utils"

// One component for notice and error states: info · warning · destructive. Each is its status family's subtle tint, a 1px
// rim and the -subtle-foreground text (title and description alike), plus a glyph the component draws (aria-hidden), so
// the state is never colour alone. role=alert. Upstream's destructive is --destructive text on --card; ours is tinted
// like the others.
const alertVariants = cva(
  "relative grid w-full grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-sm leading-5 [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
  {
    variants: {
      variant: {
        info: "border-info-border bg-info-subtle text-info-subtle-foreground",
        warning: "border-warning-border bg-warning-subtle text-warning-subtle-foreground",
        destructive: "border-danger-border bg-danger-subtle text-danger-subtle-foreground",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  }
)

const icons = { info: InfoIcon, warning: TriangleAlertIcon, destructive: CircleXIcon }

function Alert({ className, variant = "info", children, ...props }: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  const Icon = icons[variant ?? "info"]
  return (
    <div data-slot="alert" data-variant={variant} role="alert" className={cn(alertVariants({ variant }), className)} {...props}>
      <Icon aria-hidden="true" />
      {children}
    </div>
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("col-start-2 font-medium", className)} {...props} />
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("col-start-2 grid justify-items-start gap-1 [&_p]:leading-5", className)} {...props} />
}

export { Alert, AlertTitle, AlertDescription }
