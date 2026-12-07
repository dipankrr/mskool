import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "group/badge inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 text-xs font-semibold whitespace-nowrap tabular-nums transition-[color,background-color,border-color,box-shadow] duration-150 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary-tint text-primary-strong [a]:hover:bg-[color-mix(in_oklch,var(--primary-tint),var(--primary)_10%)]",
        secondary:
          "bg-neutral-tint text-neutral [a]:hover:bg-[color-mix(in_oklch,var(--neutral-tint),var(--neutral)_10%)]",
        destructive:
          "bg-danger-tint text-danger focus-visible:ring-destructive/20 [a]:hover:bg-[color-mix(in_oklch,var(--danger-tint),var(--danger)_10%)]",
        outline:
          "border-input bg-card text-ink-2 [a]:hover:bg-sunk",
        ghost:
          "text-ink-2 hover:bg-sunk",
        link: "text-primary-strong underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
