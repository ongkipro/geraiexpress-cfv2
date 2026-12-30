"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const toggleVariants = cva(
  "group/toggle inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg text-base md:text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] outline-none hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:hover:bg-primary/15 aria-pressed:active:bg-primary/20 aria-pressed:[&>span]:opacity-100 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        // Selected = tint, not a filled primary: a choice must not compete with the page's one primary action. The
        // inset line redraws the edge that joined groups (spacing 0) drop with `border-l-0`.
        outline: "border border-slate-200 bg-white hover:border-primary/40 hover:bg-brand-tint hover:text-primary active:bg-brand-tint-strong aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:shadow-[inset_0_0_0_1px_var(--color-primary)] aria-pressed:hover:border-primary aria-pressed:hover:bg-primary/15 aria-pressed:active:bg-primary/20",
      },
      size: {
        default:
          "h-11 md:h-9 min-w-11 md:min-w-9 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        sm: "h-11 md:h-8 min-w-11 md:min-w-8 rounded-lg px-2.5 text-sm has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 md:h-10 min-w-11 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
