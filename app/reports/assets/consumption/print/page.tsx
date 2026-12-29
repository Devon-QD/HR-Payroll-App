import type { Metadata } from "next";

import {
  ReportPrintEmptyState,
  ReportPrintSection,
  ReportPrintTable,
  ReportPrintTableCell,
  ReportPrintTableRow,
} from "@/src/modules/reports/components/report-print-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { getStockConsumptionReport, parseConsumptionBy, parseConsumptionOnly, parseConsumptionSort } from "@/src/modules/reports/data/get-stock-consumption";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS } from "@/src/modules/reports/lib/stock-consumption";
import { monthLabel } from "@/src/modules/reports/lib/insights-math";
import { lastsText, paceText, type ShareRow } from "@/src/modules/reports/lib/stock-consumption-detail";

const qty = (n: number) => n.toLocaleString("en-TT", { maximumFractionDigits: 1 });

function ShareTable({ title, header, rows, unit }: { title: string; header: string; rows: ShareRow[]; unit: string }) {
  if (rows.length === 0) return null;
  return (
    <ReportPrintSection title={title}>
      <ReportPrintTable headers={[header, `Given out (${unit})`, "Share", "Issues"]}>
        {rows.map((r) => (
          <ReportPrintTableRow key={r.key}>
            <ReportPrintTableCell>{r.label}</ReportPrintTableCell>
            <ReportPrintTableCell>{qty(r.units)}</ReportPrintTableCell>
            <ReportPrintTableCell>{r.share}%</ReportPrintTableCell>
            <ReportPrintTableCell>{r.issues}</ReportPrintTableCell>
          </ReportPrintTableRow>
        ))}
      </ReportPrintTable>
    </ReportPrintSection>
  );
}

export const metadata: Metadata = { title: "Print stock consumption" };
export const dynamic = "force-dynamic";

export default async function StockConsumptionPrintPage({ searchParams }: { searchParams: Promise<{ period?: string; by?: string; cat?: string; sort?: string; only?: string }> }) {
  await requireReportAccess(findReportDefinition("stock-consumption")!);
  const params = await searchParams;
  const data = await getStockConsumptionReport(parseSpendingPeriod(params.period), parseConsumptionBy(params.by), params.cat ?? null, { sort: parseConsumptionSort(params.sort), only: parseConsumptionOnly(params.only) });
  const byItem = data.by === "item";
  const labels = CONSUMPTION_BY_LABELS[data.by];
  const d = data.detail;
  const unit = d.unit ?? "units";
  return (
    <ReportPrintPage title="Stock consumption" metaLines={[spendingRangeLabel(data, "All time"), data.category?.name ?? "All stock", ...(data.only ? [`Only: ${data.only.label}`] : []), `${qty(d.units)} ${unit}, about ${qty(d.perMonth)} a month${d.everyDays ? `, ${paceText(d.everyDays, d.issues)}` : ""}`, labels.button, `${data.totals.issues} issues${data.showsCost ? `, ${spendingMoney(data.totals.value, "TTD")}` : ""}`]}>
      <ReportPrintSection>
        {data.rows.length === 0 ? (
          <ReportPrintEmptyState message="No stock was given out in this period." />
        ) : (
          <ReportPrintTable headers={[labels.header, ...(byItem ? ["Quantity"] : []), "Issues", "How often", ...(data.showsCost ? ["Value"] : [])]}>
            {data.rows.map((r) => (
              <ReportPrintTableRow key={r.key}>
                <ReportPrintTableCell>
                  {r.label}
                  {r.detail ? ` · ${r.detail}` : ""}
                </ReportPrintTableCell>
                {byItem ? (
                  <ReportPrintTableCell>
                    {(r.quantity ?? 0).toLocaleString("en-TT")} {r.unit?.toLowerCase()}
                  </ReportPrintTableCell>
                ) : null}
                <ReportPrintTableCell>{r.issues}</ReportPrintTableCell>
                <ReportPrintTableCell>{paceText(r.everyDays, r.issues)}</ReportPrintTableCell>
                {data.showsCost ? <ReportPrintTableCell>{spendingMoney(r.value, "TTD")}</ReportPrintTableCell> : null}
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        )}
      </ReportPrintSection>
      {data.rows.length > 0 ? (
        <>
          <ReportPrintSection title="Given out each month">
            <ReportPrintTable headers={["Month", `Given out (${unit})`, "Issues"]}>
              {d.months.map((m, i) => (
                <ReportPrintTableRow key={m}>
                  <ReportPrintTableCell>{monthLabel(m, true)}</ReportPrintTableCell>
                  <ReportPrintTableCell>{qty(d.monthlyUnits[i] ?? 0)}</ReportPrintTableCell>
                  <ReportPrintTableCell>{d.monthlyIssues[i] ?? 0}</ReportPrintTableCell>
                </ReportPrintTableRow>
              ))}
            </ReportPrintTable>
          </ReportPrintSection>
          <ShareTable title="By colour" header="Colour" rows={d.byColour} unit={unit} />
          <ShareTable title="By department" header="Department" rows={d.byDepartment} unit={unit} />
          <ShareTable title="By person" header="Person" rows={d.byPerson} unit={unit} />
          <ShareTable title="By machine" header="Machine" rows={d.byMachine} unit={unit} />
          {data.equipment?.length ? (
            <ReportPrintSection title="Equipment given out by department">
              <ReportPrintTable headers={["Department", "Given out", "Replaced one they had", "How often"]}>
                {data.equipment.map((r) => (
                  <ReportPrintTableRow key={r.key}>
                    <ReportPrintTableCell>{r.label}</ReportPrintTableCell>
                    <ReportPrintTableCell>{r.given}</ReportPrintTableCell>
                    <ReportPrintTableCell>{r.replaced}</ReportPrintTableCell>
                    <ReportPrintTableCell>{paceText(r.everyDays, r.given)}</ReportPrintTableCell>
                  </ReportPrintTableRow>
                ))}
              </ReportPrintTable>
            </ReportPrintSection>
          ) : null}
          <ReportPrintSection title="How fast each item goes">
            <ReportPrintTable headers={["Item", "Given out", "Issues", "How often", "Per month", "On hand", "Lasts about"]}>
              {d.items.map((i) => (
                <ReportPrintTableRow key={i.id}>
                  <ReportPrintTableCell>{i.name}</ReportPrintTableCell>
                  <ReportPrintTableCell>
                    {qty(i.units)} {i.unit}
                  </ReportPrintTableCell>
                  <ReportPrintTableCell>{i.issues}</ReportPrintTableCell>
                  <ReportPrintTableCell>{paceText(i.everyDays, i.issues)}</ReportPrintTableCell>
                  <ReportPrintTableCell>{qty(i.perMonth)}</ReportPrintTableCell>
                  <ReportPrintTableCell>{i.onHand === null ? "—" : qty(i.onHand)}</ReportPrintTableCell>
                  <ReportPrintTableCell>{lastsText(i.monthsLeft, i.onHand)}</ReportPrintTableCell>
                </ReportPrintTableRow>
              ))}
            </ReportPrintTable>
          </ReportPrintSection>
        </>
      ) : null}
    </ReportPrintPage>
  );
}
