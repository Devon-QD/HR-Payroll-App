import { HubEmptyState, HubPanel } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { DataTable, FilterBar } from "@/src/components/app/collection";
import { CollectionTemplate } from "@/src/components/app/collection/collection-template";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  filterReportsForCapabilities,
  REPORT_CATEGORY_LABELS,
  type ReportCategoryId,
  type ReportDefinition,
} from "@/src/modules/reports/lib/report-definitions";

const CATEGORY_ORDER: ReportCategoryId[] = [
  "payroll",
  "people",
  "assets",
  "administration",
];

export type ReportsHubParams = {
  query?: string;
  category?: string;
  sort?: string;
  order?: string;
};

const SORT_ACCESSORS: Record<string, (report: ReportDefinition) => string | number> = {
  title: (report) => report.title,
  category: (report) => CATEGORY_ORDER.indexOf(report.category),
};

function matchesQuery(report: ReportDefinition, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [report.title, report.description, REPORT_CATEGORY_LABELS[report.category]]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function ReportsHub({
  capabilities,
  params = {},
}: {
  capabilities: UserCapabilities;
  params?: ReportsHubParams;
}) {
  const accessible = filterReportsForCapabilities(capabilities);
  const category = CATEGORY_ORDER.find((id) => id === params.category);
  const query = params.query?.trim() ?? "";
  const sortField =
    params.sort && params.sort in SORT_ACCESSORS ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);

  // Default order: by category (payroll → administration), then catalogue order.
  const filtered = accessible.filter(
    (report) =>
      (!category || report.category === category) && matchesQuery(report, query),
  );
  const rows = sortRows(
    filtered,
    SORT_ACCESSORS[sortField ?? "category"],
    sortField ? sortOrder : "asc",
  );

  const listUrl: ListUrlState = {
    basePath: "/reports",
    params: {
      query: query || undefined,
      category,
      sort: sortField,
      order: sortField ? sortOrder : undefined,
    },
  };

  const availableCategories = CATEGORY_ORDER.filter((id) =>
    accessible.some((report) => report.category === id),
  );

  return (
    <CollectionTemplate
      header={
        <PageHeader
          title="Reports"
          description="Operational reports across payroll, people, assets, and administration. Posted payroll totals use frozen payslip snapshots only."
        />
      }
      above={
        <HubPanel className="text-sm text-muted-foreground">
          {capabilities.canAny("reports.view", "administration.view") ? (
            <p className="mb-2">
              <a href="/reports/insights" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="insights-link">
                People and payroll insights
              </a>{" "}
              — 12-month trends: headcount, starters and leavers, turnover, leave, payroll cost and expenses, and what ends soon. Assets and stock have their own insights beside it.
            </p>
          ) : null}
          {capabilities.canAny("reports.view", "administration.view") ? (
            <p className="mb-2">
              <a href="/reports/overview" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="overview-link">
                Organisation overview
              </a>{" "}
              — headcount, leave, payroll totals, service and assets on one page; print it as the Board pack.
            </p>
          ) : null}
          <p>
            Browse reports by payroll, people, assets, or administration. Open
            a report and choose Download Excel for a branded copy. Print and CSV
            are in the menu beside it.
          </p>
        </HubPanel>
      }
      toolbar={
        accessible.length > 0 ? (
          <FilterBar
            basePath="/reports"
            values={listUrl.params}
            searchPlaceholder="Search reports"
            fields={[
              {
                type: "checkbox",
                name: "category",
                label: "Category",
                multi: false,
                options: availableCategories.map((id) => ({
                  value: id,
                  label: REPORT_CATEGORY_LABELS[id],
                })),
              },
            ]}
          />
        ) : null
      }
    >
      <DataTable
        caption="Reports"
        rows={rows}
        getRowId={(report) => report.id}
        rowHref={(report) => report.href}
        rowLabel={(report) => `Open ${report.title}`}
        url={listUrl}
        sort={{ field: sortField, order: sortOrder }}
        empty={
          <HubEmptyState
            message={
              accessible.length === 0
                ? "No reports are available for your role."
                : "No reports match this search."
            }
          />
        }
        columns={[
          {
            id: "title",
            header: "Report",
            sortKey: "title",
            cell: (report) => {
              const Icon = report.icon;
              return (
                <span className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="font-medium">{report.title}</span>
                </span>
              );
            },
          },
          {
            id: "category",
            header: "Category",
            sortKey: "category",
            nowrap: true,
            card: "subtitle",
            cell: (report) => REPORT_CATEGORY_LABELS[report.category],
          },
          {
            id: "description",
            header: "Description",
            hideBelow: "md",
            cellClassName: "text-muted-foreground",
            cell: (report) => report.description,
          },
        ]}
      />
    </CollectionTemplate>
  );
}
