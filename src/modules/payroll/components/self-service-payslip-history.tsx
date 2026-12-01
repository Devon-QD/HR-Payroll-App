import { Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  DataTable,
  type DataTableColumn,
} from "@/src/components/app/collection";
import type { ListUrlState } from "@/src/lib/collection-url";
import type { SelfServicePayslipHistoryItem } from "@/src/modules/payroll/data/get-stored-payslip";

function runKindLabel(kind: "REGULAR" | "CORRECTION" | "OFF_CYCLE"): string {
  return kind === "CORRECTION"
    ? "Correction"
    : kind === "OFF_CYCLE"
      ? "Off-cycle"
      : "Regular";
}

const AMOUNT_COLUMNS: [
  string,
  string,
  (item: SelfServicePayslipHistoryItem) => number,
][] = [
  ["gross", "Gross", (item) => item.grossPay],
  ["paye", "PAYE", (item) => item.paye],
  ["nis", "NIS", (item) => item.nis],
  ["health", "Health surcharge", (item) => item.healthSurcharge],
  ["net", "Net", (item) => item.netPay],
];

export function SelfServicePayslipHistory({
  items,
  heading = "Payslips",
  emptyMessage = "No posted payslips yet.",
  className,
  listPath = "/me/payslips",
}: {
  items: SelfServicePayslipHistoryItem[];
  /** List route for `?from=` and previous / next payslip. */
  listPath?: string;
  heading?: string;
  emptyMessage?: string;
  className?: string;
}) {
  const listUrl: ListUrlState = { basePath: listPath, params: {} };
  return (
    <section className={className}>
      <div className="mb-4 flex items-center gap-2">
        <Wallet className="size-4 text-muted-foreground" />
        <SectionHeading>{heading}</SectionHeading>
      </div>

      <DataTable
        caption={heading}
        rows={items}
        getRowId={(item) => item.id}
        rowHref={(item) => item.viewHref}
        rowLabel={(item) => `${item.periodName} payslip`}
        url={listUrl}
        empty={<p className="py-6 text-sm text-muted-foreground">{emptyMessage}</p>}
        columns={[
          {
            id: "period",
            header: "Period",
            cell: (item) => (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{item.periodName}</p>
                  {item.runKind !== "REGULAR" ? (
                    <Badge variant="outline">{runKindLabel(item.runKind)}</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.runNumber}
                </p>
              </>
            ),
          },
          ...AMOUNT_COLUMNS.map(
            ([id, header, pick]): DataTableColumn<SelfServicePayslipHistoryItem> => ({
              id,
              header,
              align: "end",
              cell: (item) => (
                <div className="md:flex md:justify-end">
                  <MoneyAmount value={pick(item)} currency={item.currency} size="sm" align="end" />
                </div>
              ),
            }),
          ),
        ]}
      />
    </section>
  );
}
