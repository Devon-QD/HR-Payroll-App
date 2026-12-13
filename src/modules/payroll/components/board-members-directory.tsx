import Link from "next/link";
import { Landmark } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { MoneyAmount } from "@/src/components/money-amount";
import {
  CollectionTemplate,
  DataTable,
  DensityToggle,
} from "@/src/components/app/collection";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import { humanizeEnum } from "@/src/lib/format";
import { boardMemberRecordHref } from "@/src/modules/hr/lib/staff-only";
import {
  boardPayeStatusLabel,
  type BoardMemberRow,
  type BoardMembersData,
} from "@/src/modules/payroll/data/get-board-members";

const SORT_ACCESSORS: Record<
  string,
  (row: BoardMemberRow) => string | number | null
> = {
  name: (row) => row.displayName,
  fee: (row) => row.fee,
  paye: (row) => row.payeStatus,
  lastPayslip: (row) => row.lastPayslip?.periodName ?? null,
};

/**
 * Payroll → Board members. Board members are payroll-only payees (owner
 * decision, 2 Dec 2026): name, fee, PAYE status and last payslip.
 */
export function BoardMembersDirectory({
  data,
  sort,
}: {
  data: BoardMembersData;
  sort: { field?: string; order?: string };
}) {
  const sortField =
    sort.field && sort.field in SORT_ACCESSORS ? sort.field : undefined;
  const sortOrder = parseSortOrder(sort.order);
  const rows = sortField
    ? sortRows(data.rows, SORT_ACCESSORS[sortField], sortOrder)
    : data.rows;
  const listUrl: ListUrlState = {
    basePath: "/payroll/board",
    params: {
      sort: sortField,
      order: sortField ? sortOrder : undefined,
    },
  };

  return (
    <CollectionTemplate
      bare
      summary={
        <>
          <span data-testid="board-members-count">
            {data.rows.length} Board member{data.rows.length === 1 ? "" : "s"}
            {data.activeCount !== data.rows.length
              ? ` · ${data.activeCount} active`
              : ""}
          </span>
          <DensityToggle />
        </>
      }
      above={
        <p className="text-pretty text-sm text-muted-foreground">
          Board members are paid through payroll only (PAYE; no NIS or Health
          Surcharge). They have no app login and do not appear in People, the
          structure or HR reports. Pay runs include them as before.
        </p>
      }
    >
      <DataTable
        caption="Board members"
        rows={rows}
        getRowId={(row) => row.employeeId}
        rowHref={(row) => boardMemberRecordHref(row.employeeId)}
        rowLabel={(row) => `View ${row.displayName}`}
        url={listUrl}
        sort={{ field: sortField, order: sortOrder }}
        empty={<HubEmptyState message="No Board members on record." />}
        columns={[
          {
            id: "name",
            header: "Name",
            sortKey: "name",
            card: "title",
            cell: (row) => (
              <span className="inline-flex items-center gap-2 font-medium">
                <Landmark className="size-3.5 text-muted-foreground" aria-hidden />
                {row.displayName}
                {row.employmentStatus !== "ACTIVE" ? (
                  <Badge variant="outline">{humanizeEnum(row.employmentStatus)}</Badge>
                ) : null}
              </span>
            ),
          },
          {
            id: "fee",
            header: "Fee",
            sortKey: "fee",
            defaultOrder: "desc",
            align: "end",
            cell: (row) =>
              row.fee == null ? (
                <span className="text-muted-foreground">
                  {row.currency == null ? "No engagement" : "Not known yet"}
                </span>
              ) : (
                <MoneyAmount
                  value={row.fee}
                  currency={row.currency ?? "TTD"}
                  size="sm"
                  align="end"
                />
              ),
          },
          {
            id: "paye",
            header: "PAYE",
            sortKey: "paye",
            hideBelow: "sm",
            cell: (row) => (
              <Badge variant={row.payeStatus === "PAYE" ? "secondary" : "outline"}>
                {boardPayeStatusLabel(row.payeStatus)}
              </Badge>
            ),
          },
          {
            id: "lastPayslip",
            header: "Last payslip",
            sortKey: "lastPayslip",
            interactive: true,
            cell: (row) =>
              row.lastPayslip ? (
                <Link
                  href={`/payroll/runs/${row.lastPayslip.payRunId}/payslips/${row.lastPayslip.id}`}
                  className="inline-flex flex-wrap items-baseline gap-x-2 text-sm hover:underline"
                >
                  <span>{row.lastPayslip.periodName}</span>
                  <span className="text-muted-foreground">
                    net{" "}
                    <MoneyAmount
                      value={row.lastPayslip.netPay}
                      currency={row.lastPayslip.currency}
                      size="sm"
                    />
                  </span>
                </Link>
              ) : (
                <span className="text-muted-foreground">None yet</span>
              ),
          },
        ]}
      />
    </CollectionTemplate>
  );
}
