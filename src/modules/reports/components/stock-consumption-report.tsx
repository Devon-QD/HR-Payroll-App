import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { StockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import { SPENDING_PERIOD_LABELS, SPENDING_PERIODS } from "@/src/modules/reports/lib/resource-spending";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS, CONSUMPTION_BYS, CONSUMPTION_SORT_LABELS, CONSUMPTION_SORTS, opensAs, type ConsumptionBy } from "@/src/modules/reports/lib/stock-consumption";
import { BarList, MonthColumns, type VizColor } from "@/src/modules/reports/components/insights-charts";
import { inkColour, lastsText, paceText, type ConsumptionDetail, type ShareRow } from "@/src/modules/reports/lib/stock-consumption-detail";

const qty = (n: number) => n.toLocaleString("en-TT", { maximumFractionDigits: 1 });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Ranked bars with each row's share and how many times it was given out. */
function ShareBars({ title, rows, color, empty, unit, testId, inks = false }: { title: string; rows: ShareRow[]; color: VizColor; empty: string; unit: string; testId: string; inks?: boolean }) {
  return (
    <BarList
      title={title}
      testId={testId}
      color={color}
      wideLabels
      empty={empty}
      unit={` ${unit}`}
      rows={rows.slice(0, 10).map((r) => ({
        label: r.label,
        value: r.units,
        color: inks ? (inkColour(r.label) ?? undefined) : undefined,
        note: `${r.share}% · ${r.issues} issue${r.issues === 1 ? "" : "s"}`,
      }))}
    />
  );
}

