/**
 * The sick leave register and its reports (extended sick leave, step 8).
 * Pure and client-safe: the loader gathers each case's leave days, decided
 * periods and alert facts; this works out the rows, tabs and totals. No
 * medical detail goes in or out: names, dates, day counts and pay classes.
 */

import {
  SICK_CASE_ALERT_LABELS,
  sickCaseAlerts,
  type SickCaseAlertKind,
  type SickCaseAlertSettings,
  type SickCaseFacts,
} from "@/src/modules/hr/lib/sick-case-alerts";

export type SickRegisterDay = {
  date: string;
  /** Share of a working day (a half day is 0.5). */
  quantity: number;
  extended: boolean;
};

export type SickRegisterPeriod = { from: string; to: string; payClassName: string; colour: string | null };

export type SickRegisterCase = {
  id: string;
  caseNumber: string;
  status: "OPEN" | "UNDER_REVIEW" | "CLOSED";
  employeeId: string;
  employeeName: string;
  employeeNumber: string | null;
  departmentId: string | null;
  departmentName: string | null;
  policyId: string;
  policyName: string;
  firstDay: string;
  /** Every leave request in the case, counting or not (pay held on posted payslips can belong to either). */
  requestIds: string[];
  /** Days of approved or recorded leave in the case (withdrawn and refused left out). */
  days: SickRegisterDay[];
  periods: SickRegisterPeriod[];
  /** Null when none of its leave counts any more. */
  facts: SickCaseFacts | null;
};

export type SickRegisterRow = Omit<SickRegisterCase, "days" | "periods" | "facts" | "requestIds"> & {
  lastDay: string | null;
  ordinaryDays: number;
  extendedDays: number;
  /** Extended working days with no decided pay class: their pay is held. */
  undecidedDays: number;
  decisionWaiting: boolean;
  /** The pay class of the latest decided period. */
  payClassNow: { name: string; colour: string | null } | null;
  next: { kind: SickCaseAlertKind; label: string; dueOn: string; overdue: boolean } | null;
  reviewOverdue: boolean;
};

export const SICK_REGISTER_TABS = ["open", "decide", "review", "closed", "all"] as const;
export type SickRegisterTab = (typeof SICK_REGISTER_TABS)[number];
export const SICK_REGISTER_TAB_LABELS: Record<SickRegisterTab, string> = {
  open: "Open",
  decide: "Waiting decision",
  review: "Review due",
  closed: "Closed",
  all: "All",
};

export function parseSickRegisterTab(value: string | undefined): SickRegisterTab {
  return (SICK_REGISTER_TABS as readonly string[]).includes(value ?? "") ? (value as SickRegisterTab) : "open";
}

const round = (n: number) => Math.round(n * 100) / 100;

function classOn(periods: readonly SickRegisterPeriod[], date: string): SickRegisterPeriod | null {
  return periods.find((p) => p.from <= date && date <= p.to) ?? null;
}

/**
 * The register looks further ahead than Home: it names the next thing a case
 * needs even weeks away, so the officer can plan.
 */
function lookahead(settings: SickCaseAlertSettings): SickCaseAlertSettings {
  return { ...settings, reviewWarningDays: 366, certificateWarningDays: 366, nisWarningDays: 366 };
}

export function sickRegisterRow(c: SickRegisterCase, today: string, settings: SickCaseAlertSettings): SickRegisterRow {
  const { days, periods, facts, requestIds: _requestIds, ...rest } = c;
  let ordinaryDays = 0;
  let extendedDays = 0;
  let undecidedDays = 0;
  let lastDay: string | null = null;
  for (const day of days) {
    if (day.extended) {
      extendedDays += day.quantity;
      if (!classOn(periods, day.date)) undecidedDays += day.quantity;
    } else {
      ordinaryDays += day.quantity;
    }
    if (!lastDay || day.date > lastDay) lastDay = day.date;
  }
  const latest = [...periods].sort((a, b) => a.from.localeCompare(b.from)).at(-1) ?? null;
  const open = c.status !== "CLOSED";
  const alerts = open && facts ? sickCaseAlerts(facts, today, lookahead(settings)) : [];
  const first = alerts[0] ?? null;
  return {
    ...rest,
    lastDay,
    ordinaryDays: round(ordinaryDays),
    extendedDays: round(extendedDays),
    undecidedDays: round(undecidedDays),
    decisionWaiting: Boolean(open && facts?.decisionWaiting),
    payClassNow: latest ? { name: latest.payClassName, colour: latest.colour } : null,
    next: first ? { kind: first.kind, label: SICK_CASE_ALERT_LABELS[first.kind], dueOn: first.dueOn, overdue: first.dueOn < today } : null,
    reviewOverdue: alerts.some((a) => a.kind === "review" && a.dueOn <= today),
  };
}

