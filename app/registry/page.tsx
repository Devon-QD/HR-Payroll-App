import type { Metadata } from "next";
import Link from "next/link";
import { Hash, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, FilterBar, Pagination, type DataTableColumn } from "@/src/components/app/collection";
import { CollectionTemplate } from "@/src/components/app/collection/collection-template";
import { EmptyState } from "@/src/components/app/states/states";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { Term } from "@/src/components/ui/term";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import type { ListUrlState } from "@/src/lib/collection-url";
import { formatDisplayDate } from "@/src/lib/format";
import { getRegisterLookups, listRegister, type RegisterRow } from "@/src/modules/registry/data/get-registry";
import { canOpenRecycleBin, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { RegisterBulkActions } from "@/src/modules/registry/components/register-bulk-actions";
import { parseRegisterParams } from "@/src/modules/registry/lib/register-params";
import { parseRegisterColumns, registerColumnsParam, type RegisterColumnId } from "@/src/modules/registry/lib/register-columns";
import { RegisterColumns, RegisterViews } from "@/src/modules/registry/components/register-views";
import { RegisterMoreMenu, type RegisterMoreItem } from "@/src/modules/registry/components/register-more-menu";
import { listSavedViews } from "@/src/modules/registry/services/registry-saved-views";
import {
  APPROVAL_STATUSES,
  APPROVAL_STATUS_LABELS,
  ISSUANCE_STATUS_LABELS,
  REFERENCE_SOURCES,
  REFERENCE_SOURCE_LABELS,
  coerceApprovalStatus,
  type IssuanceStatus,
} from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Registry" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * One badge for the number itself, plus the approval status only when one
 * applies: issuing a number never implies approval, and "not required" is
 * not worth a second badge on every row.
 */
function StatusBadges({ row }: { row: RegisterRow }) {
  const status = row.issuanceStatus as IssuanceStatus;
  const label = ISSUANCE_STATUS_LABELS[status] ?? row.issuanceStatus;
  const tone =
    status === "CANCELLED" || status === "VOIDED"
      ? "destructive"
      : status === "RESERVED"
        ? "warning"
        : status === "SUPERSEDED" || status === "LAPSED" || status === "IMPORTED"
          ? "secondary"
          : status === "REGISTERED"
            ? "outline"
            : "info";
  const approval = coerceApprovalStatus(row.approvalStatus);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant={tone}>{label}</Badge>
      {approval && approval !== "NOT_REQUIRED" ? <Badge variant="outline">{APPROVAL_STATUS_LABELS[approval]}</Badge> : null}
      {row.legalHold ? (
        <Badge variant="warning">
          <Lock className="size-3" aria-hidden />
          Hold
        </Badge>
      ) : null}
    </span>
  );
}

