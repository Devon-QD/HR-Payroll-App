import { formatDays, groupByType } from "@/src/modules/reports/lib/leave-report-math";
import type { LeaveRegisterReport } from "@/src/modules/reports/data/get-leave-register-report";
import type { ReportExportMetadataLine, ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

function metadata(data: LeaveRegisterReport): ReportExportMetadataLine[] {
  const typeNames = data.filters.typeIds.length
    ? data.types.filter((t) => data.filters.typeIds.includes(t.id)).map((t) => t.name).join(", ")
    : "All types";
  return [
    { label: "Employee", value: data.employee ? `${data.employee.displayName} (${data.employee.employeeNumber})` : "Everyone" },
    { label: "Period", value: data.periodLabel },
    { label: "From", value: data.period.from },
    { label: "To", value: data.period.to },
    { label: "Leave types", value: typeNames },
    { label: "Status", value: data.filters.status === "all" ? "Approved, recorded and waiting" : "Approved and recorded" },
  ];
}

/** Leave type colours for Excel: the light-mode --viz-1..5 (app/globals.css). */
const SLOT_HEX = ["#2a78d6", "#eb6834", "#00b894", "#f2a600", "#ee7fac"];

function typeHex(type: { slot: number } | undefined): string {
  return type && type.slot >= 0 ? SLOT_HEX[type.slot]! : "#8a94a6";
}

/** The year's balance written out, e.g. "15 + 2 carried − 5 used − 4 booked = 8 left". */
function balanceSum(
  balance: { entitlement: number; carriedForward: number | null; adjustments: number | null; expired: number | null; available: number },
  used: number,
  booked: number,
): string {
  const parts = [`${formatDays(balance.entitlement)} entitlement`];
  if (balance.carriedForward) parts.push(`+ ${formatDays(balance.carriedForward)} carried`);
  if (balance.adjustments) parts.push(`${balance.adjustments < 0 ? "−" : "+"} ${formatDays(Math.abs(balance.adjustments))} adjusted`);
  if (balance.expired) parts.push(`− ${formatDays(balance.expired)} expired`);
  parts.push(`− ${formatDays(used)} used`);
  if (booked) parts.push(`− ${formatDays(booked)} booked`);
  const adds =
    balance.entitlement + (balance.carriedForward ?? 0) + (balance.adjustments ?? 0) - (balance.expired ?? 0) - used - booked;
  // Only write it as a sum when it adds up; otherwise give the figures as they are.
  if (Math.abs(adds - balance.available) < 0.005) return `${parts.join(" ")} = ${formatDays(balance.available)} left`;
  return [
    `${formatDays(balance.entitlement)} entitlement`,
    balance.carriedForward ? `${formatDays(balance.carriedForward)} carried` : null,
    balance.adjustments ? `${formatDays(balance.adjustments)} adjusted` : null,
    `${formatDays(balance.available)} left`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The leave register download. CSV gets the leave lines; Excel gets every
 * table as its own sheet: leave lines, then the summary by type.
 */
export function buildLeaveRegisterExportTables(data: LeaveRegisterReport): ReportExportTable[] {
  const typeById = new Map(data.types.map((t) => [t.id, t]));
  const everyone = !data.employee;

  const hasBalances = data.summaries.some((s) => s.balance);
  const groups = groupByType(data.rows, data.types);
  const summaryById = new Map(data.summaries.map((s) => [s.type.id, s]));
  const lines: ReportExportTable = {
    title: data.employee ? `Leave register · ${data.employee.displayName}` : "Leave register",
    sheetName: "Leave",
    groups: { leaveTypeName: "Leave type", requestNumber: "Request", startDate: "Dates", daysInPeriod: "Days", status: "Approval" },
    sumColumns: ["daysInPeriod", "used", "booked"],
    emptyMessage: "No leave in this period.",
    metadata: metadata(data),
    columns: [
      { header: "Leave type", key: "leaveTypeName", width: 22 },
      { header: "Paid", key: "paidLabel", width: 8 },
      { header: "Request #", key: "requestNumber", width: 14 },
      ...(everyone
        ? [
            { header: "Employee #", key: "employeeNumber", width: 12 },
            { header: "Employee", key: "displayName", width: 22 },
            { header: "Department", key: "departmentName", width: 18 },
          ]
        : []),
      { header: "Start", key: "startDate", kind: "date", width: 12 },
      { header: "End", key: "endDate", kind: "date", width: 12 },
      { header: "Days in period", key: "daysInPeriod", kind: "number", width: 12 },
      { header: "Used", key: "used", kind: "number", width: 9 },
      { header: "Booked ahead", key: "booked", kind: "number", width: 12 },
      { header: "Request total", key: "totalDays", kind: "number", width: 12 },
      { header: "Status", key: "status", width: 18 },
      { header: "Approved", key: "approvedAt", kind: "datetime", width: 18 },
      { header: "Approved by", key: "approvedByName", width: 20 },
      ...(hasBalances ? [{ header: "Balance for the year", key: "balance", width: 42 }] : []),
    ],
    rows: groups.flatMap((group) => group.rows).map((row) => ({
      leaveTypeName: typeById.get(row.leaveTypeId)?.name ?? "",
      paidLabel: typeById.get(row.leaveTypeId)?.isPaid === false ? "Unpaid" : "Paid",
      requestNumber: row.requestNumber ?? "",
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName ?? "",
      startDate: row.startDate,
      endDate: row.endDate,
      daysInPeriod: row.daysInPeriod,
      used: row.used,
      booked: row.booked,
      totalDays: row.totalDays,
      status: row.statusLabel,
      approvedAt: row.approvedAt ?? "",
      approvedByName: row.approvedByName ?? "",
      balance: "",
    })),
    rowAccents: groups.flatMap((group) => group.rows.map(() => typeHex(group.type))),
    // One total line per leave type, under the list, before the grand total.
    subtotalRows: groups.length > 1 || hasBalances
      ? groups.map((group) => {
          const summary = summaryById.get(group.typeId);
          const used = group.rows.reduce((sum, row) => sum + row.used, 0);
          const booked = group.rows.reduce((sum, row) => sum + row.booked, 0);
          return {
            leaveTypeName: `${group.type?.name ?? "Leave"} total`,
            paidLabel: group.type?.isPaid === false ? "Unpaid" : "Paid",
            requestNumber: `${group.rows.length} ${group.rows.length === 1 ? "request" : "requests"}`,
            daysInPeriod: group.days,
            used: Number(formatDays(used)),
            booked: Number(formatDays(booked)),
            balance: summary?.balance ? balanceSum(summary.balance, used, booked) : "",
          };
        })
      : [],
    subtotalAccents: groups.map((group) => typeHex(group.type)),
  };

  const summary: ReportExportTable = {
    title: "Summary by leave type",
    sheetName: "Summary",
    emptyMessage: "No leave in this period.",
    metadata: metadata(data),
    sumColumns: ["used", "booked"],
    columns: [
      { header: "Leave type", key: "name", width: 20 },
      { header: "Paid", key: "paid", width: 8 },
      ...(hasBalances
        ? [
            { header: "Entitlement", key: "entitlement", kind: "number" as const, width: 12 },
            { header: "Carried forward", key: "carriedForward", kind: "number" as const, width: 14 },
            { header: "Adjustments", key: "adjustments", kind: "number" as const, width: 12 },
          ]
        : []),
      { header: "Used", key: "used", kind: "number", width: 10 },
      { header: "Booked ahead", key: "booked", kind: "number", width: 12 },
      ...(hasBalances ? [{ header: "Left", key: "available", kind: "number" as const, width: 10 }] : []),
      { header: "Times off", key: "timesOff", kind: "integer", width: 10 },
      { header: "Average length", key: "averageLength", kind: "number", width: 13 },
      ...(data.previousPeriod ? [{ header: "Year earlier", key: "previousUsed", kind: "number" as const, width: 12 }] : []),
    ],
    rows: data.summaries.map((s) => ({
      name: s.type.name,
      paid: s.type.isPaid ? "Paid" : "Unpaid",
      entitlement: s.balance?.entitlement ?? "",
      carriedForward: s.balance?.carriedForward ?? "",
      adjustments: s.balance?.adjustments ?? "",
      used: s.used,
      booked: s.booked,
      available: s.balance?.available ?? "",
      timesOff: s.frequency.timesOff,
      averageLength: s.frequency.averageLength,
      previousUsed: s.previousUsed ?? "",
    })),
    rowAccents: data.summaries.map((s) => typeHex(s.type)),
  };

  const monthTypes = data.types.filter((t) => data.monthly.some((m) => m.typeId === t.id));
  const months: ReportExportTable = {
    title: "Month by month",
    sheetName: "Months",
    emptyMessage: "No leave in this period.",
    metadata: metadata(data),
    sumColumns: [...monthTypes.map((t) => `t_${t.id}`), "total"],
    columns: [
      { header: "Month", key: "month", width: 12 },
      ...monthTypes.map((t) => ({ header: t.name, key: `t_${t.id}`, kind: "number" as const, width: 14 })),
      { header: "Total", key: "total", kind: "number", width: 10 },
    ],
    rows: data.rows.length === 0 ? [] : data.months.map((month, i) => {
      const row: Record<string, string | number> = { month };
      let total = 0;
      for (const type of monthTypes) {
        const cell = data.monthly.find((m) => m.typeId === type.id)?.cells[i];
        const value = (cell?.used ?? 0) + (cell?.booked ?? 0);
        row[`t_${type.id}`] = value;
        total += value;
      }
      row.total = Number(formatDays(total));
      return row;
    }),
  };

  const absences: ReportExportTable = {
    title: "Each time off",
    sheetName: "Times off",
    emptyMessage: "No time off in this period.",
    metadata: metadata(data),
    sumColumns: ["days"],
    columns: [
      ...(everyone ? [{ header: "Employee", key: "employee", width: 22 }] : []),
      { header: "Leave type", key: "type", width: 18 },
      { header: "From", key: "start", kind: "date", width: 12 },
      { header: "To", key: "end", kind: "date", width: 12 },
      { header: "Days", key: "days", kind: "number", width: 8 },
      { header: "Requests", key: "requests", kind: "integer", width: 10 },
    ],
    rows: data.absences.map((a) => ({
      employee: data.rows.find((r) => r.employeeId === a.employeeId)?.displayName ?? "",
      type: typeById.get(a.leaveTypeId)?.name ?? "",
      start: a.start,
      end: a.end,
      days: a.days,
      requests: a.requestIds.length,
    })),
    rowAccents: data.absences.map((a) => typeHex(typeById.get(a.leaveTypeId))),
  };

  const showSick = data.canSeeSickPatterns;
  const people: ReportExportTable | null = everyone
    ? {
        title: "Each person",
        sheetName: "People",
        emptyMessage: "No leave in this period.",
        metadata: metadata(data),
        sumColumns: ["days", "timesOff"],
        columns: [
          { header: "Employee #", key: "employeeNumber", width: 12 },
          { header: "Employee", key: "displayName", width: 22 },
          { header: "Department", key: "departmentName", width: 18 },
          { header: "Days", key: "days", kind: "number", width: 8 },
          { header: "Times off", key: "timesOff", kind: "integer", width: 10 },
          { header: "Average length", key: "averageLength", kind: "number", width: 13 },
          { header: "One-day absences", key: "oneDay", kind: "integer", width: 14 },
          ...(showSick
            ? [
                { header: "Sick times off", key: "sickTimesOff", kind: "integer" as const, width: 12 },
                { header: "Sick days", key: "sickDays", kind: "number" as const, width: 10 },
                { header: "Bradford score (sick)", key: "bradford", kind: "integer" as const, width: 16 },
              ]
            : []),
        ],
        rows: [...data.people]
          .sort((a, b) => b.days - a.days)
          .map((p) => ({
            employeeNumber: p.employeeNumber,
            displayName: p.displayName,
            departmentName: p.departmentName ?? "",
            days: p.days,
            timesOff: p.frequency.timesOff,
            averageLength: p.frequency.averageLength,
            oneDay: p.frequency.oneDay,
            sickTimesOff: data.sickByPerson[p.employeeId]?.timesOff ?? 0,
            sickDays: data.sickByPerson[p.employeeId]?.totalDays ?? 0,
            bradford: data.sickByPerson[p.employeeId]?.bradford ?? 0,
          })),
      }
    : null;

  return [lines, summary, months, absences, ...(people ? [people] : [])];
}