export function inSickRegisterTab(row: SickRegisterRow, tab: SickRegisterTab): boolean {
  const open = row.status !== "CLOSED";
  switch (tab) {
    case "open":
      return open;
    case "decide":
      return open && (row.decisionWaiting || row.undecidedDays > 0);
    case "review":
      return open && row.reviewOverdue;
    case "closed":
      return !open;
    case "all":
      return true;
  }
}

export type SickRegisterFilters = {
  departmentId?: string | null;
  policyId?: string | null;
  /** First day of the case on or after this day. */
  from?: string | null;
  /** First day of the case on or before this day. */
  to?: string | null;
};

export function matchesSickRegisterFilters(row: Pick<SickRegisterRow, "departmentId" | "policyId" | "firstDay">, filters: SickRegisterFilters): boolean {
  if (filters.departmentId && row.departmentId !== filters.departmentId) return false;
  if (filters.policyId && row.policyId !== filters.policyId) return false;
  if (filters.from && row.firstDay < filters.from) return false;
  if (filters.to && row.firstDay > filters.to) return false;
  return true;
}

export const NOT_DECIDED_CLASS = "Not decided yet";

export type SickLeaveSummary = {
  from: string;
  to: string;
  cases: number;
  people: number;
  ordinaryDays: number;
  extendedDays: number;
  undecidedDays: number;
  /** People with an extended sick day today (only when today is in the range). */
  extendedToday: number;
  byMonth: { month: string; ordinaryDays: number; extendedDays: number }[];
  byPayClass: { name: string; colour: string | null; days: number }[];
  byDepartment: { name: string; people: number; cases: number; ordinaryDays: number; extendedDays: number; undecidedDays: number; extendedToday: number }[];
};