function Panel({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <section className={`rounded-xl border border-border/70 bg-card p-4 ${wide ? "lg:col-span-2" : ""}`}>{children}</section>;
}

/** Charts and the pace of each item: how much, how often, how fast, and where it went. */
function ConsumptionDetailView({ d }: { d: ConsumptionDetail }) {
  const unit = d.unit ?? "units";
  const topColour = d.byColour.find((r) => r.key !== "-");
  const topDept = d.byDepartment.find((r) => r.key !== "-");
  return (
    <div className="mb-8 space-y-4" data-testid="consumption-detail">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel wide>
          <MonthColumns
            title="Given out each month"
            testId="consumption-monthly"
            months={d.months}
            series={[
              { name: `${unit[0]!.toUpperCase()}${unit.slice(1)} given out`, values: d.monthlyUnits },
              { name: "Issues", values: d.monthlyIssues },
            ]}
            colors={["teal", "blue"]}
            note={`About ${qty(d.perMonth)} ${unit} a month${d.everyDays ? `, an issue ${paceText(d.everyDays, d.issues)}` : ""}.`}
          />
        </Panel>
        <Panel>
          <ShareBars
            title={topColour ? `By colour: ${topColour.label} is used most` : "By colour"}
            testId="consumption-by-colour"
            rows={d.byColour}
            color="teal"
            unit={unit}
            inks
            empty="Nothing given out in this period."
          />
          {d.byColour.every((r) => r.key === "-") && d.units > 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">No colours are recorded on these items. Add a Colour field under Inventory → Settings → Fields and fill it in on each item.</p>
          ) : null}
        </Panel>
        <Panel>
          <ShareBars
            title={topDept ? `By department: ${topDept.label} uses the most` : "By department"}
            testId="consumption-by-department"
            rows={d.byDepartment}
            color="orange"
            unit={unit}
            empty="Nothing given out in this period."
          />
        </Panel>
        <Panel>
          <ShareBars title="By person" testId="consumption-by-person" rows={d.byPerson} color="pink" unit={unit} empty="Nothing was given out to a person in this period." />
        </Panel>
        <Panel>
          <ShareBars title="By machine" testId="consumption-by-machine" rows={d.byMachine} color="amber" unit={unit} empty="Nothing was given out for a machine in this period." />
        </Panel>
      </div>
      <Panel>
        <h2 className="text-sm font-semibold text-heading">How fast each item goes</h2>
        <p className="mb-3 text-xs text-muted-foreground">Per month and how often are over the period shown. Lasts about is the stock on hand now at that pace.</p>
        {d.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing given out in this period.</p>
        ) : (
          <ReportTable headers={["Item", "Given out", "Issues", "How often", "Per month", "Last given out", "On hand", "Lasts about"]}>
            {d.items.map((i) => (
              <ReportTableRow key={i.id}>
                <ReportTableCell>
                  <Link href={`/assets/inventory/items/${i.id}`} className="font-medium hover:underline">
                    {i.name}
                  </Link>
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">
                  {qty(i.units)} {i.units === 1 && i.unit === "units" ? "unit" : i.unit}
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{i.issues}</ReportTableCell>
                <ReportTableCell>{paceText(i.everyDays, i.issues)}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{qty(i.perMonth)}</ReportTableCell>
                <ReportTableCell>{shortDate(i.lastIssued)}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{i.onHand === null ? "—" : qty(i.onHand)}</ReportTableCell>
                <ReportTableCell>{lastsText(i.monthsLeft, i.onHand)}</ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
        )}
      </Panel>
    </div>
  );
}

const PERIOD_LABEL = (p: (typeof SPENDING_PERIODS)[number]) => (p === "all" ? "All time" : SPENDING_PERIOD_LABELS[p]);

export function StockConsumptionReportView({ data }: { data: StockConsumptionReport }) {
  const byItem = data.by === "item";
  const cat = data.category?.id ?? "";
  const onlyParam = data.only ? `${data.only.by}:${data.only.key}` : "";
  const hrefWith = (over: Partial<Record<"period" | "by" | "cat" | "sort" | "only", string>>) => {
    const all = { period: data.period, by: data.by, cat, sort: data.showsCost ? data.sort : "", only: onlyParam, ...over };
    return `/reports/assets/consumption?${new URLSearchParams(Object.entries(all).filter(([, value]) => value)).toString()}`;
  };
  const href = (period: string, by: string, kind: string = cat) => hrefWith({ period, by, cat: kind });
  const open = (by: ConsumptionBy, key: string) => hrefWith({ by: opensAs(by), only: `${by}:${key}` });
  const q = { period: data.period, by: data.by, ...(cat ? { cat } : {}), ...(data.showsCost ? { sort: data.sort } : {}), ...(onlyParam ? { only: onlyParam } : {}) };
  const unit = data.detail.unit ?? "units";
  const labels = CONSUMPTION_BY_LABELS[data.by];
  const headers = [labels.header, ...(byItem ? ["Quantity"] : []), "Issues", "How often", ...(data.showsCost ? ["Value"] : [])];
  return (
    <ReportLayout
      title="Stock consumption"
      description="Stock given out in the period. Reversed issues are left out. Value is at the cost recorded on each issue."
      actions={<ReportOverflowActions printHref={reportPrintHref("/reports/assets/consumption", q)} exportHref={`/reports/assets/consumption/export?${new URLSearchParams(q).toString()}`} />}
      filters={
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Showing <span className="font-medium text-foreground">{data.category ? data.category.name : "all stock"}</span> for{" "}
            <span className="font-medium text-foreground">{spendingRangeLabel(data, "All time")}</span>, table by {labels.grouped.toLowerCase()}.
          </p>
          {data.only ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm" data-testid="consumption-only">
              <span>
                Only <span className="font-semibold">{data.only.label}</span>
              </span>
              {data.only.href ? (
                <Link href={data.only.href} className="text-primary underline-offset-2 hover:underline">
                  Open its page
                </Link>
              ) : null}
              <Link href={hrefWith({ only: "", by: data.only.by })} className="text-primary underline-offset-2 hover:underline">
                Show everything
              </Link>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {SPENDING_PERIODS.map((p) => (
              <Button key={p} nativeButton={false} size="sm" variant={data.period === p ? "default" : "outline"} render={<Link href={href(p, data.by)} />}>
                {PERIOD_LABEL(p)}
              </Button>
            ))}
          </div>
          {data.categories.length > 0 ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of stock">
              <Button nativeButton={false} size="sm" variant={!cat ? "secondary" : "ghost"} aria-pressed={!cat} render={<Link href={href(data.period, data.by, "")} />}>
                All stock
              </Button>
              {data.categories.map((c) => (
                <Button key={c.id} nativeButton={false} size="sm" variant={cat === c.id ? "secondary" : "ghost"} aria-pressed={cat === c.id} render={<Link href={href(data.period, data.by, c.id)} />}>
                  {c.name}
                </Button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Group by">
            {CONSUMPTION_BYS.map((b) => (
              <Button key={b} nativeButton={false} size="sm" variant={data.by === b ? "secondary" : "ghost"} aria-pressed={data.by === b} render={<Link href={href(data.period, b)} />}>
                {CONSUMPTION_BY_LABELS[b].button}
              </Button>
            ))}
          </div>
        </div>
      }
    >
      <ReportSummaryGrid
        items={[
          { label: `${unit[0]!.toUpperCase()}${unit.slice(1)} given out`, value: qty(data.detail.units) },
          { label: "Issues", value: data.totals.issues },
          { label: "Per month", value: qty(data.detail.perMonth) },
          { label: "How often", value: paceText(data.detail.everyDays, data.detail.issues) || "—" },
          ...(data.showsCost ? [{ label: "Value", value: spendingMoney(data.totals.value, "TTD") }] : []),
        ]}
      />
      {data.rows.length > 0 ? <ConsumptionDetailView d={data.detail} /> : null}
      {data.rows.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-heading">Breakdown by {labels.grouped.toLowerCase()}</h2>
          {data.showsCost ? (
            <div className="flex gap-2" role="group" aria-label="Show first">
              {CONSUMPTION_SORTS.map((s) => (
                <Button key={s} nativeButton={false} size="sm" variant={data.sort === s ? "secondary" : "ghost"} aria-pressed={data.sort === s} render={<Link href={hrefWith({ sort: s })} scroll={false} />}>
                  {CONSUMPTION_SORT_LABELS[s]}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {data.rows.length === 0 ? (
        <ReportEmptyState message="No stock was given out in this period." hint="Try a longer period." />
      ) : (
        <ReportTable headers={headers}>
          {data.rows.map((r) => (
            <ReportTableRow key={r.key}>
              <ReportTableCell>
                {/* Opens the row: who used the item, or what this one used. */}
                {r.key === "-" ? (
                  <span className="font-medium">{r.label}</span>
                ) : (
                  <Link href={open(data.by, r.key)} className="font-medium hover:underline">
                    {r.label}
                  </Link>
                )}
                {r.detail ? <div className="mt-0.5 text-xs text-muted-foreground">{r.detail}</div> : null}
              </ReportTableCell>
              {byItem ? (
                <ReportTableCell className="tabular-nums">
                  {(r.quantity ?? 0).toLocaleString("en-TT")} {r.unit?.toLowerCase()}
                </ReportTableCell>
              ) : null}
              <ReportTableCell className="tabular-nums">{r.issues}</ReportTableCell>
              <ReportTableCell>{paceText(r.everyDays, r.issues)}</ReportTableCell>
              {data.showsCost ? <ReportTableCell className="tabular-nums">{spendingMoney(r.value, "TTD")}</ReportTableCell> : null}
            </ReportTableRow>
          ))}
        </ReportTable>
      )}
      {data.equipment?.length ? (
        <section className="mt-8" data-testid="consumption-equipment">
          <h2 className="mb-1 text-sm font-semibold text-heading">Equipment given out by department</h2>
          <p className="mb-3 text-xs text-muted-foreground">Equipment given to people in the same period. Replaced means the person had one of the same kind before and gave it back.</p>
          <ReportTable headers={["Department", "Given out", "Replaced one they had", "How often"]}>
            {data.equipment.map((r) => (
              <ReportTableRow key={r.key}>
                <ReportTableCell className="font-medium">{r.label}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{r.given}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{r.replaced}</ReportTableCell>
                <ReportTableCell>{paceText(r.everyDays, r.given)}</ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
        </section>
      ) : null}
    </ReportLayout>
  );
}
