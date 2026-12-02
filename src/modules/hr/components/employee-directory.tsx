import Link from "next/link";
import { Plus, Undo2, Users, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  ListSearchFilters,
  type ActiveFilterChip,
} from "@/src/components/list-search-filters";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageShell } from "@/src/components/layout/page-shell";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  DataTable,
  DensityToggle,
  Pagination,
  SavedViews,
} from "@/src/components/app/collection";
import { listHref, type ListUrlState } from "@/src/lib/collection-url";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import type {
  EmployeeDirectoryData,
  EmployeeDirectoryFilters,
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
import { directoryColumns, displayNameOf } from "./employee-directory-columns";
import { EmployeeDirectoryLiveSearch } from "./employee-directory-live-search";
import { PeoplePageHeader } from "./people-page-header";

type EmployeeDirectoryProps = {
  data: EmployeeDirectoryData;
  filters: EmployeeDirectoryFilters;
  /** HR (`people.manage`): may show Board members with the chip. */
  canIncludeBoard?: boolean;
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
  values: {
    query?: string;
    status?: string;
    employmentType?: string;
    departmentId?: string;
    show?: string;
    sort?: string;
    order?: string;
    includeBoard?: string;
  },
): string {
  const next = {
    ...values,
    workforceCategory: category,
    show: category ? "all" : values.show === "all" ? "all" : undefined,
  };
  const hasOtherFilters = Boolean(
    next.status ||
      next.employmentType ||
      next.departmentId ||
      next.show === "all" ||
      next.includeBoard ||
      next.query,
  );

  if (!category && !hasOtherFilters) {
    return "/people";
  }

  return buildListFilterUrl("/people", next);
}

function PeopleCategorySwitcher({
  selected,
  summary,
  values,
  includeBoard,
}: {
  selected?: string;
  summary: EmployeeDirectoryData["summary"];
  values: {
    query?: string;
    status?: string;
    employmentType?: string;
    departmentId?: string;
    show?: string;
    sort?: string;
    order?: string;
    includeBoard?: string;
  };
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
                    ? "text-white/80"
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
        show: "all",
      });

  return (
    <Link
      href={href}
      role="switch"
      aria-checked={includeBoard}
      data-testid="include-board-chip"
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

export function EmployeeDirectory({
  data,
  filters,
  canIncludeBoard = false,
}: EmployeeDirectoryProps) {
  const includeBoard = Boolean(filters.includeBoard);
  const hasExplicitSort = Boolean(filters.sort || filters.order);
  const hasBrowseFilters = Boolean(
    filters.status ||
      filters.employmentType ||
      filters.workforceCategory ||
      filters.departmentId ||
      includeBoard ||
      filters.show === "all",
  );
  const filterValues = {
    query: filters.query,
    status: filters.status,
    employmentType: filters.employmentType,
    workforceCategory: filters.workforceCategory,
    departmentId: filters.departmentId,
    show: filters.show === "all" ? "all" : undefined,
    sort: hasExplicitSort ? data.sort : undefined,
    order: hasExplicitSort ? data.order : undefined,
    includeBoard: includeBoard ? "1" : undefined,
  };

  const showAllHref = buildListFilterUrl("/people", {
    status: filters.status,
    employmentType: filters.employmentType,
    workforceCategory: filters.workforceCategory,
    departmentId: filters.departmentId,
    show: "all",
    sort: filterValues.sort,
    order: filterValues.order,
    includeBoard: filterValues.includeBoard,
  });

  const listUrl: ListUrlState = {
    basePath: "/people",
    params: { ...filterValues, page: String(data.page) },
  };

  // Name search uses a client typeahead (partial match as you type).
  // Structured filters / Show all keep the server-rendered directory table.
  const useLiveNameSearch = !hasBrowseFilters;
  const highlightTokens = directoryHighlightTokens(filters.query ?? "");

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <PeoplePageHeader
        title="People"
        description="Search the staff directory. Board members are paid through payroll only and are listed under Payroll → Board members."
        actions={
          <div className={PEOPLE_HEADER_ACTIONS_SLOT_CLASS}>
            <Button
              nativeButton={false}
              render={<Link href="/people/employees/new" />}
            >
              <Plus />
              New person
            </Button>
            <OverflowMenu
              label="People actions"
              items={[
                {
                  key: "leave",
                  label: "Leave",
                  href: "/people/leave",
                },
              ]}
            />
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <PeopleCategorySwitcher
          selected={filters.workforceCategory}
          summary={data.summary}
          includeBoard={includeBoard}
          values={{
            query: filters.query,
            status: filters.status,
            employmentType: filters.employmentType,
            departmentId: filters.departmentId,
            show: filters.show === "all" ? "all" : undefined,
            sort: filterValues.sort,
            order: filterValues.order,
            includeBoard: filterValues.includeBoard,
          }}
        />
        {canIncludeBoard ? (
          <IncludeBoardChip includeBoard={includeBoard} values={filterValues} />
        ) : null}
      </div>

      {useLiveNameSearch ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Type at least 3 letters — name, number, position, or department.
            </p>
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<Link href={showAllHref} />}
            >
              <Users />
              Show all / filters
            </Button>
          </div>

          <EmployeeDirectoryLiveSearch
            initialQuery={filters.query ?? ""}
            showAllHref={showAllHref}
          />
        </div>
      ) : (
        <>
          <div className="space-y-4">
            <ListSearchFilters
              basePath="/people"
              clearHref="/people"
              searchPlaceholder="Name, number, position, or department"
              searchValue={filters.query ?? ""}
              values={filterValues}
              chips={buildFilterChips(filters, data.departments)}
              trailing={
                <SavedViews
                  listId="people"
                  basePath="/people"
                  currentHref={listHref(listUrl)}
                />
              }
              fields={[
                {
                  type: "checkbox",
                  name: "status",
                  label: "Status",
                  options: [...STATUS_OPTIONS],
                  multi: false,
                },
                {
                  type: "checkbox",
                  name: "workforceCategory",
                  label: "Category",
                  options: WORKFORCE_CATEGORY_OPTIONS.filter(
                    (option) => includeBoard || option.value !== "BOARD",
                  ).map((option) => ({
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
                ...(canIncludeBoard
                  ? [
                      {
                        type: "checkbox" as const,
                        name: "includeBoard",
                        label: "Board members",
                        options: [
                          { value: "1", label: "Include Board members" },
                        ],
                        multi: false,
                      },
                    ]
                  : []),
                {
                  type: "checkbox",
                  name: "employmentType",
                  label: "Employment type",
                  options: [...EMPLOYMENT_TYPE_OPTIONS],
                  multi: false,
                },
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
              ]}
            />

            <div className="flex flex-wrap items-center justify-end gap-3">
              <Button
                nativeButton={false}
                variant="outline"
                size="sm"
                render={<Link href="/people" />}
              >
                <Undo2 />
                Back to live search
              </Button>
            </div>
          </div>

          <section className="mt-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-muted-foreground" />
                <SectionHeading>Directory</SectionHeading>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {data.total} matching record
                  {data.total === 1 ? "" : "s"}
                </span>
                <DensityToggle />
              </div>
            </div>

            <DataTable
              caption="People directory"
              rows={data.employees}
              getRowId={(employee) => employee.id}
              rowHref={(employee) =>
                isBoardMember(employee.workforceCategory)
                  ? boardMemberRecordHref(employee.id)
                  : `/people/employees/${employee.id}`
              }
              rowLabel={(employee) => `View ${displayNameOf(employee)}`}
              url={listUrl}
              sort={{ field: data.sort, order: data.order }}
              columns={directoryColumns(highlightTokens)}
              empty={
                <HubEmptyState message="No people found. Adjust the search or filters, or go back to live search." />
              }
            />

            <Pagination
              url={listUrl}
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              pageSize={data.pageSize}
              itemLabel="person"
              itemLabelPlural="people"
            />
          </section>
        </>
      )}
    </PageShell>
  );
}
