import type { KeyboardEvent, ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  EmptyState,
  LoadingState,
} from "@/src/components/app/states/states";
import {
  ariaSortFor,
  currentListHref,
  pathOf,
  sortHref,
  withFromParam,
  type ListUrlState,
  type SortOrder,
  type SortState,
} from "@/src/lib/collection-url";

import { DensityFrame } from "./density";
import { CollectionContextRecorder } from "./list-context";
import { RowActionsMenu, type RowAction } from "./row-actions-menu";
import {
  RowSelectCheckbox,
  SelectAllCheckbox,
  SelectionBar,
  SelectionProvider,
} from "./selection";

/**
 * Shared data table (DISCOVERY-REPORT §13.2). Server-renderable: sorting and
 * paging are plain links bound to URL params, rows open their record through
 * a real `<Link>` carrying `?from=<list URL>`, and only small islands
 * (density, row menu, selection, scroll/record context) run on the client.
 *
 * Below `md` the rows render as cards built from the same column definitions.
 */

export type ColumnBreakpoint = "sm" | "md" | "lg" | "xl";

export type CardSlot = "title" | "subtitle" | "badges" | "field" | "figure" | "hidden";

export type DataTableColumn<T> = {
  id: string;
  header: ReactNode;
  /** Plain-text name used for card labels (defaults to `header` if a string). */
  label?: string;
  cell: (row: T) => ReactNode;
  /** URL sort value for this column; omit for unsortable columns. */
  sortKey?: string;
  /** Direction on first click (dates and amounts usually start `desc`). */
  defaultOrder?: SortOrder;
  align?: "start" | "center" | "end";
  /** Hide the table column below this width (still shown on cards). */
  hideBelow?: ColumnBreakpoint;
  /** Cell holds its own links/buttons: lift it above the row link. */
  interactive?: boolean;
  /**
   * Where this column goes in card mode (default `field`, first column
   * `title`). `figure` columns (amounts) sit side by side, three to a row.
   */
  card?: CardSlot;
  /** On a phone card's second line: more than a word or two, so it gets a line of its own and no dot before it. */
  cardOwnLine?: boolean;
  /** Monospace + tabular figures (codes, numbers). */
  mono?: boolean;
  nowrap?: boolean;
  headerClassName?: string;
  cellClassName?: string;
};

export type DataTableSelection = {
  /** Form field name for the selected row ids. */
  name: string;
  /** `form` attribute when the bulk form lives elsewhere on the page. */
  formId?: string;
  /** Bulk actions shown while rows are selected. */
  actions?: ReactNode;
  /** Ids of rows that cannot be ticked (the bulk actions do not apply to them). */
  exceptIds?: readonly string[];
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  /** Record page for the row; the whole row becomes a link to it. */
  rowHref?: (row: T) => string | null | undefined;
  /** Accessible name of the row link, e.g. "View Jane Smith". */
  rowLabel?: (row: T) => string;
  rowActions?: (row: T) => RowAction[];
  rowClassName?: (row: T) => string | undefined;
  /**
   * Row activation without a route (e.g. open a detail modal). Only usable
   * when the table is rendered from a client component; prefer `rowHref`.
   */
  onRowClick?: (row: T) => void;
  /** Which rows `onRowClick` applies to (default all). */
  rowClickable?: (row: T) => boolean;
  /** List URL state: enables sortable headers and `?from=` on row links. */
  url?: ListUrlState;
  sort?: SortState;
  /** Don't add `?from=` to row links (e.g. links that leave the module). */
  carryFrom?: boolean;
  selection?: DataTableSelection;
  loading?: boolean;
  /** Shown instead of the table when there are no rows. */
  empty?: ReactNode;
  /** Screen-reader caption. */
  caption?: string;
  /** Card layout below `md` (default) or never. */
  cards?: boolean;
  /**
   * Below `md`: separate cards (default), or one joined list with the badges
   * on the right, which shows about twice as many rows.
   */
  cardLayout?: "cards" | "list";
  /** Sticky column headers on wide screens (default on). */
  stickyHeader?: boolean;
  /** Extra `<tfoot>` rows (totals). */
  footer?: ReactNode;
  /** Minimum table width class when columns must not squeeze. */
  minWidthClassName?: string;
  /**
   * Fixed column widths (`table-layout: fixed`): set widths with
   * `headerClassName`. Lets tables stacked on one page line up.
   */
  fixedLayout?: boolean;
  className?: string;
};

