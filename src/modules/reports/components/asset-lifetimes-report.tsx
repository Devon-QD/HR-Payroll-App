import { ReportCompleteness } from "@/src/modules/reports/components/report-completeness";
import Link from "@/src/components/app/link";
import { formatDisplayDate } from "@/src/lib/format";
import { ageText, type LifetimeRow, type Lifetimes } from "@/src/modules/assets/lib/asset-lifetime";
import { BarList } from "@/src/modules/reports/components/insights-charts";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { spendingMoney } from "@/src/modules/reports/components/resource-spending-report";
import { lastsLabel, leftOut, rangeLabel, reasonLabel } from "@/src/modules/reports/lib/asset-lifetimes-export";

/** The page lists this many; the download has them all. */
const NEXT_SHOWN = 25;

function LifeTable({ header, rows }: { header: string; rows: LifetimeRow[] }) {
  return (
    <ReportTable headers={[header, "Retired", "Usually lasts", "Main reason", "In use now"]}>
      {rows.map((r) => (
        <ReportTableRow key={r.key}>
          <ReportTableCell className="font-medium">{r.label}</ReportTableCell>
          <ReportTableCell className="tabular-nums">{r.retired}</ReportTableCell>
          <ReportTableCell className={r.averageDays === null ? "text-muted-foreground" : undefined}>
            {lastsLabel(r)}
            {rangeLabel(r) ? <span className="block text-xs text-muted-foreground">{rangeLabel(r)}</span> : null}
          </ReportTableCell>
          <ReportTableCell>{reasonLabel(r)}</ReportTableCell>
          <ReportTableCell className="tabular-nums">{r.inUse}</ReportTableCell>
        </ReportTableRow>
      ))}
    </ReportTable>
  );
}

function Section({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="mb-8" data-testid={testId}>
      <h2 className="text-sm font-semibold text-heading">{title}</h2>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function AssetLifetimesReportView({ data }: { data: Lifetimes }) {
  const { totals } = data;
  const notes = leftOut(totals);
  return (
    <ReportLayout
      title="How long things last"
      description="How long each kind of asset is used before it is retired, why, and which ones are likely to need replacing next."
      actions={<ReportOverflowActions printHref="/reports/assets/lifetimes/print" exportHref="/reports/assets/lifetimes/export" />}
    >
      <ReportCompleteness details={["purchaseDate"]} />
      <ReportSummaryGrid
        items={[
          { label: "Retired", value: totals.retired },
          { label: "Lost or stolen", value: totals.lost + totals.stolen },
          { label: "Likely next", value: data.next.length },
          ...totals.proceeds.map((p) => ({ label: "Received from sales", value: spendingMoney(p.amount, p.currency) })),
        ]}
      />
      {notes.length > 0 ? (
        <ul className="mb-6 space-y-1 text-sm text-muted-foreground" data-testid="lifetimes-left-out">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {data.kinds.length === 0 && data.reasons.length === 0 ? (
        <ReportEmptyState message="Nothing has been retired yet." hint="When an asset is no longer used, say so on its page. After three of a kind, this report shows how long that kind usually lasts." />
      ) : (
        <>
          <Section title="Likely next" hint="In use, and within 6 months of the age their kind usually lasts, or past it. Soonest first." testId="lifetimes-next">
            {data.next.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing in use is near that age.</p>
            ) : (
              <>
                <ReportTable headers={["Asset", "Kind", "With", "Age", "Usually lasts", "Reaches it"]}>
                  {data.next.slice(0, NEXT_SHOWN).map((r) => (
                    <ReportTableRow key={r.id}>
                      <ReportTableCell>
                        <Link href={`/assets/${r.id}`} className="font-medium hover:underline">
                          {r.label}
                        </Link>
                      </ReportTableCell>
                      <ReportTableCell>{r.kind}</ReportTableCell>
                      <ReportTableCell>{[r.holder, r.department].filter(Boolean).join(" · ") || "—"}</ReportTableCell>
                      <ReportTableCell>{ageText(r.ageDays)}</ReportTableCell>
                      <ReportTableCell>{ageText(r.usualDays)}</ReportTableCell>
                      <ReportTableCell>{formatDisplayDate(r.dueOn)}</ReportTableCell>
                    </ReportTableRow>
                  ))}
                </ReportTable>
                {data.next.length > NEXT_SHOWN ? <p className="mt-2 text-xs text-muted-foreground">{data.next.length - NEXT_SHOWN} more in the Excel download.</p> : null}
              </>
            )}
          </Section>
          <Section title="By kind" testId="lifetimes-kinds">
            <LifeTable header="Kind" rows={data.kinds} />
          </Section>
          <Section title="By department" hint="The one that changes its equipment fastest comes first." testId="lifetimes-departments">
            <LifeTable header="Department" rows={data.departments} />
          </Section>
          <section className="rounded-xl border border-border/70 bg-card p-4">
            <BarList title="Why things stop being used" testId="lifetimes-reasons" color="teal" empty="No reasons yet." rows={data.reasons.map((r) => ({ label: r.label, value: r.count }))} />
          </section>
        </>
      )}
    </ReportLayout>
  );
}