/** Sick days between two dates, by month, pay class and department. Days outside the range are left out. */
export function summariseSickLeave(cases: readonly SickRegisterCase[], from: string, to: string, today: string): SickLeaveSummary {
  const months = new Map<string, { month: string; ordinaryDays: number; extendedDays: number }>();
  const classes = new Map<string, { name: string; colour: string | null; days: number }>();
  const departments = new Map<string, { name: string; people: Set<string>; cases: number; ordinaryDays: number; extendedDays: number; undecidedDays: number; today: Set<string> }>();
  const people = new Set<string>();
  const todayPeople = new Set<string>();
  let caseCount = 0;
  let ordinary = 0;
  let extended = 0;
  let undecided = 0;
  for (const c of cases) {
    const inRange = c.days.filter((d) => d.date >= from && d.date <= to);
    if (inRange.length === 0) continue;
    caseCount += 1;
    people.add(c.employeeId);
    const deptName = c.departmentName ?? "No department";
    const dept = departments.get(deptName) ?? { name: deptName, people: new Set(), cases: 0, ordinaryDays: 0, extendedDays: 0, undecidedDays: 0, today: new Set() };
    dept.cases += 1;
    dept.people.add(c.employeeId);
    for (const day of inRange) {
      const month = months.get(day.date.slice(0, 7)) ?? { month: day.date.slice(0, 7), ordinaryDays: 0, extendedDays: 0 };
      if (!day.extended) {
        month.ordinaryDays += day.quantity;
        dept.ordinaryDays += day.quantity;
        ordinary += day.quantity;
      } else {
        month.extendedDays += day.quantity;
        dept.extendedDays += day.quantity;
        extended += day.quantity;
        const period = classOn(c.periods, day.date);
        const key = period?.payClassName ?? NOT_DECIDED_CLASS;
        const entry = classes.get(key) ?? { name: key, colour: period?.colour ?? null, days: 0 };
        entry.days += day.quantity;
        classes.set(key, entry);
        if (!period) {
          dept.undecidedDays += day.quantity;
          undecided += day.quantity;
        }
        if (day.date === today) {
          dept.today.add(c.employeeId);
          todayPeople.add(c.employeeId);
        }
      }
      months.set(month.month, month);
    }
    departments.set(deptName, dept);
  }
  return {
    from,
    to,
    cases: caseCount,
    people: people.size,
    ordinaryDays: round(ordinary),
    extendedDays: round(extended),
    undecidedDays: round(undecided),
    extendedToday: todayPeople.size,
    byMonth: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ ...m, ordinaryDays: round(m.ordinaryDays), extendedDays: round(m.extendedDays) })),
    // Decided classes first, biggest first; "not decided" last.
    byPayClass: [...classes.values()]
      .map((c) => ({ ...c, days: round(c.days) }))
      .sort((a, b) => (a.name === NOT_DECIDED_CLASS ? 1 : b.name === NOT_DECIDED_CLASS ? -1 : b.days - a.days || a.name.localeCompare(b.name))),
    byDepartment: [...departments.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({ name: d.name, people: d.people.size, cases: d.cases, ordinaryDays: round(d.ordinaryDays), extendedDays: round(d.extendedDays), undecidedDays: round(d.undecidedDays), extendedToday: d.today.size })),
  };
}

export type SickPayClaim = {
  status: string;
  estimatedAmount: number | null;
  confirmedAmount: number | null;
  /** As on the case page: NONE nothing comes off; WAITING the next regular payslip takes it off; TAKEN a posted payslip did. */
  pay: "NONE" | "WAITING" | "TAKEN";
};

export type SickLeavePayRow = Pick<SickRegisterRow, "id" | "caseNumber" | "status" | "employeeId" | "employeeName" | "employeeNumber" | "departmentName" | "undecidedDays"> & {
  /** Net the next regular payslip settles: positive pays back, negative recovers an overpayment. */
  toSettle: number;
  /** Held on posted payslips so far. */
  heldSoFar: number;
  nisToConfirm: number;
  nisEstimated: number;
  /** Confirmed benefit still to come off a payslip. */
  nisToDeduct: number;
};

const CLAIM_OPEN = new Set(["SUBMITTED", "QUERIED", "APPROVED"]);

/** One case for Finance. Null when it has nothing for pay to do. */
export function sickLeavePayRow(row: SickRegisterRow, months: readonly { held: number; difference: number }[], claims: readonly SickPayClaim[]): SickLeavePayRow | null {
  const toSettle = round(months.reduce((sum, m) => sum + m.difference, 0));
  const heldSoFar = round(months.reduce((sum, m) => sum + m.held, 0));
  const unconfirmed = claims.filter((c) => CLAIM_OPEN.has(c.status) && c.confirmedAmount == null);
  const nisToDeduct = round(claims.filter((c) => c.pay === "WAITING").reduce((sum, c) => sum + (c.confirmedAmount ?? 0), 0));
  const out: SickLeavePayRow = {
    id: row.id,
    caseNumber: row.caseNumber,
    status: row.status,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    employeeNumber: row.employeeNumber,
    departmentName: row.departmentName,
    undecidedDays: row.status === "CLOSED" ? 0 : row.undecidedDays,
    toSettle,
    heldSoFar,
    nisToConfirm: unconfirmed.length,
    nisEstimated: round(unconfirmed.reduce((sum, c) => sum + (c.estimatedAmount ?? 0), 0)),
    nisToDeduct,
  };
  const busy = out.undecidedDays > 0 || out.toSettle !== 0 || out.nisToConfirm > 0 || out.nisToDeduct > 0 || (row.status !== "CLOSED" && heldSoFar > 0);
  return busy ? out : null;
}
