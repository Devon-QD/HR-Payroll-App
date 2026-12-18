import { formatDisplayDate } from "@/src/lib/format";
import type { LeaveRegisterReport } from "@/src/modules/reports/data/get-leave-register-report";
import { BalanceRings, MonthlyLeaveBars } from "@/src/modules/reports/components/leave-charts";
import { BradfordBadge } from "@/src/modules/reports/components/leave-frequency";
import {
  ReportPrintEmptyState,
  ReportPrintMuted,
  ReportPrintSection,
  ReportPrintSummaryGrid,
  ReportPrintTable,
  ReportPrintTableCell,
  ReportPrintTableRow,
} from "@/src/modules/reports/components/report-print-table";
import { formatDays } from "@/src/modules/reports/lib/leave-report-math";

export function leaveRegisterMetaLines(data: LeaveRegisterReport): string[] {
  const lines = [data.periodLabel];
  if (data.employee) {
    lines.unshift(
      [data.employee.employeeNumber, data.employee.jobTitle, data.employee.departmentName].filter(Boolean).join(" · "),
    );
  }
  if (data.filters.typeIds.length > 0) {
    lines.push(`Leave types: ${data.types.filter((t) => data.filters.typeIds.includes(t.id)).map((t) => t.name).join(", ")}`);
  }
  if (data.filters.status === "all") lines.push("Includes leave still waiting for approval");
  return lines;
}

/**
 * Print / PDF. For one person this is a leave statement: balances, the
 * year month by month, every request, then lines for both signatures.
 */
