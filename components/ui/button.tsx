import type * as React from "react";
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import "./nx-btn.css";

const buttonVariants = cva(
  "nx-btn group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent text-sm font-semibold whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] duration-hover ease-motion outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:pointer-events-none disabled:opacity-[var(--state-disabled-opacity)] aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:transition-transform [&_svg]:duration-200 [&_svg]:ease-out [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:border-primary-hover hover:bg-primary-hover active:not-aria-[haspopup]:opacity-90",
        outline:
          "border-border-strong bg-card text-foreground hover:bg-[color-mix(in_srgb,var(--foreground)_4%,var(--card))] hover:text-heading active:bg-[color-mix(in_srgb,var(--foreground)_8%,var(--card))] aria-expanded:bg-[color-mix(in_srgb,var(--foreground)_4%,var(--card))] aria-expanded:text-heading hover:[&_svg]:text-primary",
        secondary:
          "bg-tint text-primary hover:bg-[color-mix(in_srgb,var(--tint),var(--primary)_10%)] active:bg-[color-mix(in_srgb,var(--tint),var(--primary)_16%)] aria-expanded:bg-tint aria-expanded:text-primary",
        ghost:
          "nx-btn--ghost text-foreground hover:bg-[var(--state-hover)] hover:text-heading active:bg-[var(--state-pressed)] aria-expanded:bg-[var(--state-hover)] aria-expanded:text-heading hover:[&_svg]:text-primary",
        success:
          "bg-success text-success-foreground hover:bg-success/90 focus-visible:border-success/40 focus-visible:ring-success/25",
        warning:
          "bg-warning text-warning-foreground hover:bg-warning/90 focus-visible:border-warning/40 focus-visible:ring-warning/25",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:border-destructive/40 focus-visible:ring-destructive/25",
        link: "nx-btn--link text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-9 gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 px-3 text-[0.8125rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 gap-2 px-4 has-data-[icon=inline-end]:pr-3.5 has-data-[icon=inline-start]:pl-3.5",
        icon: "size-9",
        "icon-xs": "size-8 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/** Hover or keyboard focus waits this long before a button's hint shows. */
const TOOLTIP_DELAY_MS = 400;

function Button({
  className,
  variant = "default",
  size = "default",
  tooltip,
  ...props
}: ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /**
     * A short hint shown on hover and keyboard focus. Icon-only buttons
     * (`size="icon…"`) show their `aria-label` automatically, so people who
     * don't know the picture can still see what it does. `false` turns it off.
     */
    tooltip?: React.ReactNode | false;
  }) {
  const button = (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant ?? "default"}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
  const iconOnly = typeof size === "string" && size.startsWith("icon");
  const ariaLabel = props["aria-label"];
  const hint =
    tooltip === false
      ? null
      : (tooltip ??
        // A native `title` already shows a hint; don't show two.
        (iconOnly && !props.title && typeof ariaLabel === "string" && ariaLabel.trim() ? ariaLabel : null));
  if (hint === null || hint === undefined || hint === "") return button;
  return (
    <Tooltip>
      <TooltipTrigger delay={TOOLTIP_DELAY_MS} render={button} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export { Button, buttonVariants };
