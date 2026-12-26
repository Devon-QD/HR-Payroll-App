import Link from "next/link";
import { Fragment } from "react";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import {
  leaveRegisterQuery,
  type LeaveRegisterReport,
} from "@/src/modules/reports/data/get-leave-register-report";
import { LeaveRegisterFilters } from "@/src/modules/reports/components/leave-register-filters";
import {
  ReportEmptyState,
  ReportLayout,
  ReportSummaryGrid,
} from "@/src/modules/reports/components/report-layout";
import { ReportOverflowActions } from "@/src/modules/reports/components/report-overflow-actions";
import {
  ReportTable,
  ReportTableCell,
  ReportTableRow,
} from "@/src/modules/reports/components/report-table";
import {
  AbsenceTimeline,
  BalanceRings,
  CompareBars,
  DepartmentBars,
  MonthlyLeaveBars,
  PaceChart,
  PaidSplit,
  SmallColumns,
} from "@/src/modules/reports/components/leave-charts";
import { FrequencyTiles, PeopleFrequencyTable } from "@/src/modules/reports/components/leave-frequency";
import { BarList } from "@/src/modules/reports/components/insights-charts";
import { LeaveTypeSplit, LeaveTypeTag, typeColour, typeTint } from "@/src/modules/reports/components/leave-type-tag";
import {
  averageOf,
  formatDays,
  groupByType,
  MONTH_LABELS,
  WEEKDAY_LABELS,
  type ReportLeaveType,
} from "@/src/modules/reports/lib/leave-report-math";

function TypeName({ type }: { type: ReportLeaveType | undefined }) {
  return <LeaveTypeTag type={type} />;
}

