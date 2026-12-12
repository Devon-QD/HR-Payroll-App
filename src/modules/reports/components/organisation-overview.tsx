"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import type { OrganisationOverview } from "@/src/modules/reports/data/get-organisation-overview";

const money = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function Tile({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3" data-testid="overview-tile">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function OrganisationOverviewView({ data, organizationName }: { data: OrganisationOverview; organizationName: string }) {
  const latest = data.payroll?.[0] ?? null;
  const maxGross = Math.max(1, ...(data.payroll ?? []).map((row) => row.gross));
  return (
    <div className="flex flex-col gap-4" data-testid="organisation-overview">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">
            {organizationName} · as of {formatDisplayDate(data.asOf)}
          </p>
          <p className="hidden text-lg font-semibold print:block">Board pack</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <ReportDownloadButton href="/reports/overview/export?format=xlsx" size="sm" />
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden />
            Print Board pack
          </Button>
        </div>
      </div>

      <CalmCard title="People">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <Tile label="Staff" value={data.people.headcount} hint="Active, Board excluded" />
          <Tile label="Started this year" value={data.people.startersThisYear} />
          <Tile label="Left this year" value={data.people.leaversThisYear} />
          <Tile label="On leave today" value={data.people.onLeaveToday} />
          <Tile label="Leave days taken" value={data.people.leaveDaysThisYear} hint="This year" />
          <Tile label="Contracts ending" value={data.people.contractsEnding90} hint="Next 90 days" />
        </div>
        {data.people.byDepartment.length ? (
          <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
            {data.people.byDepartment.map((row) => (
              <li key={row.name} className="flex justify-between border-b py-1">
                <span>{row.name}</span>
                <span className="tabular-nums">{row.count}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </CalmCard>

      {data.payroll ? (
        <CalmCard title="Payroll (totals only)">
          {latest ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Tile label={`Gross · ${latest.period}`} value={money(latest.gross)} hint={`${latest.payees} payees`} />
              <Tile label="PAYE" value={money(latest.paye)} />
              <Tile label="NIS (employee)" value={money(latest.nis)} />
              <Tile label="Net paid" value={money(latest.net)} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No posted pay runs yet.</p>
          )}
          {data.payroll.length > 1 ? (
            <div className="mt-3 space-y-1" aria-label="Gross pay by month">
              {[...data.payroll].reverse().map((row) => (
                <div key={row.periodEnd} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-2 text-xs">
                  <span className="truncate text-muted-foreground">{row.period}</span>
                  <span
                    className="h-2.5 rounded-full bg-primary/70"
                    style={{ width: `${Math.max(2, (row.gross / maxGross) * 100)}%` }}
                  />
                  <span className="text-right tabular-nums">{money(row.gross)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </CalmCard>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <CalmCard title="Service">
          <Tile label="Open help requests" value={data.service.openHelpRequests} />
        </CalmCard>
        {data.assets ? (
          <CalmCard title="Assets">
            <div className="grid grid-cols-2 gap-2.5">
              <Tile label="In the register" value={data.assets.total} hint={`${data.assets.assigned} assigned`} />
              <Tile label="Purchase value" value={money(data.assets.value)} />
              <Tile label="In repair" value={data.assets.inRepair} />
              <Tile label="Overdue loans" value={data.assets.overdueLoans} />
            </div>
          </CalmCard>
        ) : null}
      </div>
    </div>
  );
}
