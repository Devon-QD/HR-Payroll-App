import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

type PageShellProps = {
  children: ReactNode;
  /** `md` for detail/forms (max-w-5xl), `lg` for directories/workspaces (max-w-6xl), `xl` for wide monitoring. */
  size?: "md" | "lg" | "xl";
  className?: string;
} & Omit<ComponentPropsWithoutRef<"div">, "children" | "className">;

const sizeClass = {
  md: "max-w-5xl",
  lg: "max-w-6xl",
  xl: "max-w-7xl",
} as const;

/** Same container classes as `PageShell`, for pages whose root must be a `<form>`. */
export function pageShellClassName(
  size: NonNullable<PageShellProps["size"]> = "md",
  className?: string,
): string {
  return cn(
    "mx-auto flex w-full min-w-0 max-w-full flex-1 flex-col gap-6 overflow-x-clip p-4 sm:gap-8 md:p-6 lg:p-8 [&>*]:min-w-0 [&>*]:max-w-full",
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
    <div className={pageShellClassName(size, className)} {...props}>
      {children}
    </div>
  );
}
