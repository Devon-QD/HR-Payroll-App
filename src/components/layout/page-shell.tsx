import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

type PageShellProps = {
  children: ReactNode;
  /** `md` for detail/forms (max-w-6xl), `lg` for directories/workspaces (max-w-7xl), `xl` for wide monitoring. */
  size?: "md" | "lg" | "xl";
  /**
   * Layout template for very wide screens (≥1920px). Defaults from `size`:
   * `md` → form, otherwise collection. Pages holding a RecordShell are
   * treated as records automatically (see "High-resolution displays" in
   * app/globals.css).
   */
  template?: PageTemplate;
  className?: string;
} & Omit<ComponentPropsWithoutRef<"div">, "children" | "className">;

export type PageTemplate = "collection" | "record" | "dashboard" | "form";

/**
 * Every page starts at the same left edge (next to the sidebar) and only the
 * maximum width varies, so titles don't jump between pages and wide screens
 * aren't left mostly empty.
 */
const sizeClass = {
  md: "max-w-6xl",
  // Lists and record pages share one width so clicking into a record
  // doesn't shift the page. From 1920px collections use the full width
  // (records cap again in globals.css so lines stay readable).
  lg: "max-w-[96rem] min-[1920px]:max-w-none",
  xl: "max-w-[96rem] min-[1920px]:max-w-none",
} as const;

function defaultTemplate(size: NonNullable<PageShellProps["size"]>): PageTemplate {
  return size === "md" ? "form" : "collection";
}

/** Same container classes as `PageShell`, for pages whose root must be a `<form>`. */
export function pageShellClassName(
  size: NonNullable<PageShellProps["size"]> = "md",
  className?: string,
): string {
  return cn(
    "flex w-full min-w-0 max-w-full flex-1 flex-col gap-6 overflow-x-clip p-4 sm:gap-8 md:p-6 lg:px-8 lg:pt-6 lg:pb-10 [&>*]:min-w-0 [&>*]:max-w-full",
    sizeClass[size],
    className,
  );
}

export function PageShell({
  children,
  size = "md",
  template,
  className,
  ...props
}: PageShellProps) {
  return (
    <div
      data-slot="page-shell"
      data-template={template ?? defaultTemplate(size)}
      className={pageShellClassName(size, className)}
      {...props}
    >
      {children}
    </div>
  );
}
