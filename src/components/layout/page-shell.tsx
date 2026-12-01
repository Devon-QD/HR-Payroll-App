import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

type PageShellProps = {
  children: ReactNode;
  /** `md` for detail/forms (max-w-6xl), `lg` for directories/workspaces (max-w-7xl), `xl` for wide monitoring. */
  size?: "md" | "lg" | "xl";
  className?: string;
} & Omit<ComponentPropsWithoutRef<"div">, "children" | "className">;

/**
 * Every page starts at the same left edge (next to the sidebar) and only the
 * maximum width varies, so titles don't jump between pages and wide screens
 * aren't left mostly empty.
 */
const sizeClass = {
  md: "max-w-6xl",
  // Lists and record pages share one width so clicking into a record
  // doesn't shift the page.
  lg: "max-w-[96rem]",
  xl: "max-w-[96rem]",
} as const;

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
  className,
  ...props
}: PageShellProps) {
  return (
    <div
      data-slot="page-shell"
      className={pageShellClassName(size, className)}
      {...props}
    >
      {children}
    </div>
  );
}
