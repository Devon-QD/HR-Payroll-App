import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { ColourDot, formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import type { UsageReport } from "@/src/modules/consumables/data/get-usage-report";
import { COLOUR_SWATCH, parseColour } from "@/src/modules/consumables/lib/consumable-rules";

const PERIODS = [
  { key: "year", label: "This year" },
  { key: "12m", label: "Last 12 months" },
  { key: "lastmonth", label: "Last month" },
  { key: "lastyear", label: "Last year" },
] as const;

function Bar({ value, max, colour }: { value: number; max: number; colour?: string }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className="h-full rounded-full bg-primary" style={{ width: `${max > 0 ? (value / max) * 100 : 0}%`, ...(colour ? { background: colour } : {}) }} />
    </div>
  );
}

/** Consumables usage: who and what uses most, and what it costs. */
export function UsageReportView({ data, periodKey, query }: { data: UsageReport; periodKey: string; query: string }) {
  const maxMachine = Math.max(1, ...data.machines.map((m) => m.cost || m.units));
  const maxDept = Math.max(1, ...data.departments.map((d) => d.cost || d.units));
  const colourTotal = data.colours.reduce((n, c) => n + c.units, 0);
  const early = data.machines.reduce((n, m) => n + m.early, 0);
  return (
    <ReportLayout
      title="Consumables usage"
      description={`What was used in ${data.period.label.toLowerCase()}: issues less anything taken back. Costs are the average price on the day it went out.`}
      actions={<ReportDownloadButton href={`/reports/assets/consumables-usage/export?${query ? `${query}&` : ""}format=xlsx`} />}
      filters={
        <form className="flex flex-wrap items-end gap-2 text-sm" action="/reports/assets/consumables-usage">
          <nav aria-label="Period" className="flex flex-wrap gap-1">
            {PERIODS.map((p) => (
              <Link
                key={p.key}
                href={`/reports/assets/consumables-usage?period=${p.key}`}
                aria-current={periodKey === p.key ? "page" : undefined}
                className={
                  periodKey === p.key
                    ? "rounded-full border border-primary bg-tint px-3 py-1 font-medium text-primary"
                    : "rounded-full border border-border px-3 py-1 text-muted-foreground hover:bg-muted"
                }
              >
                {p.label}
              </Link>
            ))}
          </nav>
          <input type="hidden" name="period" value="custom" />
          <label className="flex items-center gap-1.5">
            From <input type="date" name="from" defaultValue={data.period.from} className="h-8 rounded-md border border-input bg-card px-2" />
          </label>
          <label className="flex items-center gap-1.5">
            to <input type="date" name="to" defaultValue={data.period.to} className="h-8 rounded-md border border-input bg-card px-2" />
          </label>
          <Button type="submit" size="sm" variant="outline">
            Show
          </Button>
        </form>
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Items used", value: data.total.units },
          { label: "Cost", value: formatMoney(data.total.cost) },
          { label: "Machines", value: data.machines.length },
          { label: "Early swaps", value: early },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <CalmCard title="By machine" meta={<span className="text-xs text-muted-foreground">most expensive first</span>} className="lg:col-span-2">
          {data.machines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing was issued to a machine in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 text-left font-medium">Machine</th>
                    <th className="w-48 py-2" />
                    <th className="py-2 text-right font-medium">Items</th>
                    <th className="py-2 text-right font-medium">Cost</th>
                    <th className="py-2 text-right font-medium">Pages</th>
                    <th className="py-2 text-right font-medium">Per page</th>
                    <th className="py-2 text-right font-medium">Early</th>
                  </tr>
                </thead>
                <tbody>
                  {data.machines.map((m) => (
                    <tr key={m.id} className="border-b border-border last:border-0">
                      <td className="py-2 pr-3">
                        <Link href={`/assets/${m.id}?section=consumables`} className="font-medium hover:underline">
                          {m.label}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{[m.assetNumber, m.place].filter(Boolean).join(" · ")}</span>
                      </td>
                      <td className="py-2 pr-3">
                        <Bar value={m.cost || m.units} max={maxMachine} />
                        <span className="mt-1 flex gap-1">
                          {Object.entries(m.colour).map(([colour, n]) => (
                            <span key={colour} className="inline-flex items-center gap-0.5 text-[0.7rem] text-muted-foreground">
                              <ColourDot colour={colour} />
                              {n}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td className="py-2 text-right tabular-nums">{m.units}</td>
                      <td className="py-2 text-right tabular-nums">{formatMoney(m.cost)}</td>
                      <td className="py-2 text-right tabular-nums">{m.pages === null ? "—" : m.pages.toLocaleString()}</td>
                      <td className="py-2 text-right tabular-nums">{m.costPerPage === null ? "—" : formatMoney(m.costPerPage)}</td>
                      <td className="py-2 text-right">{m.early ? <Badge variant="warning">{m.early}</Badge> : <span className="text-muted-foreground">0</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.hiddenMachines ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Plus {data.hiddenMachines.units} item{data.hiddenMachines.units === 1 ? "" : "s"} ({formatMoney(data.hiddenMachines.cost)}) for machines outside the assets you can see.
                </p>
              ) : null}
            </div>
          )}
        </CalmCard>

        <CalmCard title="By colour">
          {colourTotal === 0 ? (
            <p className="text-sm text-muted-foreground">No coloured supplies used.</p>
          ) : (
            <>
              <div className="flex h-4 overflow-hidden rounded-full" role="img" aria-label={data.colours.map((c) => `${c.label} ${c.units}`).join(", ")}>
                {data.colours.map((c) => {
                  const colour = parseColour(c.colour);
                  return <div key={c.colour} style={{ width: `${(c.units / colourTotal) * 100}%`, background: colour ? COLOUR_SWATCH[colour] : undefined }} />;
                })}
              </div>
              <ul className="mt-3 space-y-1.5 text-sm">
                {data.colours.map((c) => (
                  <li key={c.colour} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <ColourDot colour={c.colour} />
                      {c.label}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      <span className="font-semibold text-foreground">{c.units}</span> ({Math.round((c.units / colourTotal) * 100)}%) · {formatMoney(c.cost)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CalmCard>

        <CalmCard
          title="By department"
          meta={data.budgetYear ? <Link href={`/assets/consumables/setup/budgets?year=${data.budgetYear}`} className="text-xs text-primary hover:underline">Budgets</Link> : null}
        >
          {data.departments.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing used.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {data.departments.map((d) => (
                <li key={d.id ?? "none"}>
                  <div className="flex justify-between gap-2">
                    <span>{d.name}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {d.units} · <span className="font-semibold text-foreground">{formatMoney(d.cost)}</span>
                      {d.budget !== null ? ` of ${formatMoney(d.budget, true)}` : ""}
                    </span>
                  </div>
                  {d.budget !== null ? (
                    <Bar value={Math.min(d.cost, d.budget)} max={d.budget} colour={d.cost > d.budget ? "var(--destructive)" : d.cost > d.budget * 0.85 ? "var(--warning)" : undefined} />
                  ) : (
                    <Bar value={d.cost || d.units} max={maxDept} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </CalmCard>

        <CalmCard title="By item">
          <ul className="divide-y divide-border text-sm">
            {data.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 py-1.5">
                <Link href={`/assets/consumables/${i.id}`} className="flex min-w-0 items-center gap-1.5 hover:underline">
                  <ColourDot colour={i.colour} />
                  <span className="truncate">{i.name}</span>
                </Link>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {i.units} · {formatMoney(i.cost)}
                </span>
              </li>
            ))}
          </ul>
        </CalmCard>

        {data.people.length ? (
          <CalmCard title="By person" meta={<span className="text-xs text-muted-foreground">issued to people directly</span>}>
            <ul className="divide-y divide-border text-sm">
              {data.people.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
                  <Link href={`/people/employees/${p.id}`} className="truncate hover:underline">
                    {p.name}
                  </Link>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {p.units} · {formatMoney(p.cost)}
                  </span>
                </li>
              ))}
            </ul>
          </CalmCard>
        ) : null}
      </div>
    </ReportLayout>
  );
}
