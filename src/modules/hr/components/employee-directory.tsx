import Link from "next/link";
import { Eye, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  ListSearchFilters,
  type ActiveFilterChip,
} from "@/src/components/list-search-filters";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { PageShell } from "@/src/components/layout/page-shell";
import { SELECTED_ROW_CLASS } from "@/src/components/record/panel-parts";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  DataTable,
  type DataTableColumn,
  DensityToggle,
  Pagination,
} from "@/src/components/app/collection";
import { listHref, type ListUrlState } from "@/src/lib/collection-url";
import { cn } from "@/lib/utils";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import {
  CURRENT_EMPLOYMENT_STATUSES,
  FORMER_EMPLOYMENT_STATUSES,
  parseEmployeeDirectoryView,
  type EmployeeDirectoryData,
  type EmployeeDirectoryFilters,
  type EmployeeDirectoryView,
} from "@/src/modules/hr/data/get-employees";
import { directoryHighlightTokens } from "@/src/modules/hr/lib/directory-search-highlight";
import {
  PEOPLE_HEADER_ACTIONS_SLOT_CLASS,
  PEOPLE_SHELL_SIZE,
} from "@/src/modules/hr/lib/people-shell";
import {
  BOARD_MEMBER_UI,
  WORKFORCE_CATEGORY_OPTIONS,
} from "@/src/modules/hr/lib/workforce-category";
import {
  boardMemberRecordHref,
  isBoardMember,
} from "@/src/modules/hr/lib/staff-only";
import type { PeopleDirectoryPage } from "@/src/modules/hr/data/get-people-directory-page";
import { ATTENTION_KINDS } from "@/src/modules/hr/lib/people-attention";
import { directoryColumns, displayNameOf } from "./employee-directory-columns";
import { AttentionIssues, attentionColumn, personActions } from "./people-directory-attention";
import { PeopleCardGrid } from "./people-card-grid";
import { PeopleLayoutToggle } from "./people-layout-toggle";
import { PersonQuickView } from "./person-quick-view";
import { PeoplePageHeader } from "./people-page-header";

