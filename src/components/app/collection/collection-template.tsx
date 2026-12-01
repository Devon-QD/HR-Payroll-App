import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";

/**
 * Collection page template (DISCOVERY-REPORT §13.1 #2):
 * header · toolbar (search / filters / views / density) · table · pagination.
 *
 * Screens inside a module frame that already draws the page header
 * (`SettingsSectionChrome`, people section chrome…) pass `bare` and only
 * get the toolbar/table/pagination stack.
 */
export function CollectionTemplate({
  title,
  description,
  actions,
  header,
  above,
  toolbar,
  summary,
  children,
  pagination,
  below,
  size = "lg",
  bare = false,
  className,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  /** Custom header node (replaces title/description/actions). */
  header?: ReactNode;
  /** Between header and toolbar: tabs, metric tiles, notices. */
  above?: ReactNode;
  /** Search / filters / saved views / density toggle. */
  toolbar?: ReactNode;
  /** Right-aligned line above the table, e.g. "42 matching records". */
  summary?: ReactNode;
  /** The DataTable. */
  children: ReactNode;
  pagination?: ReactNode;
  below?: ReactNode;
  size?: "md" | "lg" | "xl";
  /** Render inside an existing page frame (no PageShell / PageHeader). */
  bare?: boolean;
  className?: string;
}) {
  const body = (
    <>
      {above}
      {toolbar ? <div data-slot="collection-toolbar">{toolbar}</div> : null}
      <section data-slot="collection-body" className="min-w-0 space-y-3">
        {summary ? (
          <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-muted-foreground">
            {summary}
          </div>
        ) : null}
        {children}
        {pagination}
      </section>
      {below}
    </>
  );

  if (bare) {
    return <div className={cn("flex min-w-0 flex-col gap-6", className)}>{body}</div>;
  }

  return (
    <PageShell size={size} className={className}>
      {header ??
        (title ? (
          <PageHeader title={title} description={description} actions={actions} />
        ) : null)}
      {body}
    </PageShell>
  );
}

/** Right side of a toolbar row: saved views, density toggle, exports. */
export function CollectionToolbarActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}
