import type { Metadata } from "next";
import Link from "next/link";
import { Download, Hash } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, FilterBar, Pagination } from "@/src/components/app/collection";
import { CollectionTemplate } from "@/src/components/app/collection/collection-template";
import { EmptyState } from "@/src/components/app/states/states";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import type { ListUrlState } from "@/src/lib/collection-url";
import { formatDisplayDate } from "@/src/lib/format";
import { getRegisterLookups, listRegister, type RegisterRow } from "@/src/modules/registry/data/get-registry";
import { requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { parseRegisterParams } from "@/src/modules/registry/lib/register-params";
import { ADMIN_STATUS_LABELS, coerceAdminStatus } from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Registry" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function IssuanceBadge({ row }: { row: RegisterRow }) {
  if (row.issuanceStatus === "CANCELLED") return <Badge variant="destructive">Cancelled</Badge>;
  if (row.issuanceStatus === "VOIDED") return <Badge variant="destructive">Voided</Badge>;
  if (row.issuanceStatus === "IMPORTED") return <Badge variant="secondary">Imported</Badge>;
  const status = coerceAdminStatus(row.adminStatus);
  return <Badge variant={status === "ISSUED" ? "info" : "outline"}>{status ? ADMIN_STATUS_LABELS[status] : row.adminStatus}</Badge>;
}

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const [viewer, raw] = await Promise.all([requireRegistryViewer(), searchParams]);
  const filters = parseRegisterParams(raw);
  const [{ rows, total, page, totalPages }, lookups] = await Promise.all([
    listRegister(viewer, filters),
    getRegisterLookups(viewer.organizationId),
  ]);
  const name = viewer.settings.displayName;
  const year = new Date().getFullYear();

  const params: Record<string, string | undefined> = {
    query: filters.query || undefined,
    view: filters.view === "all" ? undefined : filters.view,
    type: filters.typeIds.join(",") || undefined,
    department: filters.departmentIds.join(",") || undefined,
    destination: filters.destinationIds.join(",") || undefined,
    category: filters.categoryIds.join(",") || undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
    year: filters.year ? String(filters.year) : undefined,
    sort: filters.sort === "date" ? undefined : filters.sort,
    order: filters.sort === "date" && filters.order === "desc" ? undefined : filters.order,
  };
  const listUrl: ListUrlState = { basePath: "/registry", params: { ...params, page: page > 1 ? String(page) : undefined } };
  const tabHref = (view: string | undefined) => {
    const query = new URLSearchParams();
    if (view) query.set("view", view);
    if (filters.query) query.set("query", filters.query);
    if (filters.typeIds.length) query.set("type", filters.typeIds.join(","));
    const encoded = query.toString();
    return encoded ? `/registry?${encoded}` : "/registry";
  };
  const tabs = [
    { id: "all", label: "Register", view: undefined },
    { id: "mine", label: "My references", view: "mine" },
    ...(viewer.departmentId && (viewer.canViewDepartment || viewer.canViewAll)
      ? [{ id: "department", label: "My department", view: "department" }]
      : []),
    { id: "cancelled", label: "Cancelled & voided", view: "cancelled" },
    { id: "archived", label: "Archived", view: "archived" },
  ];
  const exportQuery = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();

  return (
    <CollectionTemplate
      header={
        <>
          <PageHeader
            title={name}
            description="Official references for any matter, with their subjects and descriptions. Search by full or partial number, subject or description."
            actions={
              <PageActionsEnd>
                {viewer.canExport ? (
                  <Button
                    variant="outline"
                    nativeButton={false}
                    render={<a href={`/registry/export${exportQuery ? `?${exportQuery}` : ""}`} />}
                  >
                    <Download />
                    Export CSV
                  </Button>
                ) : null}
                {viewer.canGenerate ? (
                  <Button nativeButton={false} render={<Link href="/registry/new" />}>
                    <Hash />
                    Generate reference
                  </Button>
                ) : null}
              </PageActionsEnd>
            }
          />
          <WorkspaceEntityTabs
            ariaLabel={`${name} views`}
            tabs={tabs.map((tab) => ({
              id: tab.id,
              href: tabHref(tab.view),
              label: tab.label,
              current: (filters.view === "all" ? "all" : filters.view) === tab.id,
            }))}
          />
        </>
      }
      toolbar={
        <FilterBar
          basePath="/registry"
          values={{ ...params }}
          searchPlaceholder="Reference, subject, description, decision…"
          clearHref={tabHref(params.view)}
          fields={[
            {
              type: "checkbox",
              name: "type",
              label: "Reference type",
              multi: true,
              options: lookups.types.map((type) => ({ value: type.id, label: type.name })),
            },
            {
              type: "checkbox",
              name: "year",
              label: "Year",
              options: [year, year - 1, year - 2].map((value) => ({ value: String(value), label: String(value) })),
            },
            {
              type: "checkbox",
              name: "department",
              label: "Department",
              multi: true,
              options: lookups.departments.map((department) => ({ value: department.id, label: department.name })),
            },
            {
              type: "checkbox",
              name: "destination",
              label: "Destination",
              multi: true,
              options: lookups.destinations.map((row) => ({ value: row.id, label: row.name })),
            },
            {
              type: "checkbox",
              name: "category",
              label: "Category",
              multi: true,
              options: lookups.categories.map((row) => ({ value: row.id, label: row.name })),
            },
            { type: "date", name: "from", label: "Generated from" },
            { type: "date", name: "to", label: "Generated to" },
          ]}
        />
      }
      summary={
        <span>
          {total} reference{total === 1 ? "" : "s"}
        </span>
      }
      pagination={<Pagination url={listUrl} page={page} totalPages={totalPages} total={total} pageSize={25} itemLabel="reference" />}
    >
      <DataTable
        caption={`${name} references`}
        rows={rows}
        getRowId={(row) => row.id}
        rowHref={(row) => `/registry/${row.id}`}
        rowLabel={(row) => `Open ${row.referenceNumber ?? row.subject}`}
        url={listUrl}
        sort={{ field: filters.sort, order: filters.order }}
        empty={
          <EmptyState
            variant="dashed"
            title={filters.query || total === 0 ? "No references found" : undefined}
            description={
              filters.query
                ? "Nothing matches that search. Try part of the number or a word from the subject."
                : viewer.canGenerate
                  ? "No references here yet. Generate one to start the register."
                  : "No references here yet."
            }
          />
        }
        columns={[
          {
            id: "reference",
            header: "Reference",
            sortKey: "reference",
            mono: true,
            nowrap: true,
            cell: (row) => <span className="font-medium">{row.referenceNumber ?? "Draft"}</span>,
          },
          {
            id: "subject",
            header: "Subject",
            sortKey: "subject",
            card: "subtitle",
            cell: (row) => (
              <span className="line-clamp-2">
                {row.subject}
                {row.confidentiality !== "NORMAL" ? (
                  <Badge variant="warning" className="ml-2 align-middle">
                    {row.confidentiality === "RESTRICTED" ? "Restricted" : "Confidential"}
                  </Badge>
                ) : null}
              </span>
            ),
          },
          { id: "type", header: "Type", sortKey: "type", hideBelow: "md", cell: (row) => row.referenceType.name },
          {
            id: "department",
            header: "Department",
            hideBelow: "lg",
            cell: (row) => row.department?.name ?? <span className="text-muted-foreground">—</span>,
          },
          {
            id: "destination",
            header: "Destination",
            hideBelow: "xl",
            cell: (row) => row.destination?.name ?? <span className="text-muted-foreground">—</span>,
          },
          { id: "status", header: "Status", card: "badges", cell: (row) => <IssuanceBadge row={row} /> },
          {
            id: "date",
            header: "Generated",
            sortKey: "date",
            defaultOrder: "desc",
            nowrap: true,
            cell: (row) => formatDisplayDate(row.createdAt),
          },
          {
            id: "by",
            header: "Generated by",
            hideBelow: "xl",
            cell: (row) => row.createdByName ?? <span className="text-muted-foreground">—</span>,
          },
        ]}
      />
    </CollectionTemplate>
  );
}