export default async function RegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const [viewer, raw] = await Promise.all([requireRegistryViewer(), searchParams]);
  const filters = parseRegisterParams(raw);
  const shown = parseRegisterColumns(raw.cols);
  const [{ rows, total, page, totalPages }, lookups, savedViews] = await Promise.all([
    listRegister(viewer, filters),
    getRegisterLookups(viewer.organizationId),
    listSavedViews(viewer),
  ]);
  const name = viewer.settings.displayName;

  const params: Record<string, string | undefined> = {
    query: filters.query || undefined,
    view: filters.view === "all" ? undefined : filters.view,
    status: filters.status === "current" ? undefined : filters.status,
    type: filters.typeIds.join(",") || undefined,
    department: filters.departmentIds.join(",") || undefined,
    category: filters.categoryIds.join(",") || undefined,
    authority: filters.authorityIds.join(",") || undefined,
    source: filters.sources.join(",") || undefined,
    approval: filters.approvalStatuses.join(",") || undefined,
    tag: filters.tag ?? undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
    sort: filters.sort === "date" ? undefined : filters.sort,
    order: filters.sort === "date" && filters.order === "desc" ? undefined : filters.order,
    cols: registerColumnsParam(shown),
  };
  const listUrl: ListUrlState = { basePath: "/registry", params: { ...params, page: page > 1 ? String(page) : undefined } };
  // Switching between All / Mine / Department keeps every filter, status and
  // column choice; only the page goes back to 1.
  const tabHref = (view: string | undefined) => {
    const query = new URLSearchParams(
      Object.entries({ ...params, view }).filter((entry): entry is [string, string] => Boolean(entry[1])),
    );
    const encoded = query.toString();
    return encoded ? `/registry?${encoded}` : "/registry";
  };
  const tabs = [
    { id: "all", label: "Register", view: undefined },
    { id: "mine", label: "My references", view: "mine" },
    ...(viewer.departmentId && (viewer.canViewDepartment || viewer.canViewAll)
      ? [{ id: "department", label: "My department", view: "department" }]
      : []),
  ];
  const statusOptions = [
    ...(viewer.canReserve || viewer.canManage ? [{ value: "reserved", label: "Reserved" }] : []),
    { value: "cancelled", label: "Cancelled & superseded" },
    { value: "archived", label: "Archived" },
    ...(canOpenRecycleBin(viewer) ? [{ value: "bin", label: "Recycle bin" }] : []),
  ];
  const bin = filters.status === "bin";
  const moreItems: RegisterMoreItem[] = [
    ...(viewer.canRegister || viewer.canManage
      ? [{ key: "register", label: "Register an existing number", href: "/registry/new?mode=register" }]
      : []),
    ...((viewer.canReserve || viewer.canManage) && viewer.canGenerate
      ? [{ key: "batch", label: "Reserve or issue several", href: "/registry/new?mode=batch" }]
      : []),
    ...(viewer.canManage ? [{ key: "import", label: "Import from Excel or CSV", href: "/settings/registry/import" }] : []),
  ];
  const canBulk = viewer.canEdit || viewer.canDelete || viewer.canManage || viewer.canCancel;
  const currentQuery = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
  const exportQuery = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => entry[0] !== "cols" && Boolean(entry[1])),
  ).toString();
  const show = (id: RegisterColumnId) => shown.includes(id);
  const dash = <span className="text-muted-foreground">—</span>;

  return (
    <CollectionTemplate
      header={
        <>
          <PageHeader
            title={name}
            description={
              <>
                Official <Term code="REGISTRY_REFERENCE">references</Term> for any matter, with their subjects and
                descriptions. Search by full or partial number, subject or description.
              </>
            }
            actions={
              <PageActionsEnd>
                <RegisterMoreMenu
                  items={[
                    ...moreItems,
                    ...(viewer.canExport
                      ? [
                          {
                            key: "export",
                            label: "Export this list (CSV)",
                            href: `/registry/export${exportQuery ? `?${exportQuery}` : ""}`,
                            download: true,
                          },
                        ]
                      : []),
                  ]}
                />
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
          searchPlaceholder="Search number, subject or tag"
          clearHref={params.view ? `/registry?view=${params.view}` : "/registry"}
          trailing={
            <>
              <RegisterViews views={savedViews} currentQuery={currentQuery} canShare={viewer.canManage} />
              <RegisterColumns shown={shown} currentQuery={currentQuery} />
            </>
          }
          fields={[
            {
              type: "checkbox",
              name: "status",
              label: "Status",
              options: statusOptions,
            },
            {
              type: "checkbox",
              name: "type",
              label: "Reference type",
              multi: true,
              options: lookups.types.map((type) => ({ value: type.id, label: type.name })),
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
              name: "source",
              label: "Source",
              multi: true,
              options: REFERENCE_SOURCES.map((value) => ({ value, label: REFERENCE_SOURCE_LABELS[value] })),
            },
            {
              type: "checkbox",
              name: "authority",
              label: "Authority (issued by or sent to)",
              multi: true,
              options: lookups.destinations.map((row) => ({ value: row.id, label: row.name })),
            },
            {
              type: "checkbox",
              name: "approval",
              label: "Approval status",
              multi: true,
              options: APPROVAL_STATUSES.map((value) => ({ value, label: APPROVAL_STATUS_LABELS[value] })),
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
          {filters.status !== "current" ? (
            <span className="text-muted-foreground">
              {" "}
              · {statusOptions.find((option) => option.value === filters.status)?.label ?? ""}
            </span>
          ) : null}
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
        selection={
          canBulk && !bin
            ? {
                name: "recordIds",
                actions: (
                  <RegisterBulkActions
                    departments={lookups.departments.map((department) => ({ id: department.id, name: department.name }))}
                    canDelete={viewer.canDelete}
                    canArchive={viewer.canManage || viewer.canCancel}
                    archivedView={filters.status === "archived"}
                  />
                ),
              }
            : undefined
        }
        empty={
          <EmptyState
            variant="dashed"
            title={filters.query || total === 0 ? "No references found" : undefined}
            description={
              bin
                ? "The recycle bin is empty. Deleted references appear here with who deleted them and why."
                : filters.query
                ? "Nothing matches that search. Try part of the number or a word from the subject."
                : viewer.canGenerate
                  ? "No references here yet. Start the register with Generate reference."
                  : "No references here yet."
            }
            action={
              !bin && !filters.query && !filters.status && total === 0 && viewer.canGenerate ? (
                <Button nativeButton={false} render={<Link href="/registry/new" />}>
                  <Hash />
                  Generate reference
                </Button>
              ) : undefined
            }
          />
        }
        columns={([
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
            id: "authority",
            header: "Authority",
            hideBelow: "xl",
            cell: (row) =>
              row.issuingAuthority || row.destination ? (
                <span className="flex flex-col text-sm">
                  {row.issuingAuthority ? (
                    <span>
                      <span className="text-muted-foreground">From </span>
                      {row.issuingAuthority.name}
                    </span>
                  ) : null}
                  {row.destination ? (
                    <span>
                      <span className="text-muted-foreground">To </span>
                      {row.destination.name}
                    </span>
                  ) : null}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
          { id: "status", header: "Status", card: "badges", cell: (row) => <StatusBadges row={row} /> },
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
            header: bin ? "Deleted because" : "Generated by",
            hideBelow: "xl",
            cell: (row) =>
              bin ? (
                <span className="line-clamp-2 text-sm">{row.deleteReason}</span>
              ) : (
                row.createdByName ?? <span className="text-muted-foreground">—</span>
              ),
          },
          { id: "recordDate", header: "Dated", nowrap: true, hideBelow: "lg", cell: (row) => (row.recordDate ? formatDisplayDate(row.recordDate) : dash) },
          { id: "officer", header: "Responsible officer", hideBelow: "lg", cell: (row) => row.responsibleOfficer ?? dash },
          { id: "category", header: "Category", hideBelow: "lg", cell: (row) => row.category?.name ?? dash },
          { id: "source", header: "Source", hideBelow: "lg", cell: (row) => REFERENCE_SOURCE_LABELS[row.referenceSource as keyof typeof REFERENCE_SOURCE_LABELS] ?? row.referenceSource },
          { id: "decision", header: "Decision reference", hideBelow: "lg", mono: true, cell: (row) => row.decisionReference ?? dash },
          { id: "tags", header: "Tags", hideBelow: "lg", cell: (row) => (row.tags.length ? row.tags.join(", ") : dash) },
        ] satisfies DataTableColumn<RegisterRow>[]).filter((column) => ["reference", "subject", "status"].includes(column.id) || show(column.id as RegisterColumnId))}
      />
    </CollectionTemplate>
  );
}
