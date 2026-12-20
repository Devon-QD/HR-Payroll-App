import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { SICK_CASE_STATUS_LABELS } from "@/src/modules/hr/lib/sick-register-export";
import {
  SICK_REGISTER_TAB_LABELS,
  SICK_REGISTER_TABS,
  type SickLeavePayRow,
  type SickLeaveSummary,
  type SickRegisterRow,
  type SickRegisterTab,
} from "@/src/modules/hr/lib/sick-register";
import { ReportEmptyState, ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import { ReportPrintTable } from "@/src/modules/reports/components/report-print-table";
import { ReportTable, ReportTableCell, ReportTableRow } from "@/src/modules/reports/components/report-table";
import { reportPrintHref } from "@/src/modules/reports/lib/report-print";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

type Option = { id: string; name: string };
export type SickFilterValues = { from?: string; to?: string; department?: string; policy?: string };

const LABEL = "flex flex-col text-xs font-medium text-muted-foreground";
const SELECT = "mt-1.5 flex h-9 min-w-40 rounded-lg border border-input bg-card px-3 text-sm text-foreground";

const days = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
const date = (iso: string | null) => formatDisplayDate(iso, { fallback: "—" });
const money = (n: number) => formatMoney(n, { fallback: "0.00" });

export function queryOf(values: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function Chip({ name, colour }: { name: string; colour: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden className="size-2.5 shrink-0 rounded-full border border-border" style={{ background: colour ?? "transparent" }} />
      {name}
    </span>
  );
}

function Filters({ values, departments, policies, hidden, dateLabel }: { values: SickFilterValues; departments?: Option[]; policies?: Option[]; hidden?: Record<string, string>; dateLabel: [string, string] }) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3" data-testid="sick-filters">
      {Object.entries(hidden ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className={LABEL}>
        {dateLabel[0]}
        <Input type="date" name="from" defaultValue={values.from} className="mt-1.5" />
      </label>
      <label className={LABEL}>
        {dateLabel[1]}
        <Input type="date" name="to" defaultValue={values.to} className="mt-1.5" />
      </label>
      {departments ? (
        <label className={LABEL}>
          Department
          <select name="department" defaultValue={values.department ?? ""} className={SELECT}>
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {policies && policies.length > 1 ? (
        <label className={LABEL}>
          Policy
          <select name="policy" defaultValue={values.policy ?? ""} className={SELECT}>
            <option value="">All policies</option>
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Button type="submit" variant="secondary">
        Show
      </Button>
    </form>
  );
}

/** People → Leave → Sick leave cases. */
export function SickRegisterView({
  rows,
  counts,
  tab,
  filters,
  departments,
  policies,
  today,
}: {
  rows: SickRegisterRow[];
  counts: Record<SickRegisterTab, number>;
  tab: SickRegisterTab;
  filters: SickFilterValues;
  departments: Option[];
  policies: Option[];
  today: string;
}) {
  const base = "/people/leave/sick-cases";
  const query = { tab, ...filters };
  return (
    <ReportLayout
      title="Sick leave cases"
      description="Every sick leave case: how many days were ordinary and extended, what is not decided yet, the pay class now and what each case needs next. No medical detail is shown here."
      size="xl"
      actions={<ReportOverflowActions printHref={reportPrintHref(base, query)} exportHref={`${base}/export${queryOf(query)}`} />}
      filters={<Filters values={filters} departments={departments} policies={policies} hidden={{ tab }} dateLabel={["Started from", "Started to"]} />}
    >
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Case lists" data-testid="sick-register-tabs">
        {SICK_REGISTER_TABS.map((t) => (
          <Button key={t} size="sm" variant={t === tab ? "default" : "outline"} nativeButton={false} render={<Link href={`${base}${queryOf({ ...filters, tab: t === "open" ? undefined : t })}`} />}>
            {SICK_REGISTER_TAB_LABELS[t]}
            <span className="ml-1 tabular-nums opacity-70">{counts[t]}</span>
          </Button>
        ))}
      </nav>
      {rows.length === 0 ? (
        <ReportEmptyState message="No sick leave cases match." />
      ) : (
        <div data-testid="sick-register">
          <ReportTable headers={["Case", "Employee", "Since", "Ordinary", "Extended", "Not decided", "Pay class now", "Next"]}>
            {rows.map((r) => (
              <ReportTableRow key={r.id}>
                <ReportTableCell>
                  <Link href={`${base}/${r.id}`} className="font-medium hover:underline" data-testid="sick-register-case">
                    {r.caseNumber}
                  </Link>
                  <div className="mt-0.5">
                    <Badge variant={r.status === "CLOSED" ? "secondary" : "outline"}>{SICK_CASE_STATUS_LABELS[r.status]}</Badge>
                  </div>
                </ReportTableCell>
                <ReportTableCell>
                  <div className="font-medium">{r.employeeName}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{[r.employeeNumber, r.departmentName].filter(Boolean).join(" · ")}</div>
                </ReportTableCell>
                <ReportTableCell className="whitespace-nowrap">
                  {date(r.firstDay)}
                  {r.lastDay ? <div className="mt-0.5 text-xs text-muted-foreground">to {date(r.lastDay)}</div> : null}
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{days(r.ordinaryDays)}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{days(r.extendedDays)}</ReportTableCell>
                <ReportTableCell className="tabular-nums">
                  {r.undecidedDays > 0 ? <span className="font-medium text-warning-ink">{days(r.undecidedDays)}</span> : "—"}
                  {r.decisionWaiting ? <div className="mt-0.5 text-xs text-muted-foreground">Decision waiting</div> : null}
                </ReportTableCell>
                <ReportTableCell>{r.payClassNow ? <Chip name={r.payClassNow.name} colour={r.payClassNow.colour} /> : <span className="text-muted-foreground">—</span>}</ReportTableCell>
                <ReportTableCell>
                  {r.next ? (
                    <div data-testid="sick-register-next">
                      <div className={r.next.overdue || r.next.dueOn === today ? "font-medium text-destructive" : undefined}>{r.next.label}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">{r.next.dueOn < today ? `Since ${date(r.next.dueOn)}` : date(r.next.dueOn)}</div>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
          <p className="mt-3 text-xs text-muted-foreground">Ordinary, extended and not-decided days are working days of approved or recorded leave.</p>
        </div>
      )}
    </ReportLayout>
  );
}

/** Reports → People → Sick leave. */
export function SickLeaveReportView({ summary, filters, departments }: { summary: SickLeaveSummary; filters: SickFilterValues; departments: Option[] }) {
  const base = "/reports/people/sick-leave";
  const query = { from: summary.from, to: summary.to, department: filters.department };
  return (
    <ReportLayout
      title="Sick leave"
      description={`${date(summary.from)} to ${date(summary.to)}: ordinary and extended sick days by department, month and pay class. No medical detail.`}
      actions={<ReportOverflowActions printHref={reportPrintHref(base, query)} exportHref={`${base}/export${queryOf(query)}`} />}
      filters={<Filters values={{ ...filters, from: summary.from, to: summary.to }} departments={departments} dateLabel={["From", "To"]} />}
    >
      <ReportSummaryGrid
        items={[
          { label: "People", value: summary.people },
          { label: "Ordinary days", value: days(summary.ordinaryDays) },
          { label: "Extended days", value: days(summary.extendedDays) },
          { label: "Not decided", value: days(summary.undecidedDays) },
          { label: "On extended leave today", value: summary.extendedToday },
        ]}
      />
      {summary.cases === 0 ? (
        <ReportEmptyState message="No sick leave in these dates." />
      ) : (
        <div className="space-y-6" data-testid="sick-leave-report">
          <CalmCard title="By department">
            <ReportTable headers={["Department", "People", "Cases", "Ordinary", "Extended", "Not decided", "Extended today"]}>
              {summary.byDepartment.map((d) => (
                <ReportTableRow key={d.name}>
                  <ReportTableCell className="font-medium">{d.name}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{d.people}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{d.cases}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{days(d.ordinaryDays)}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{days(d.extendedDays)}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{days(d.undecidedDays)}</ReportTableCell>
                  <ReportTableCell className="tabular-nums">{d.extendedToday}</ReportTableCell>
                </ReportTableRow>
              ))}
            </ReportTable>
          </CalmCard>
          <div className="grid gap-6 lg:grid-cols-2">
            <CalmCard title="By month">
              <ReportTable headers={["Month", "Ordinary", "Extended"]}>
                {summary.byMonth.map((m) => (
                  <ReportTableRow key={m.month}>
                    <ReportTableCell>{new Date(`${m.month}-01T00:00:00.000Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">{days(m.ordinaryDays)}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">{days(m.extendedDays)}</ReportTableCell>
                  </ReportTableRow>
                ))}
              </ReportTable>
            </CalmCard>
            <CalmCard title="Extended days by pay class">
              {summary.byPayClass.length === 0 ? (
                <p className="text-sm text-muted-foreground">No extended sick days in these dates.</p>
              ) : (
                <ReportTable headers={["Pay class", "Days"]}>
                  {summary.byPayClass.map((c) => (
                    <ReportTableRow key={c.name}>
                      <ReportTableCell>
                        <Chip name={c.name} colour={c.colour} />
                      </ReportTableCell>
                      <ReportTableCell className="tabular-nums">{days(c.days)}</ReportTableCell>
                    </ReportTableRow>
                  ))}
                </ReportTable>
              )}
            </CalmCard>
          </div>
          <p className="text-xs text-muted-foreground">
            Working days of approved or recorded sick leave in these dates. Each case is in{" "}
            <Link href="/people/leave/sick-cases" className="underline">
              People → Leave → Sick leave cases
            </Link>
            .
          </p>
        </div>
      )}
    </ReportLayout>
  );
}

/** Reports → Payroll → Sick leave pay: what Finance needs to know before and after a pay run. */
export function SickLeavePayView({ rows }: { rows: SickLeavePayRow[] }) {
  const base = "/reports/payroll/sick-leave-pay";
  const total = (key: "undecidedDays" | "toSettle" | "nisToDeduct" | "nisToConfirm") => rows.reduce((sum, r) => sum + r[key], 0);
  return (
    <ReportLayout
      title="Sick leave pay"
      description="Sick leave cases with something for pay: extended days held with no pay until decided, what the next regular payslip settles (back pay is taxed when paid), and NIS sickness benefit still to confirm or take off."
      size="xl"
      actions={<ReportOverflowActions printHref={reportPrintHref(base)} exportHref={`${base}/export`} />}
    >
      <ReportSummaryGrid
        items={[
          { label: "Days held, not decided", value: days(total("undecidedDays")) },
          { label: "Next payslips settle", value: money(total("toSettle")) },
          { label: "NIS claims to confirm", value: total("nisToConfirm") },
          { label: "NIS to take off", value: money(total("nisToDeduct")) },
        ]}
      />
      {rows.length === 0 ? (
        <ReportEmptyState message="No sick leave case has anything for pay to do." />
      ) : (
        <div data-testid="sick-leave-pay">
          <ReportTable headers={["Case", "Employee", "Days held", "Held on posted payslips", "Next payslip settles", "NIS to confirm", "NIS to take off"]}>
            {rows.map((r) => (
              <ReportTableRow key={r.id}>
                <ReportTableCell>
                  <Link href={`/people/leave/sick-cases/${r.id}`} className="font-medium hover:underline">
                    {r.caseNumber}
                  </Link>
                  <div className="mt-0.5 text-xs text-muted-foreground">{SICK_CASE_STATUS_LABELS[r.status]}</div>
                </ReportTableCell>
                <ReportTableCell>
                  <div className="font-medium">{r.employeeName}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{[r.employeeNumber, r.departmentName].filter(Boolean).join(" · ")}</div>
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{r.undecidedDays > 0 ? days(r.undecidedDays) : "—"}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{money(r.heldSoFar)}</ReportTableCell>
                <ReportTableCell className="tabular-nums font-medium">
                  {r.toSettle > 0 ? `${money(r.toSettle)} back` : r.toSettle < 0 ? `${money(-r.toSettle)} overpaid` : "—"}
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{r.nisToConfirm > 0 ? `${r.nisToConfirm} · about ${money(r.nisEstimated)}` : "—"}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{r.nisToDeduct > 0 ? money(r.nisToDeduct) : "—"}</ReportTableCell>
              </ReportTableRow>
            ))}
          </ReportTable>
          <p className="mt-3 text-xs text-muted-foreground">Held days are paid nothing until a pay class is decided. Estimates are a guide; only the confirmed amount from NIS comes off pay.</p>
        </div>
      )}
    </ReportLayout>
  );
}

function cell(value: string | number | null | undefined, kind: string | undefined): string {
  if (value == null || value === "") return "—";
  if (kind === "date") return date(String(value));
  if (kind === "currency") return money(Number(value));
  if (kind === "number" && typeof value === "number") return days(value);
  return String(value);
}

/** The print view: the same tables as the Excel download. */
export function SickTablesPrint({ tables }: { tables: ReportExportTable[] }) {
  return (
    <div className="space-y-8">
      {tables.map((table) => (
        <section key={table.title}>
          {tables.length > 1 ? <h2 className="mb-2 text-sm font-semibold">{table.title}</h2> : null}
          {table.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{table.emptyMessage ?? "Nothing to show."}</p>
          ) : (
            <ReportPrintTable headers={table.columns.map((c) => c.header)}>
              {[...table.rows, ...(table.totalsRow ? [table.totalsRow] : [])].map((row, index) => (
                <tr key={index} className={row === table.totalsRow ? "font-semibold" : undefined}>
                  {table.columns.map((column) => (
                    <td key={column.key} className="border-b border-border py-1.5 pr-3 align-top">
                      {cell(row[column.key], column.kind)}
                    </td>
                  ))}
                </tr>
              ))}
            </ReportPrintTable>
          )}
        </section>
      ))}
    </div>
  );
}
