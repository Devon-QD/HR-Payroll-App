import Link from "next/link";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import type { OrganisationOverview } from "@/src/modules/reports/data/get-organisation-overview";
import type { OverviewMonths } from "@/src/modules/reports/data/get-overview-months";
import { besideMoney, besideMonth, joinedAndLeft, monthName, shortMoney } from "@/src/modules/reports/lib/overview-words";

const card = "rounded-xl border bg-card shadow-card print:break-inside-avoid print:shadow-none";
const soft = "bg-[color-mix(in_srgb,var(--primary)_38%,var(--card))]";

type Bar = { label: string; value: number };

function Tile({ label, value, note, bars, unit }: { label: string; value: string; note: string; bars?: Bar[]; unit: (value: number) => string }) {
  const highest = Math.max(...(bars ?? []).map((bar) => bar.value), 0);
  return (
    <div className={cn(card, "grid grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 px-4.5 py-4")} data-testid="overview-tile">
      <p className="text-sm font-medium text-heading">{label}</p>
      <p className="row-start-2 text-2xl font-semibold text-heading tabular-nums">{value}</p>
      {bars && bars.length > 1 && highest > 0 ? (
        <span
          role="img"
          aria-label={bars.map((bar) => `${bar.label} ${unit(bar.value)}`).join(", ")}
          title={bars.map((bar) => `${bar.label} ${unit(bar.value)}`).join(", ")}
          className="col-start-2 row-span-2 row-start-1 flex h-11 items-end gap-[3px] self-end"
        >
          {bars.map((bar, index) => (
            <span
              key={bar.label}
              className={cn("w-2 rounded-t-[3px]", index === bars.length - 1 ? "bg-primary" : soft)}
              style={{ height: `${Math.max(4, (bar.value / highest) * 100)}%` }}
            />
          ))}
        </span>
      ) : null}
      <p className="col-span-2 mt-1 text-[0.8125rem] leading-snug text-muted-foreground">{note}</p>
    </div>
  );
}