export function LeaveRegisterReportView({ data }: { data: LeaveRegisterReport }) {
  const query = leaveRegisterQuery(data.filters);
  const typeById = new Map(data.types.map((type) => [type.id, type]));
  const person = data.employee;

  return (
    <ReportLayout
      title="Leave register"
      description={
        person
          ? "One person's leave for a contract year, since their contract started, or any dates: days counted inside the period only."
          : "Approved leave in a period: days counted inside the period only, by person and leave type."
      }
      actions={
        <ReportOverflowActions
          printHref={`/reports/people/leave-register/print?${query}`}
          exportHref={`/reports/people/leave-register/export?${query}`}
        />
      }
      filters={
        <LeaveRegisterFilters
          filters={data.filters}
          employees={data.employees}
          yearOptions={data.yearOptions}
          contracts={data.contracts}
          types={data.types}
        />
      }
    >
      <section className="mb-6 flex flex-wrap items-baseline justify-between gap-2" data-testid="leave-register-period">
        <div>
          <h2 className="text-lg font-semibold text-heading">
            {person ? (
              <Link href={`/people/employees/${person.id}`} className="hover:underline">
                {person.displayName}
              </Link>
            ) : (
              "Everyone"
            )}
          </h2>
          {person ? (
            <p className="text-sm text-muted-foreground">
              {[person.employeeNumber, person.jobTitle, person.departmentName].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">{data.periodLabel}</p>
      </section>

      {data.summaries.some((summary) => summary.yearEnd) ? (
        <div className="mb-6 space-y-2" data-testid="leave-year-end-warning">
          {data.summaries
            .filter((summary) => summary.yearEnd)
            .map((summary) => (
              <p
                key={summary.type.id}
                className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-sm text-warning-ink"
              >
                <strong className="font-semibold">
                  {formatDays(summary.yearEnd!.lost)} {summary.type.name.toLowerCase()} day
                  {summary.yearEnd!.lost === 1 ? "" : "s"}
                </strong>{" "}
                will be lost on {formatDisplayDate(summary.yearEnd!.cycleEnd)} if not taken
                {summary.yearEnd!.carried > 0 ? ` (${formatDays(summary.yearEnd!.carried)} can be carried over)` : ""}.
              </p>
            ))}
        </div>
      ) : null}

      {person ? <PersonOverview data={data} /> : <EveryoneOverview data={data} />}

      {data.rows.length === 0 ? (
        <ReportEmptyState
          message={person ? `No leave for ${person.displayName} in this period.` : "No leave in this period."}
          hint="Change the person, period or leave types above and click Generate report."
        />
      ) : (
        <>
          <FrequencySection data={data} />
          <LeaveRegisterDetail data={data} typeById={typeById} />
        </>
      )}
    </ReportLayout>
  );
}

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-border bg-card p-4 ${className}`}>{children}</div>;
}

function periodWord(data: LeaveRegisterReport): { current: string; previous: string } {
  return data.filters.mode === "year"
    ? { current: "This contract year", previous: "The year before" }
    : { current: "This period", previous: "A year earlier" };
}

function compareRows(data: LeaveRegisterReport) {
  return data.summaries
    .filter((s) => s.used + s.booked > 0 || (s.previousUsed ?? 0) > 0)
    .map((s) => ({ name: s.type.name, colour: s.type.colour, current: s.used + s.booked, previous: s.previousUsed ?? 0 }));
}

function PersonOverview({ data }: { data: LeaveRegisterReport }) {
  const hasBalances = data.summaries.some((s) => s.balance);
  const words = periodWord(data);
  return (
    <div className="mb-8 space-y-6">
      <BalanceRings
        rings={data.summaries
          .filter((s) => s.used + s.booked > 0 || (s.balance && s.balance.entitlement > 0))
          .map((s) => ({
            name: s.type.name,
            colour: s.type.colour,
            used: s.used,
            booked: s.booked,
            left: s.balance ? s.balance.available : null,
            entitlement: s.balance ? s.balance.entitlement + (s.balance.carriedForward ?? 0) + (s.balance.adjustments ?? 0) : null,
          }))}
      />

      {data.summaries.length > 0 ? (
        <section className="space-y-2" data-testid="leave-type-summary">
          <h3 className="text-sm font-semibold text-heading">By leave type</h3>
          <ReportTable
            headers={[
              "Leave type",
              ...(hasBalances ? ["Entitlement", "Carried forward", "Adjustments"] : []),
              "Used",
              "Booked ahead",
              ...(hasBalances ? ["Left"] : []),
              "Times off",
              ...(data.previousPeriod ? [words.previous] : []),
            ]}
          >
            {data.summaries.map((s) => (
              <ReportTableRow key={s.type.id}>
                <ReportTableCell>
                  <TypeName type={s.type} />
                </ReportTableCell>
                {hasBalances ? (
                  <>
                    <ReportTableCell className="tabular-nums">{s.balance ? formatDays(s.balance.entitlement) : "—"}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">{s.balance?.carriedForward != null ? formatDays(s.balance.carriedForward) : "—"}</ReportTableCell>
                    <ReportTableCell className="tabular-nums">{s.balance?.adjustments != null ? formatDays(s.balance.adjustments) : "—"}</ReportTableCell>
                  </>
                ) : null}
                <ReportTableCell className="tabular-nums font-medium text-heading">{formatDays(s.used)}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{formatDays(s.booked)}</ReportTableCell>
                {hasBalances ? (
                  <ReportTableCell className="tabular-nums font-semibold text-heading">{s.balance ? formatDays(s.balance.available) : "—"}</ReportTableCell>
                ) : null}
                <ReportTableCell className="tabular-nums">{s.frequency.timesOff}</ReportTableCell>
                {data.previousPeriod ? <ReportTableCell className="tabular-nums text-muted-foreground">{formatDays(s.previousUsed ?? 0)}</ReportTableCell> : null}
              </ReportTableRow>
            ))}
            <ReportTableRow>
              <ReportTableCell className="font-semibold text-heading">Total</ReportTableCell>
              {hasBalances ? <ReportTableCell colSpan={3} /> : null}
              <ReportTableCell className="tabular-nums font-semibold text-heading">{formatDays(data.totals.used)}</ReportTableCell>
              <ReportTableCell className="tabular-nums font-semibold text-heading">{formatDays(data.totals.booked)}</ReportTableCell>
              {hasBalances ? <ReportTableCell /> : null}
              <ReportTableCell className="tabular-nums font-semibold text-heading">{data.frequency.timesOff}</ReportTableCell>
              {data.previousPeriod ? (
                <ReportTableCell className="tabular-nums text-muted-foreground">
                  {formatDays(data.summaries.reduce((acc, s) => acc + (s.previousUsed ?? 0), 0))}
                </ReportTableCell>
              ) : null}
            </ReportTableRow>
          </ReportTable>
          {!hasBalances && data.filters.mode !== "year" ? (
            <p className="text-xs text-muted-foreground">Entitlement and days left are shown for a contract year.</p>
          ) : null}
        </section>
      ) : null}

      <Panel>
        <MonthlyLeaveBars months={data.months} monthly={data.monthly} types={data.types} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        {data.pace ? (
          <Panel>
            <PaceChart
              points={data.pace.points}
              totalDays={data.pace.totalDays}
              entitlement={data.pace.entitlement}
              periodFrom={data.period.from}
              periodTo={data.period.to}
              evenPaceToday={data.pace.evenPaceToday}
              usedToday={data.pace.usedToday}
            />
          </Panel>
        ) : null}
        {data.previousPeriod ? (
          <Panel>
            <CompareBars rows={compareRows(data)} currentLabel={words.current} previousLabel={words.previous} />
          </Panel>
        ) : null}
      </div>

      <Panel>
        <AbsenceTimeline absences={data.absences} types={data.types} periodFrom={data.period.from} periodTo={data.period.to} months={data.months} />
      </Panel>
    </div>
  );
}

function EveryoneOverview({ data }: { data: LeaveRegisterReport }) {
  const words = periodWord(data);
  const top = [...data.people]
    .sort((a, b) => b.days - a.days)
    .slice(0, 10)
    .map((p) => ({ label: p.displayName, value: p.days, href: `/reports/people/leave-register?employee=${p.employeeId}&mode=range&dateFrom=${data.period.from}&dateTo=${data.period.to}` }));
  return (
    <div className="mb-8 space-y-6">
      <ReportSummaryGrid
        items={[
          { label: "Days used", value: formatDays(data.totals.used) },
          { label: "Booked ahead", value: formatDays(data.totals.booked) },
          { label: "People with leave", value: data.people.length },
          { label: "Times off", value: data.frequency.timesOff },
        ]}
      />
      <Panel>
        <MonthlyLeaveBars months={data.months} monthly={data.monthly} types={data.types} />
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <DepartmentBars departments={data.departments} types={data.types} />
        </Panel>
        <Panel>
          <BarList title="Most days off" rows={top} valueFormat="days" unit=" d" empty="No leave in this period." testId="leave-top-people" />
        </Panel>
        <Panel>
          <PaidSplit paid={data.totals.paidUsed} unpaid={data.totals.unpaidUsed} />
        </Panel>
        {data.previousPeriod ? (
          <Panel>
            <CompareBars rows={compareRows(data)} currentLabel={words.current} previousLabel={words.previous} />
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

function FrequencySection({ data }: { data: LeaveRegisterReport }) {
  const everyone = !data.employee;
  const comparison = everyone && data.people.length > 0
    ? {
        timesOff: averageOf(data.people.map((p) => p.frequency.timesOff)),
        averageLength: averageOf(data.people.map((p) => p.frequency.averageLength)),
      }
    : null;
  return (
    <section className="mb-8 space-y-4" data-testid="leave-frequency-section">
      <div>
        <h3 className="text-base font-semibold text-heading">How often</h3>
        <p className="text-xs text-muted-foreground">
          Back-to-back leave of one type, including across a weekend or public holiday, counts as one time off.
        </p>
      </div>
      <FrequencyTiles
        frequency={data.frequency}
        sick={data.sickFrequency}
        bands={data.bradfordBands}
        showSickPatterns={data.canSeeSickPatterns}
        comparison={comparison}
      />
      {!everyone && data.summaries.filter((s) => s.frequency.timesOff > 0).length > 1 ? (
        <ReportTable headers={["Leave type", "Times off", "Average length", "Shortest – longest", "One-day"]}>
          {data.summaries
            .filter((s) => s.frequency.timesOff > 0)
            .map((s) => (
              <ReportTableRow key={s.type.id}>
                <ReportTableCell>
                  <TypeName type={s.type} />
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{s.frequency.timesOff}</ReportTableCell>
                <ReportTableCell className="tabular-nums">{formatDays(s.frequency.averageLength)} d</ReportTableCell>
                <ReportTableCell className="tabular-nums">
                  {formatDays(s.frequency.shortest)}–{formatDays(s.frequency.longest)} d
                </ReportTableCell>
                <ReportTableCell className="tabular-nums">{s.frequency.oneDay}</ReportTableCell>
              </ReportTableRow>
            ))}
        </ReportTable>
      ) : null}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel>
          <SmallColumns title="How long each time off" labels={data.lengths.map((b) => b.label.replace(" days", "d").replace(" day", "d"))} values={data.lengths.map((b) => b.value)} unit="times" testId="leave-length-spread" />
        </Panel>
        <Panel>
          <SmallColumns
            title="Day of the week"
            note={data.canSeeSickPatterns ? "Days of leave on each weekday" : "Days of leave on each weekday, sick leave left out"}
            labels={WEEKDAY_LABELS}
            values={data.weekdays}
            testId="leave-weekday-spread"
          />
        </Panel>
        <Panel>
          <SmallColumns title="Month of the year" labels={MONTH_LABELS.map((m) => m.slice(0, 1))} values={data.monthOfYear} testId="leave-month-spread" />
        </Panel>
      </div>
      {everyone ? (
        <PeopleFrequencyTable
          people={data.people}
          sickByPerson={data.sickByPerson}
          bands={data.bradfordBands}
          showSickPatterns={data.canSeeSickPatterns}
          query={`mode=range&dateFrom=${data.period.from}&dateTo=${data.period.to}${data.filters.typeIds.map((id) => `&type=${id}`).join("")}`}
        />
      ) : null}
    </section>
  );
}

function LeaveRegisterDetail({
  data,
  typeById,
}: {
  data: LeaveRegisterReport;
  typeById: Map<string, ReportLeaveType>;
}) {
  const everyone = !data.employee;
  const hasDocuments = data.rows.some((row) => row.document && row.document !== "not-needed");
  const headers = [
    ...(everyone ? ["Employee"] : []),
    "Request",
    "Dates",
    "Days in period",
    "Status",
    ...(hasDocuments ? ["Certificate"] : []),
    "Approved",
  ];
  const groups = groupByType(data.rows, data.types);
  return (
    <section className="space-y-3" data-testid="leave-register-detail">
      <h3 className="text-sm font-semibold text-heading">Leave in this period, by leave type</h3>
      <Panel>
        <LeaveTypeSplit items={groups.flatMap((g) => (g.type ? [{ type: g.type, days: g.days }] : []))} />
      </Panel>
      <ReportTable headers={headers}>
        {groups.map((group) => {
          const edge = { boxShadow: `inset 4px 0 0 ${typeColour(group.type)}` };
          return (
            <Fragment key={group.typeId}>
              <tr data-testid="leave-type-group" className="[print-color-adjust:exact]" style={{ background: typeTint(group.type, 9) }}>
                <td colSpan={headers.length} className="py-2.5 pr-4" style={edge}>
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-3">
                    <LeaveTypeTag type={group.type ?? typeById.get(group.typeId)} size="md" />
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {group.rows.length} {group.rows.length === 1 ? "request" : "requests"} ·{" "}
                      <strong className="text-sm font-semibold text-heading">
                        {formatDays(group.days)} {group.days === 1 ? "day" : "days"}
                      </strong>
                    </span>
                  </div>
                </td>
              </tr>
              {group.rows.map((row, index) => {
                const first = (
                  <ReportTableCell style={edge} className="pl-4">
                    {everyone ? (
                      <>
                        <Link
                          href={`/reports/people/leave-register?employee=${row.employeeId}`}
                          className="font-medium hover:underline"
                        >
                          {row.displayName}
                        </Link>
                        <div className="mt-0.5 text-xs text-muted-foreground">{row.employeeNumber}</div>
                      </>
                    ) : (
                      <RequestLink row={row} />
                    )}
                  </ReportTableCell>
                );
                return (
                  <ReportTableRow key={`${row.id}-${index}`}>
                    {first}
                    {everyone ? (
                      <ReportTableCell>
                        <RequestLink row={row} />
                      </ReportTableCell>
                    ) : null}
                    <ReportTableCell className="text-xs">
                      {formatDisplayDate(row.startDate)} → {formatDisplayDate(row.endDate)}
                    </ReportTableCell>
                    <ReportTableCell className="tabular-nums">
                      <span className="font-medium text-heading">{formatDays(row.daysInPeriod)}</span>
                      {row.crossesEdge ? (
                        <div className="text-xs text-muted-foreground">
                          of {formatDays(row.totalDays)}, part of a longer leave
                        </div>
                      ) : null}
                      {row.booked > 0 && row.used > 0 ? (
                        <div className="text-xs text-muted-foreground">{formatDays(row.booked)} still to come</div>
                      ) : null}
                    </ReportTableCell>
                    <ReportTableCell>
                      <Badge variant={row.isApproved ? (row.used > 0 ? "success" : "secondary") : "warning"}>
                        {row.isApproved ? (row.used > 0 ? row.statusLabel : "Booked ahead") : row.statusLabel}
                      </Badge>
                    </ReportTableCell>
                    {hasDocuments ? (
                      <ReportTableCell className="text-xs">
                        {row.document === "attached" ? (
                          <Badge variant="success">Attached</Badge>
                        ) : row.document === "received" ? (
                          <Badge variant="success">Received on paper</Badge>
                        ) : row.document === "waived" ? (
                          <Badge variant="secondary">Waived</Badge>
                        ) : row.document === "missing" ? (
                          <Badge variant="warning">Missing</Badge>
                        ) : (
                          <span className="text-muted-foreground">Not needed</span>
                        )}
                      </ReportTableCell>
                    ) : null}
                    <ReportTableCell className="text-xs text-muted-foreground">
                      {formatDisplayDate(row.approvedAt, { fallback: "—" })}
                      {row.approvedByName ? <div>{row.approvedByName}</div> : null}
                    </ReportTableCell>
                  </ReportTableRow>
                );
              })}
            </Fragment>
          );
        })}
        <tr className="border-t-2 border-border-strong">
          <ReportTableCell className="font-semibold text-heading">Total</ReportTableCell>
          {everyone ? (
            <ReportTableCell className="text-xs text-muted-foreground">{data.totals.requests} requests</ReportTableCell>
          ) : null}
          <ReportTableCell className="text-xs text-muted-foreground">
            {everyone ? null : `${data.totals.requests} requests`}
          </ReportTableCell>
          <ReportTableCell className="tabular-nums font-semibold text-heading">
            {formatDays(data.totals.used + data.totals.booked)}
          </ReportTableCell>
          <ReportTableCell colSpan={hasDocuments ? 3 : 2} className="text-xs text-muted-foreground">
            {formatDays(data.totals.used)} used · {formatDays(data.totals.booked)} booked ahead
          </ReportTableCell>
        </tr>
      </ReportTable>
    </section>
  );
}

function RequestLink({ row }: { row: LeaveRegisterReport["rows"][number] }) {
  return (
    <Link href={`/people/leave/${row.id}`} className="text-sm hover:underline">
      {row.requestNumber ?? "Open request"}
    </Link>
  );
}