const HIDE_BELOW: Record<ColumnBreakpoint, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

const ALIGN: Record<NonNullable<DataTableColumn<unknown>["align"]>, string> = {
  start: "text-left",
  center: "text-center",
  end: "text-right",
};

const CELL_PADDING =
  "px-3.5 py-3.5 group-data-[density=compact]/dt:py-2 first:pl-5 last:pr-4";

function columnLabel<T>(column: DataTableColumn<T>): string {
  if (column.label) return column.label;
  return typeof column.header === "string" ? column.header : column.id;
}

function SortHeader<T>({
  column,
  url,
  sort,
}: {
  column: DataTableColumn<T>;
  url: ListUrlState;
  sort: SortState;
}) {
  const field = column.sortKey!;
  const active = sort.field === field;
  const name = columnLabel(column);
  return (
    <Link
      href={sortHref(url, sort, field, column.defaultOrder)}
      scroll={false}
      className={cn(
        "inline-flex items-center gap-1 rounded-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        column.align === "end" && "flex-row-reverse",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span>{column.header}</span>
      {active ? (
        sort.order === "asc" ? (
          <ArrowUp className="size-3.5" aria-hidden />
        ) : (
          <ArrowDown className="size-3.5" aria-hidden />
        )
      ) : (
        <ArrowUpDown className="size-3.5 opacity-50" aria-hidden />
      )}
      <span className="sr-only">
        {active
          ? `Sorted ${sort.order === "asc" ? "ascending" : "descending"}. Activate to sort ${sort.order === "asc" ? "descending" : "ascending"}.`
          : `Sort by ${name}`}
      </span>
    </Link>
  );
}

function CardView<T>({
  columns,
  rows,
  getRowId,
  linkFor,
  rowLabel,
  rowActions,
  selection,
  onRowClick,
  rowClickable,
  joined,
}: {
  joined: boolean;
  columns: DataTableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  linkFor: (row: T) => string | null;
  onRowClick?: (row: T) => void;
  rowClickable?: (row: T) => boolean;
  rowLabel?: (row: T) => string;
  rowActions?: (row: T) => RowAction[];
  selection?: DataTableSelection;
}) {
  const slotOf = (column: DataTableColumn<T>, index: number): CardSlot =>
    column.card ?? (index === 0 ? "title" : "field");
  const titleColumns = columns.filter((c, i) => slotOf(c, i) === "title");
  const subtitleColumns = columns.filter((c, i) => slotOf(c, i) === "subtitle");
  const badgeColumns = columns.filter((c, i) => slotOf(c, i) === "badges");
  const figureColumns = columns.filter((c, i) => slotOf(c, i) === "figure");
  const fieldColumns = columns.filter((c, i) => slotOf(c, i) === "field");
  const badges = (row: T) =>
    badgeColumns.map((column) => (
      <span key={column.id} className={cn(column.interactive && "relative z-[2]")}>
        {column.cell(row)}
      </span>
    ));

  return (
    <ul
      className={cn("flex flex-col md:hidden", joined ? "divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-card" : "gap-3")}
      role="list"
    >
      {rows.map((row) => {
        const id = getRowId(row);
        const href = linkFor(row);
        const actions = rowActions?.(row) ?? [];
        const label = rowLabel?.(row) ?? "Open record";
        const clickable = !href && onRowClick && (rowClickable?.(row) ?? true);
        return (
          <li
            key={id}
            className={cn(
              "relative transition-[background-color,box-shadow] duration-hover hover:bg-[color-mix(in_srgb,var(--foreground)_3%,var(--card))] focus-within:bg-[color-mix(in_srgb,var(--foreground)_3%,var(--card))]",
              joined
                ? "px-3.5 py-3"
                : "rounded-xl border border-border bg-card p-4 shadow-card hover:shadow-lift group-data-[density=compact]/dt:p-3",
            )}
          >
            {href ? (
              <Link
                href={href}
                className="absolute inset-0 z-[1] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={label}
              />
            ) : clickable ? (
              <button
                type="button"
                className="absolute inset-0 z-[1] cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                aria-label={label}
                onClick={() => onRowClick(row)}
              />
            ) : null}
            <div className={cn("flex gap-3", joined ? "items-center" : "items-start")}>
              {selection && !selection.exceptIds?.includes(id) ? (
                <div className="relative z-[2] pt-0.5">
                  <RowSelectCheckbox id={id} label={`Select ${label}`} />
                </div>
              ) : null}
              <div className="min-w-0 flex-1">
                <div className={cn("items-center gap-2 text-sm font-medium", joined ? "min-w-0" : "flex flex-wrap")}>
                  {titleColumns.map((column) => (
                    <span
                      key={column.id}
                      className={cn(column.interactive && "relative z-[2]")}
                    >
                      {column.cell(row)}
                    </span>
                  ))}
                  {joined ? null : badges(row)}
                </div>
                {subtitleColumns.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                    {subtitleColumns.map((column, index) => (
                      <span
                        key={column.id}
                        className={cn(column.interactive && "relative z-[2]", column.cardOwnLine && "w-full")}
                      >
                        {index > 0 && !column.cardOwnLine ? "· " : null}
                        {column.cell(row)}
                      </span>
                    ))}
                  </div>
                ) : null}
                {figureColumns.length > 0 ? (
                  <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs">
                    {figureColumns.map((column) => (
                      <div key={column.id} className="min-w-0">
                        <dt className="text-right text-muted-foreground">{columnLabel(column)}</dt>
                        <dd className={cn("text-right wrap-break-word", column.interactive && "relative z-[2]")}>
                          {column.cell(row)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {fieldColumns.length > 0 ? (
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    {fieldColumns.map((column) => (
                      <div key={column.id} className="contents">
                        <dt className="text-muted-foreground">
                          {columnLabel(column)}
                        </dt>
                        <dd
                          className={cn(
                            "min-w-0 wrap-break-word",
                            column.mono && "font-mono tabular-nums",
                            column.interactive && "relative z-[2]",
                          )}
                        >
                          {column.cell(row)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
              {joined && badgeColumns.length > 0 ? <div className="flex shrink-0 items-center gap-2">{badges(row)}</div> : null}
              {actions.length > 0 ? (
                <div className="relative z-[2] -mt-1 -mr-1 shrink-0">
                  <RowActionsMenu actions={actions} label={`Actions for ${label}`} />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function DataTable<T>({
  columns,
  rows,
  getRowId,
  rowHref,
  rowLabel,
  rowActions,
  rowClassName,
  onRowClick,
  rowClickable,
  url,
  sort,
  carryFrom = true,
  selection,
  loading,
  empty,
  caption,
  cards = true,
  cardLayout = "cards",
  stickyHeader = true,
  footer,
  minWidthClassName,
  fixedLayout = false,
  className,
}: DataTableProps<T>) {
  if (loading) {
    return <LoadingState variant="rows" rows={6} className={className} />;
  }

  if (rows.length === 0) {
    return (
      <div className={className}>
        {empty ?? (
          <EmptyState
            variant="dashed"
            description="Nothing matches. Adjust the search or filters."
          />
        )}
      </div>
    );
  }

  const listHref = url ? currentListHref(url) : null;
  const linkFor = (row: T): string | null => {
    const href = rowHref?.(row);
    if (!href) return null;
    return carryFrom && listHref ? withFromParam(href, listHref) : href;
  };
  const recordPaths = rowHref
    ? rows
        .map((row) => rowHref(row))
        .filter((href): href is string => Boolean(href))
        .map(pathOf)
    : [];
  const sortState: SortState = sort ?? { field: undefined, order: "asc" };
  const hasActions = Boolean(rowActions);
  const ids = selection ? rows.map(getRowId).filter((id) => !selection.exceptIds?.includes(id)) : [];

  const table = (
    <DensityFrame
      className={className}
      data-collection-list={listHref ?? undefined}
    >
      {selection ? <SelectionBar actions={selection.actions} /> : null}

      {cards ? (
        <CardView
          joined={cardLayout === "list"}
          columns={columns}
          rows={rows}
          getRowId={getRowId}
          linkFor={linkFor}
          rowLabel={rowLabel}
          rowActions={rowActions}
          selection={selection}
          onRowClick={onRowClick}
          rowClickable={rowClickable}
        />
      ) : null}

      <div
        data-slot="data-table-frame"
        className={cn(
          cards && "hidden md:block",
          "overflow-x-auto rounded-xl border border-border bg-card shadow-card",
          stickyHeader && "xl:overflow-x-visible",
        )}
      >
        <table
          className={cn(
            "w-full text-left text-sm",
            fixedLayout && "table-fixed",
            minWidthClassName,
          )}
        >
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <thead className="text-[0.8125rem] text-muted-foreground">
            <tr>
              {selection ? (
                <th
                  scope="col"
                  className={cn(
                    CELL_PADDING,
                    "w-10 border-b border-border bg-[var(--table-head)]",
                    stickyHeader && "xl:sticky xl:top-14 xl:z-[5]",
                  )}
                >
                  <SelectAllCheckbox />
                </th>
              ) : null}
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={
                    column.sortKey && url
                      ? ariaSortFor(sortState, column.sortKey)
                      : undefined
                  }
                  className={cn(
                    CELL_PADDING,
                    "border-b border-border bg-[var(--table-head)] font-semibold",
                    stickyHeader && "xl:sticky xl:top-14 xl:z-[5]",
                    ALIGN[column.align ?? "start"],
                    column.hideBelow && HIDE_BELOW[column.hideBelow],
                    column.nowrap && "whitespace-nowrap",
                    column.headerClassName,
                  )}
                >
                  {column.sortKey && url ? (
                    <SortHeader column={column} url={url} sort={sortState} />
                  ) : (
                    column.header
                  )}
                </th>
              ))}
              {hasActions ? (
                <th
                  scope="col"
                  className={cn(
                    CELL_PADDING,
                    "w-10 border-b border-border bg-[var(--table-head)]",
                    stickyHeader && "xl:sticky xl:top-14 xl:z-[5]",
                  )}
                >
                  <span className="sr-only">Actions</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => {
              const id = getRowId(row);
              const href = linkFor(row);
              const label = rowLabel?.(row) ?? "Open record";
              const actions = rowActions?.(row) ?? [];
              const clickable =
                !href && onRowClick && (rowClickable?.(row) ?? true);
              return (
                <tr
                  key={id}
                  className={cn(
                    "group/row align-top transition-colors duration-hover",
                    (href || clickable) &&
                      "hover:bg-[var(--state-hover)] focus-within:bg-[var(--state-hover)] active:bg-[var(--state-pressed)]",
                    clickable &&
                      "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    rowClassName?.(row),
                  )}
                  {...(clickable
                    ? {
                        tabIndex: 0,
                        "aria-label": label,
                        onClick: () => onRowClick(row),
                        onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(row);
                          }
                        },
                      }
                    : {})}
                >
                  {selection ? (
                    <td className={cn(CELL_PADDING, "relative w-10")}>
                      {selection.exceptIds?.includes(id) ? null : <RowSelectCheckbox id={id} label={`Select ${label}`} />}
                    </td>
                  ) : null}
                  {columns.map((column, index) => (
                    <td
                      key={column.id}
                      className={cn(
                        CELL_PADDING,
                        "relative",
                        ALIGN[column.align ?? "start"],
                        column.hideBelow && HIDE_BELOW[column.hideBelow],
                        column.mono && "font-mono text-xs tabular-nums",
                        column.nowrap && "whitespace-nowrap",
                        column.cellClassName,
                      )}
                    >
                      {href ? (
                        <Link
                          href={href}
                          className="absolute inset-0 z-[1] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                          aria-label={index === 0 ? label : undefined}
                          aria-hidden={index === 0 ? undefined : true}
                          tabIndex={index === 0 ? 0 : -1}
                        />
                      ) : null}
                      <div
                        className={cn(
                          "relative",
                          column.interactive && "z-[2]",
                          index === 0 && href && "group-hover/row:underline",
                        )}
                      >
                        {column.cell(row)}
                      </div>
                    </td>
                  ))}
                  {hasActions ? (
                    <td className={cn(CELL_PADDING, "relative w-10 text-right")}>
                      <div className="relative z-[2] -my-1">
                        <RowActionsMenu
                          actions={actions}
                          label={`Actions for ${label}`}
                        />
                      </div>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
          {footer ? <tfoot className="border-t border-border">{footer}</tfoot> : null}
        </table>
      </div>

      {listHref && recordPaths.length > 0 ? (
        <CollectionContextRecorder listHref={listHref} recordPaths={recordPaths} />
      ) : null}
    </DensityFrame>
  );

  return selection ? (
    <SelectionProvider ids={ids} name={selection.name} formId={selection.formId}>
      {table}
    </SelectionProvider>
  ) : (
    table
  );
}