/** Rows of bars with their own column for the figure, so the two never touch. */
function BarList({ title, rows, highlightLast = false }: { title: string; rows: (Bar & { text: string })[]; highlightLast?: boolean }) {
  const highest = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section className={card} aria-label={title}>
      <h2 className="border-b px-5 py-3.5 text-base font-semibold text-heading">{title}</h2>
      <ul className="grid gap-3 px-5 py-4">
        {rows.map((row, index) => (
          <li key={`${row.label}-${index}`} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_3.75rem] items-center gap-4 text-[0.8125rem]">
            <span className="break-words text-heading">{row.label}</span>
            <span aria-hidden>
              <span
                className={cn("block h-3 rounded-r-[3px]", highlightLast && index === rows.length - 1 ? "bg-primary" : soft)}
                style={{ width: `${Math.max(2, (row.value / highest) * 100)}%` }}
              />
            </span>
            <span className="text-right font-semibold text-heading tabular-nums">{row.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Figures({ title, link, items }: { title: string; link?: { href: string; label: string }; items: { label: string; value: number; note: string }[] }) {
  return (
    <section className={card} aria-label={title}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
        <h2 className="text-base font-semibold text-heading">{title}</h2>
        {link ? (
          <Link href={link.href} className="text-sm font-medium text-primary underline-offset-4 hover:underline print:hidden">
            {link.label}
          </Link>
        ) : null}
      </div>
      <dl className="grid divide-x max-sm:divide-x-0 max-sm:divide-y sm:auto-cols-fr sm:grid-flow-col">
        {items.map((item) => (
          <div key={item.label} className="px-5 py-3.5">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="text-xl font-semibold text-heading tabular-nums">{item.value}</dd>
            <dd className="text-xs text-muted-foreground">{item.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const plain = (value: number) => String(Math.round(value * 10) / 10);

export function OrganisationOverviewView({
  data,
  beside,
  organizationName,
  canOpenAssets,
}: {
  data: OrganisationOverview;
  beside: OverviewMonths;
  organizationName: string;
  canOpenAssets: boolean;
}) {
  const { months } = beside;
  const thisMonth = months[months.length - 1]!;
  const lastMonth = months[months.length - 2]!;
  const pay = [...(data.payroll ?? [])].slice(0, 6).reverse();
  const latest = pay.at(-1);
  const before = pay.at(-2);
  const payMonth = (row: { period: string; periodEnd: string }) => (row.periodEnd ? monthName(row.periodEnd.slice(0, 7)) : row.period);
  const leaveNow = beside.leaveDays.at(-1) ?? 0;
  const leaveBefore = beside.leaveDays.at(-2) ?? 0;
  const [firstEnding, ...otherEndings] = beside.contractsEnding;

  return (
    <div className="flex flex-col gap-4" data-testid="organisation-overview">
      <p className="hidden text-lg font-semibold print:block">
        {organizationName} · Board pack · {formatDisplayDate(data.asOf)}
      </p>

      <div className="grid gap-4 sm:grid-cols-2 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none print:grid-cols-4">
        <Tile
          label="Staff"
          value={String(data.people.headcount)}
          note={joinedAndLeft(beside.joined, beside.left, thisMonth)}
          // Today's figure counts people by status, as the list does.
          bars={months.map((month, index) => ({ label: monthName(month), value: index === months.length - 1 ? data.people.headcount : beside.headcount[index]! }))}
          unit={plain}
        />
        {data.payroll ? (
          <Tile
            label={latest ? `Gross pay in ${payMonth(latest)}` : "Gross pay"}
            value={latest ? shortMoney(latest.gross) : "None yet"}
            note={latest ? ((before && besideMoney(latest.gross, before.gross, payMonth(before))) ?? `${latest.payees} people paid, TTD.`) : "No posted pay runs yet."}
            bars={pay.map((row) => ({ label: payMonth(row), value: row.gross }))}
            unit={shortMoney}
          />
        ) : null}
        <Tile
          label={`Leave days in ${monthName(thisMonth)}`}
          value={plain(leaveNow)}
          note={`${besideMonth(leaveNow, leaveBefore, lastMonth)}, so far.`}
          bars={months.map((month, index) => ({ label: monthName(month), value: beside.leaveDays[index]! }))}
          unit={plain}
        />
        <Tile
          label="Contracts ending"
          value={String(data.people.contractsEnding90)}
          note={
            firstEnding
              ? `${firstEnding.name}, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${firstEnding.date}T12:00:00Z`))}${otherEndings.length ? `, and ${otherEndings.length} more` : ""}.`
              : "None in the next 90 days."
          }
          unit={plain}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2 print:grid-cols-2">
        {data.people.byDepartment.length > 0 ? (
          <BarList title="Staff by department" rows={data.people.byDepartment.map((row) => ({ label: row.name, value: row.count, text: String(row.count) }))} />
        ) : null}
        {pay.length > 0 ? (
          <BarList title="Gross pay by month, TTD" highlightLast rows={pay.map((row) => ({ label: payMonth(row), value: row.gross, text: shortMoney(row.gross) }))} />
        ) : null}
        {data.assets ? (
          <Figures
            title="Assets"
            link={canOpenAssets ? { href: "/assets", label: "Open register" } : undefined}
            items={[
              { label: "In the register", value: data.assets.total, note: `${data.assets.assigned} with people` },
              { label: "In repair", value: data.assets.inRepair, note: "Today" },
              { label: "Overdue loans", value: data.assets.overdueLoans, note: beside.overdueLoansBefore === null ? "Today" : besideMonth(data.assets.overdueLoans, beside.overdueLoansBefore, lastMonth) },
            ]}
          />
        ) : null}
        <Figures
          title="Help requests"
          link={{ href: "/messages", label: "Open Messages" }}
          items={[
            { label: "Open", value: data.service.openHelpRequests, note: besideMonth(data.service.openHelpRequests, beside.help.openBefore, lastMonth) },
            { label: `Closed in ${monthName(thisMonth)}`, value: beside.help.closedThisMonth, note: beside.help.usually ?? "None yet" },
          ]}
        />
      </div>
    </div>
  );
}
