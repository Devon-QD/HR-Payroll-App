import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "group/badge inline-flex h-auto w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-none border border-transparent px-1.5 py-0.5 text-xs leading-4 font-semibold whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:text-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        // Soft tinted chips so statuses and role lists scan as separate items.
        default: "bg-primary/10 text-primary [a]:hover:bg-primary/15",
        secondary: "bg-muted text-muted-foreground [a]:hover:text-foreground",
        success: "bg-success/12 text-success [a]:hover:bg-success/18",
        warning: "bg-warning/15 text-warning-ink [a]:hover:bg-warning/20",
        destructive: "bg-destructive/10 text-destructive [a]:hover:bg-destructive/15",
        info: "bg-info/10 text-info [a]:hover:bg-info/15",
        outline: "border-border bg-card text-foreground [a]:hover:bg-muted",
        ghost:
          "px-0 py-0 text-muted-foreground hover:text-foreground dark:hover:text-foreground",
        link: "px-0 py-0 text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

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
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge, badgeVariants };
