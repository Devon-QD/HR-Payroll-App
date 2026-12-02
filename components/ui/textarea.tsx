import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input border-b-[var(--input-strong)] bg-card hover:not-disabled:not-focus-visible:border-border-strong hover:not-disabled:not-focus-visible:border-b-[var(--input-strong)] px-3 py-2 text-base transition-[border-color,box-shadow] duration-hover ease-motion outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-[var(--state-disabled-opacity)] aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