export function LeaveRegisterPrintContent({ data }: { data: LeaveRegisterReport }) {
  const typeById = new Map(data.types.map((t) => [t.id, t]));
  const person = data.employee;
  const hasBalances = data.summaries.some((s) => s.balance);

  return (
    <div className="space-y-2 [&_section]:break-inside-avoid" data-testid="leave-register-print">
      <ReportPrintSummaryGrid
        items={[
          { label: "Days used", value: formatDays(data.totals.used) },
          { label: "Booked ahead", value: formatDays(data.totals.booked) },
          { label: "Times off", value: data.frequency.timesOff },
          { label: "Unpaid days", value: formatDays(data.totals.unpaidUsed) },
        ]}
      />

      {data.summaries.some((s) => s.yearEnd) ? (
        <ReportPrintSection>
          {data.summaries
            .filter((s) => s.yearEnd)
            .map((s) => (
              <p key={s.type.id} className="rounded border border-border px-3 py-2 text-sm">
                {formatDays(s.yearEnd!.lost)} {s.type.name.toLowerCase()} days will be lost on{" "}
                {formatDisplayDate(s.yearEnd!.cycleEnd)} if not taken.
              </p>
            ))}
        </ReportPrintSection>
      ) : null}

      {person ? (
        <ReportPrintSection title="Balances">
          <BalanceRings
            rings={data.summaries
              .filter((s) => s.used + s.booked > 0 || (s.balance && s.balance.entitlement > 0))
              .map((s) => ({
                name: s.type.name,
                slot: s.type.slot,
                used: s.used,
                booked: s.booked,
                left: s.balance ? s.balance.available : null,
                entitlement: s.balance ? s.balance.entitlement + (s.balance.carriedForward ?? 0) + (s.balance.adjustments ?? 0) : null,
              }))}
          />
        </ReportPrintSection>
      ) : null}

      {data.summaries.length > 0 ? (
        <ReportPrintSection title="By leave type">
          <ReportPrintTable
            headers={[
              "Leave type",
              ...(hasBalances ? ["Entitlement", "Carried forward", "Adjustments"] : []),
              "Used",
              "Booked ahead",
              ...(hasBalances ? ["Left"] : []),
              "Times off",
              ...(data.previousPeriod ? ["Year earlier"] : []),
            ]}
            alignRightFrom={1}
          >
            {data.summaries.map((s) => (
              <ReportPrintTableRow key={s.type.id}>
                <ReportPrintTableCell>
                  {s.type.name}
                  {!s.type.isPaid ? <ReportPrintMuted> · unpaid</ReportPrintMuted> : null}
                </ReportPrintTableCell>
                {hasBalances ? (
                  <>
                    <ReportPrintTableCell align="right">{s.balance ? formatDays(s.balance.entitlement) : "—"}</ReportPrintTableCell>
                    <ReportPrintTableCell align="right">{s.balance?.carriedForward != null ? formatDays(s.balance.carriedForward) : "—"}</ReportPrintTableCell>
                    <ReportPrintTableCell align="right">{s.balance?.adjustments != null ? formatDays(s.balance.adjustments) : "—"}</ReportPrintTableCell>
                  </>
                ) : null}
                <ReportPrintTableCell align="right">{formatDays(s.used)}</ReportPrintTableCell>
                <ReportPrintTableCell align="right">{formatDays(s.booked)}</ReportPrintTableCell>
                {hasBalances ? <ReportPrintTableCell align="right">{s.balance ? formatDays(s.balance.available) : "—"}</ReportPrintTableCell> : null}
                <ReportPrintTableCell align="right">{s.frequency.timesOff}</ReportPrintTableCell>
                {data.previousPeriod ? <ReportPrintTableCell align="right">{formatDays(s.previousUsed ?? 0)}</ReportPrintTableCell> : null}
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        </ReportPrintSection>
      ) : null}

      {data.rows.length > 0 ? (
        <ReportPrintSection>
          <MonthlyLeaveBars months={data.months} monthly={data.monthly} types={data.types} />
        </ReportPrintSection>
      ) : null}

      {data.rows.length > 0 ? (
        <ReportPrintSection title="How often">
          <ReportPrintTable headers={["Times off", "Average length", "Shortest – longest", "Average gap", "One-day absences"]} alignRightFrom={0}>
            <ReportPrintTableRow>
              <ReportPrintTableCell align="right">{data.frequency.timesOff}</ReportPrintTableCell>
              <ReportPrintTableCell align="right">{formatDays(data.frequency.averageLength)} d</ReportPrintTableCell>
              <ReportPrintTableCell align="right">
                {formatDays(data.frequency.shortest)}–{formatDays(data.frequency.longest)} d
              </ReportPrintTableCell>
              <ReportPrintTableCell align="right">{data.frequency.averageGap == null ? "—" : `${data.frequency.averageGap} d`}</ReportPrintTableCell>
              <ReportPrintTableCell align="right">
                {data.frequency.oneDay} ({data.frequency.oneDayShare}%)
              </ReportPrintTableCell>
            </ReportPrintTableRow>
          </ReportPrintTable>
          {data.sickFrequency && data.canSeeSickPatterns && person ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Sick leave: {data.sickFrequency.timesOff === 1 ? "1 time off" : `${data.sickFrequency.timesOff} times off`},{" "}
              {formatDays(data.sickFrequency.totalDays)} {data.sickFrequency.totalDays === 1 ? "day" : "days"}, Bradford score{" "}
              <BradfordBadge score={data.sickFrequency.bradford} bands={data.bradfordBands} />. Patterns are a prompt for a
              conversation, not evidence.
            </p>
          ) : null}
        </ReportPrintSection>
      ) : null}

      {!person && data.people.length > 0 ? (
        <ReportPrintSection title="Each person">
          <ReportPrintTable headers={["Employee", "Days", "Times off", "Average length", "One-day"]} alignRightFrom={1}>
            {[...data.people]
              .sort((a, b) => b.days - a.days)
              .map((p) => (
                <ReportPrintTableRow key={p.employeeId}>
                  <ReportPrintTableCell>
                    <div>{p.displayName}</div>
                    <ReportPrintMuted>{[p.employeeNumber, p.departmentName].filter(Boolean).join(" · ")}</ReportPrintMuted>
                  </ReportPrintTableCell>
                  <ReportPrintTableCell align="right">{formatDays(p.days)}</ReportPrintTableCell>
                  <ReportPrintTableCell align="right">{p.frequency.timesOff}</ReportPrintTableCell>
                  <ReportPrintTableCell align="right">{formatDays(p.frequency.averageLength)}</ReportPrintTableCell>
                  <ReportPrintTableCell align="right">{p.frequency.oneDay}</ReportPrintTableCell>
                </ReportPrintTableRow>
              ))}
          </ReportPrintTable>
        </ReportPrintSection>
      ) : null}

      <ReportPrintSection title="Leave in this period">
        {data.rows.length === 0 ? (
          <ReportPrintEmptyState message="No leave in this period." />
        ) : (
          <ReportPrintTable
            headers={[...(person ? [] : ["Employee"]), "Leave type", "Dates", "Days in period", "Status", "Approved"]}
          >
            {data.rows.map((row) => (
              <ReportPrintTableRow key={row.id}>
                {person ? null : (
                  <ReportPrintTableCell>
                    <div>{row.displayName}</div>
                    <ReportPrintMuted>{row.employeeNumber}</ReportPrintMuted>
                  </ReportPrintTableCell>
                )}
                <ReportPrintTableCell>
                  <div>{typeById.get(row.leaveTypeId)?.name ?? "Leave"}</div>
                  <ReportPrintMuted>{row.requestNumber ?? ""}</ReportPrintMuted>
                </ReportPrintTableCell>
                <ReportPrintTableCell>
                  {formatDisplayDate(row.startDate)} → {formatDisplayDate(row.endDate)}
                </ReportPrintTableCell>
                <ReportPrintTableCell align="right">
                  {formatDays(row.daysInPeriod)}
                  {row.crossesEdge ? <ReportPrintMuted> of {formatDays(row.totalDays)}</ReportPrintMuted> : null}
                </ReportPrintTableCell>
                <ReportPrintTableCell>{row.isApproved && row.used === 0 ? "Booked ahead" : row.statusLabel}</ReportPrintTableCell>
                <ReportPrintTableCell>
                  {formatDisplayDate(row.approvedAt, { fallback: "—" })}
                  {row.approvedByName ? <ReportPrintMuted> · {row.approvedByName}</ReportPrintMuted> : null}
                </ReportPrintTableCell>
              </ReportPrintTableRow>
            ))}
          </ReportPrintTable>
        )}
      </ReportPrintSection>

      {person ? (
        <section className="report-print-section mt-10 grid grid-cols-2 gap-10 text-sm" data-testid="leave-statement-signatures">
          {[`Employee: ${person.displayName}`, "For Human Resources"].map((label) => (
            <div key={label}>
              <div className="h-12 border-b border-border-strong" />
              <p className="mt-1 text-foreground">{label}</p>
              <div className="mt-6 h-6 w-40 border-b border-border-strong" />
              <p className="mt-1 text-xs text-muted-foreground">Date</p>
            </div>
          ))}
          <p className="col-span-2 text-xs text-muted-foreground">
            Days are counted inside the period only, from the days each request charged. Balances are as at the date printed above.
          </p>
        </section>
      ) : null}
    </div>
  );
}