type EmployeeDirectoryProps = {
  page: PeopleDirectoryPage;
  /** Today in the business time zone (YYYY-MM-DD). */
  today: string;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

const STATUS_OPTIONS = [
  { value: "ACTIVE", label: "Active" },
  { value: "ON_LEAVE", label: "On leave" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "TERMINATED", label: "Terminated" },
  { value: "RETIRED", label: "Retired" },
  { value: "INACTIVE", label: "Inactive" },
] as const;

const EMPLOYMENT_TYPE_OPTIONS = [
  { value: "PERMANENT", label: "Permanent" },
  { value: "CONTRACT", label: "Contract" },
  { value: "TEMPORARY", label: "Temporary" },
  { value: "PART_TIME", label: "Part time" },
  { value: "INTERN", label: "Intern" },
  { value: "CONSULTANT", label: "Consultant" },
] as const;

function peopleCategoryHref(
  category: string | undefined,
  values: Record<string, string | undefined>,
): string {
  return buildListFilterUrl("/people", {
    ...values,
    workforceCategory: category,
    page: undefined,
  });
}

function PeopleCategorySwitcher({
  selected,
  summary,
  values,
  includeBoard,
}: {
  selected?: string;
  summary: EmployeeDirectoryData["summary"];
  values: Record<string, string | undefined>;
  includeBoard: boolean;
}) {
  // Board members are payroll-only: their segment shows only while HR has
  // the "Include Board members" chip on.
  const segments: Array<{
    value: string | undefined;
    label: string;
    count: number;
  }> = [
    { value: undefined, label: "All", count: summary.total },
    { value: "EMPLOYEE", label: "Employees", count: summary.employees },
    ...(includeBoard
      ? [{ value: "BOARD", label: "Board members", count: summary.boardMembers }]
      : []),
  ];

  return (
    <div
      role="tablist"
      aria-label="Filter by employees or board members"
      className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
    >
      {segments.map((segment) => {
        const active = (selected ?? undefined) === segment.value;
        const isBoard = segment.value === "BOARD";

        return (
          <Link
            key={segment.label}
            href={peopleCategoryHref(segment.value, values)}
            role="tab"
            aria-selected={active}
            className={cn(
              "inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors",
              active
                ? isBoard
                  ? cn(BOARD_MEMBER_UI.button, "shadow-none")
                  : "bg-background font-medium text-foreground shadow-xs"
                : "text-muted-foreground hover:bg-background/70 hover:text-foreground",
            )}
          >
            <span>{segment.label}</span>
            <span
              className={cn(
                "tabular-nums text-xs",
                active
                  ? isBoard
                    ? "text-white/95"
                    : "text-muted-foreground"
                  : "text-muted-foreground/80",
              )}
            >
              {segment.count}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

/**
 * HR's "Include Board members" chip. Off by default: Board members are
 * payroll-only and live under Payroll → Board members. Kept in the URL
 * (`includeBoard=1`) like the other filters.
 */
function IncludeBoardChip({
  includeBoard,
  values,
}: {
  includeBoard: boolean;
  values: Record<string, string | undefined>;
}) {
  const { workforceCategory, ...rest } = values;
  const href = includeBoard
    ? peopleCategoryHref(
        workforceCategory === "BOARD" ? undefined : workforceCategory,
        { ...rest, includeBoard: undefined },
      )
    : buildListFilterUrl("/people", {
        ...rest,
        workforceCategory,
        includeBoard: "1",
      });

  return (
    <Link
      href={href}
      role="switch"
      aria-checked={includeBoard}
      data-testid="include-board-chip"
      title="Board members are paid through payroll only and are listed under Payroll → Board members."
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
        includeBoard
          ? cn(BOARD_MEMBER_UI.badge, "font-medium")
          : "border-dashed border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground",
      )}
    >
      {includeBoard ? <X className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
      Include Board members
    </Link>
  );
}

function buildFilterChips(
  filters: EmployeeDirectoryFilters,
  departments: EmployeeDirectoryData["departments"],
): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];

  if (filters.includeBoard) {
    chips.push({
      key: "includeBoard",
      value: "1",
      label: "Board members included",
    });
  }

  if (filters.status) {
    chips.push({
      key: "status",
      value: filters.status,
      label: `Status: ${label(filters.status)}`,
    });
  }

  if (filters.employmentType) {
    chips.push({
      key: "employmentType",
      value: filters.employmentType,
      label: `Type: ${label(filters.employmentType)}`,
    });
  }

  if (filters.workforceCategory) {
    chips.push({
      key: "workforceCategory",
      value: filters.workforceCategory,
      label:
        filters.workforceCategory === "BOARD"
          ? "Board members"
          : filters.workforceCategory === "EMPLOYEE"
            ? "Employees"
            : `Category: ${label(filters.workforceCategory)}`,
    });
  }

  if (filters.departmentId) {
    const department = departments.find(
      (item) => item.id === filters.departmentId,
    );

    chips.push({
      key: "departmentId",
      value: filters.departmentId,
      label: `Department: ${department?.name ?? filters.departmentId}`,
    });
  }

  return chips;
}

type ViewTab = {
  view: EmployeeDirectoryView;
  label: string;
  count?: number;
};

/**
 * People / Departments / Former staff. Switching tab keeps the search and
 * the other filters but drops a status filter (each tab has its own).
 */
function PeopleViewTabs({
  view,
  tabs,
  values,
}: {
  view: EmployeeDirectoryView;
  tabs: ViewTab[];
  values: Record<string, string | undefined>;
}) {
  return (
    <div
      role="tablist"
      aria-label="People views"
      className="flex min-w-0 gap-1 overflow-x-auto border-b border-border"
    >
      {tabs.map((tab) => {
        const active = tab.view === view;
        const href = buildListFilterUrl("/people", {
          ...values,
          status: undefined,
          issue: undefined,
          page: undefined,
          view: tab.view === "people" ? undefined : tab.view,
        });
        return (
          <Link
            key={tab.view}
            href={href}
            role="tab"
            aria-selected={active}
            data-testid={`people-view-${tab.view}`}
            className={cn(
              "-mb-px inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm transition-colors",
              active
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="tabular-nums text-xs text-muted-foreground">
                {tab.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}

type DirectoryGroup = {
  key: string;
  name: string;
  employees: EmployeeDirectoryData["employees"];
};

/** Column widths shared by every department table (the name takes the rest). */
const GROUPED_COLUMN_WIDTHS: Record<string, string> = {
  number: "w-24",
  contractEnd: "w-44",
  hireDate: "w-36",
};

/** Department heading colours, in order down the page (theme tokens). */
const DEPARTMENT_COLOURS = [
  { bar: "bg-dept-1", count: "bg-dept-1/15 text-foreground" },
  { bar: "bg-dept-2", count: "bg-dept-2/15 text-foreground" },
  { bar: "bg-dept-3", count: "bg-dept-3/15 text-foreground" },
  { bar: "bg-dept-4", count: "bg-dept-4/15 text-foreground" },
  { bar: "bg-dept-5", count: "bg-dept-5/15 text-foreground" },
] as const;

function groupByDepartment(
  employees: EmployeeDirectoryData["employees"],
): DirectoryGroup[] {
  const groups = new Map<string, DirectoryGroup>();
  for (const employee of employees) {
    const key = employee.department?.id ?? "none";
    const group = groups.get(key) ?? {
      key,
      name: employee.department?.name ?? "No department",
      employees: [],
    };
    group.employees.push(employee);
    groups.set(key, group);
  }
  // "No department" last; the rest come sorted from the database.
  return [...groups.values()].sort(
    (a, b) => Number(a.key === "none") - Number(b.key === "none"),
  );
}

export function EmployeeDirectory({ page, today }: EmployeeDirectoryProps) {
  const { data, filters, attention, issue, canManage, canSeePayroll, quickView, layout } = page;
  const canIncludeBoard = canManage;
  const includeBoard = Boolean(filters.includeBoard);
  const view = parseEmployeeDirectoryView(filters.view);
  const hasExplicitSort = Boolean(filters.sort || filters.order);
  const viewParam = view === "people" ? undefined : view;
  const filterValues = {
    query: filters.query,
    status: filters.status,
    employmentType: filters.employmentType,
    workforceCategory: filters.workforceCategory,
    departmentId: filters.departmentId,
    sort: hasExplicitSort ? data.sort : undefined,
    order: hasExplicitSort ? data.order : undefined,
    includeBoard: includeBoard ? "1" : undefined,
    view: viewParam,
    issue: view === "attention" ? issue : undefined,
  };
  const tabs: ViewTab[] = [
    { view: "people", label: "People", count: data.summary.current },
    { view: "departments", label: "Departments" },
    ...(canManage
      ? [
          {
            view: "attention" as const,
            label: "Needs attention",
            count: attention ? Object.keys(attention.items).length : undefined,
          },
        ]
      : []),
    { view: "former", label: "Former staff", count: data.summary.former },
  ];

  const listUrl: ListUrlState = {
    basePath: "/people",
    params: { ...filterValues, page: String(data.page) },
  };

  const highlightTokens = directoryHighlightTokens(filters.query ?? "");
  // Under a department heading the Department column says the same thing,
  // and every department's table gets the same column widths so they line up.
  const baseColumns = directoryColumns(highlightTokens, { today })
    .filter((column) => view !== "departments" || column.id !== "department")
    .map((column) =>
      view === "departments" && GROUPED_COLUMN_WIDTHS[column.id]
        ? {
            ...column,
            headerClassName: cn(
              column.headerClassName,
              GROUPED_COLUMN_WIDTHS[column.id],
            ),
          }
        : column,
    );
  const columns = attention
    ? [
        ...baseColumns.filter(
          (column) => column.id !== "contractEnd" && column.id !== "hireDate",
        ),
        attentionColumn(attention, issue),
      ]
    : baseColumns;
  const rowActions = canManage
    ? (employee: EmployeeDirectoryData["employees"][number]) =>
        personActions(employee, { canSeePayroll })
    : undefined;
  const statusOptions = STATUS_OPTIONS.filter((option) =>
    (view === "former"
      ? (FORMER_EMPLOYMENT_STATUSES as readonly string[])
      : (CURRENT_EMPLOYMENT_STATUSES as readonly string[])
    ).includes(option.value),
  );
  const exportHref = buildListFilterUrl("/people/export", filterValues);
  const clearHref = buildListFilterUrl("/people", {
    includeBoard: filterValues.includeBoard,
    view: viewParam,
  });

  const recordHref = (employee: EmployeeDirectoryData["employees"][number]) =>
    isBoardMember(employee.workforceCategory)
      ? boardMemberRecordHref(employee.id)
      : `/people/employees/${employee.id}`;
  const quickViewHref = (employee: EmployeeDirectoryData["employees"][number]) =>
    buildListFilterUrl("/people", { ...filterValues, page: undefined, person: employee.id }, {
      page: data.page > 1 ? data.page : undefined,
    });
  const quickViewColumn: DataTableColumn<EmployeeDirectoryData["employees"][number]> = {
    id: "quickView",
    header: <span className="sr-only">Quick view</span>,
    label: "Quick view",
    headerClassName: "w-14",
    card: "hidden",
    cell: (employee) => (
      <Link
        href={quickViewHref(employee)}
        scroll={false}
        prefetch={false}
        className="relative z-[2] inline-grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Quick view of ${displayNameOf(employee)}`}
        title="Quick view"
        data-testid="quick-view-open"
      >
        <Eye className="size-4" aria-hidden />
      </Link>
    ),
  };
  // No staff at all yet (not a search that found nobody): say how to add the first.
  const noStaffYet = view !== "former" && view !== "attention" && data.summary.current === 0 && !filters.query;
  const emptyState = (
    <HubEmptyState
      message={
        view === "former"
          ? "No former staff match. People who leave or retire are listed here."
          : view === "attention"
            ? "Nothing needs attention. Open items from joining and leaving, probation, documents and contracts show here."
            : noStaffYet
              ? "No people yet. Add the first with New person."
              : "No people found. Adjust the search or filters."
      }
      action={
        noStaffYet ? (
          <Button nativeButton={false} render={<Link href="/people/employees/new" />}>
            <Plus />
            New person
          </Button>
        ) : undefined
      }
    />
  );
  const quickPerson = quickView
    ? data.employees.find((employee) => employee.id === quickView.employeeId)
    : undefined;

  const table = (rows: EmployeeDirectoryData["employees"], caption: string) =>
    layout === "cards" ? (
      <PeopleCardGrid
        employees={rows}
        recordHref={recordHref}
        quickViewHref={quickViewHref}
        today={today}
        empty={emptyState}
      />
    ) : (
    <DataTable
      caption={caption}
      rows={rows}
      getRowId={(employee) => employee.id}
      rowHref={recordHref}
      rowLabel={(employee) => `View ${displayNameOf(employee)}`}
      rowActions={rowActions}
      rowClassName={(employee) => (employee.id === quickView?.employeeId ? SELECTED_ROW_CLASS : undefined)}
      url={listUrl}
      sort={{ field: data.sort, order: data.order }}
      columns={[...columns, quickViewColumn]}
      cardLayout="list"
      fixedLayout={view === "departments"}
      empty={emptyState}
    />
  );

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <PhonePageMenu />
      <PeoplePageHeader
        title="People"
        description={`Staff directory · ${data.summary.current} current staff`}
        actions={
          <div className={PEOPLE_HEADER_ACTIONS_SLOT_CLASS}>
            <Button
              nativeButton={false}
              render={<Link href="/people/employees/new" />}
            >
              <Plus />
              New person
            </Button>
          </div>
        }
      />

      {/* One line that scrolls sideways on a phone. */}
      <div className="flex items-end justify-between gap-x-3 gap-y-2 max-md:overflow-x-auto md:flex-wrap [&>*]:max-md:shrink-0">
        <PeopleViewTabs view={view} tabs={tabs} values={filterValues} />
        {canIncludeBoard ? (
          <IncludeBoardChip includeBoard={includeBoard} values={filterValues} />
        ) : null}
      </div>

      {includeBoard ? (
        <PeopleCategorySwitcher
          selected={filters.workforceCategory}
          summary={data.summary}
          includeBoard={includeBoard}
          values={filterValues}
        />
      ) : null}

      <ListSearchFilters
        basePath="/people"
        clearHref={clearHref}
        openControls
        excelHref={exportHref}
        menuLinks={
          canIncludeBoard
            ? [
                {
                  key: "import",
                  label: "Import people",
                  href: "/people/employees/import",
                },
              ]
            : []
        }
        searchPlaceholder="Search name, number, position, department or email"
        searchValue={filters.query ?? ""}
        values={filterValues}
        chips={buildFilterChips(filters, data.departments)}
        savedViews={{
          listId: "people",
          currentHref: listHref(listUrl),
        }}
        fields={[
          {
            type: "checkbox",
            name: "departmentId",
            label: "Department",
            options: data.departments.map((department) => ({
              value: department.id,
              label: department.name,
            })),
            multi: false,
          },
          {
            type: "checkbox",
            name: "status",
            label: "Status",
            options: statusOptions,
            multi: false,
          },
          {
            type: "checkbox",
            name: "employmentType",
            label: "Employment type",
            options: [...EMPLOYMENT_TYPE_OPTIONS],
            multi: false,
          },
          ...(includeBoard
            ? [
                {
                  type: "checkbox" as const,
                  name: "workforceCategory",
                  label: "Category",
                  options: WORKFORCE_CATEGORY_OPTIONS.map((option) => ({
                    value: option.value,
                    label:
                      option.value === "BOARD"
                        ? "Board member"
                        : option.value === "EMPLOYEE"
                          ? "Employee"
                          : option.label,
                  })),
                  multi: false,
                },
              ]
            : []),
        ]}
      />

      {attention ? (
        <AttentionIssues
          attention={attention}
          issue={issue}
          values={filterValues}
        />
      ) : null}

      <section className="space-y-3" aria-label="Directory">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground" data-testid="people-count">
            {data.total} {data.total === 1 ? "person" : "people"}
            {view === "former" ? " who have left" : ""}
            {view === "attention" ? (issue ? ` · ${ATTENTION_KINDS[issue]}` : " with something open") : ""}
          </p>
          <div className="flex items-center gap-2">
            <PeopleLayoutToggle
              layout={layout}
              hrefs={{
                table: buildListFilterUrl("/people", { ...filterValues, layout: "table" }),
                cards: buildListFilterUrl("/people", { ...filterValues, layout: "cards" }),
              }}
            />
            {layout === "table" ? <span className="hidden md:inline-flex"><DensityToggle /></span> : null}
          </div>
        </div>

        {view === "departments" ? (
          data.employees.length === 0 ? (
            table([], "People directory")
          ) : (
            <div className="space-y-6">
              {groupByDepartment(data.employees).map((group, index) => (
                <section
                  key={group.key}
                  className="space-y-2"
                  data-testid="people-department-group"
                  aria-label={group.name}
                >
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <span
                      aria-hidden
                      className={cn(
                        "h-4 w-1 rounded-full",
                        DEPARTMENT_COLOURS[index % DEPARTMENT_COLOURS.length].bar,
                      )}
                    />
                    {group.name}
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
                        DEPARTMENT_COLOURS[index % DEPARTMENT_COLOURS.length].count,
                      )}
                    >
                      {group.employees.length}
                    </span>
                  </h2>
                  {table(group.employees, `${group.name} people`)}
                </section>
              ))}
            </div>
          )
        ) : (
          <>
            {table(data.employees, "People directory")}
            <Pagination
              url={listUrl}
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              pageSize={data.pageSize}
              itemLabel="person"
              itemLabelPlural="people"
            />
          </>
        )}
      </section>
      {quickView && quickPerson ? (
        <PersonQuickView
          employee={quickPerson}
          quickView={quickView}
          values={{ ...filterValues, page: data.page > 1 ? String(data.page) : undefined }}
          canManage={canManage}
          today={today}
        />
      ) : null}
    </PageShell>
  );
}
