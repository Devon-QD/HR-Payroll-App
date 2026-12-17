/**
 * History tab (employee record and My Profile): the employment bar, key
 * dates, "Coming up" items and the grouped activity list. Pure functions;
 * the loader gathers the rows and the components only draw the result.
 */
import { addCalendarMonths } from "@/src/lib/contract-dates";
import { formatDisplayDate } from "@/src/lib/format";
import { CONTRACT_END_SOON_MONTHS } from "@/src/modules/hr/lib/employee-employment-span";
import { DEFAULT_PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/probation-warning";

const MS_DAY = 86_400_000;

/** Weeks before the contract end that a renewal decision is due. */
export const RENEWAL_DECISION_DAYS = 90;
/** "Coming up" shows a contract end / anniversary within this many days. */
export const COMING_UP_WINDOW_DAYS = 90;

export type HistoryContract = {
  id: string;
  startDate: string;
  endDate: string | null;
  probationEndDate: string | null;
  probationConfirmed?: boolean;
  status: string;
  changeType: string;
  isCurrent: boolean;
  jobTitle: string;
};

export type HistoryLeave = {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  leaveTypeName: string;
  days: number | null;
  href: string | null;
};

export type HistoryEventKind =
  | "hire"
  | "contract"
  | "leave"
  | "asset"
  | "lifecycle"
  | "correspondence"
  | "change"
  | "training"
  | "qualification"
  | "appraisal"
  | "termination";

export type HistoryEvent = {
  id: string;
  /** ISO day. */
  at: string;
  kind: HistoryEventKind;
  title: string;
  detail: string;
  href: string | null;
};

export type HistoryFilter = "employment" | "leave" | "asset" | "documents" | "development";

export const HISTORY_FILTER_LABEL: Record<HistoryFilter, string> = {
  employment: "Employment",
  leave: "Leave",
  asset: "Assets",
  documents: "Documents",
  development: "Development",
};

export const HISTORY_KIND_LABEL: Record<HistoryEventKind, string> = {
  hire: "Hire",
  contract: "Contract",
  leave: "Leave",
  asset: "Asset",
  lifecycle: "Joining and leaving",
  correspondence: "Document",
  change: "Change",
  training: "Training",
  qualification: "Qualification",
  appraisal: "Appraisal",
  termination: "Exit",
};

export function historyFilterFor(kind: HistoryEventKind): HistoryFilter {
  switch (kind) {
    case "leave":
      return "leave";
    case "asset":
      return "asset";
    case "correspondence":
    case "change":
      return "documents";
    case "training":
    case "qualification":
      return "development";
    default:
      return "employment";
  }
}

function dayMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

const LIVE_CONTRACT_EXCLUDED = new Set(["DRAFT", "CANCELLED", "PENDING_APPROVAL", "REJECTED"]);

/** Contracts that actually ran (or run), oldest first. */
export function liveContracts(contracts: HistoryContract[]): HistoryContract[] {
  return contracts
    .filter((contract) => !LIVE_CONTRACT_EXCLUDED.has(contract.status) && dayMs(contract.startDate) !== null)
    .sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
}

const NEW_TERM_TYPES = new Set(["INITIAL", "RENEWAL", "EXTENSION"]);

/**
 * Contract terms for the bar: an initial contract or a renewal starts a term;
 * amendments, salary or position changes continue the term they belong to
 * (latest end date wins, the term's first probation stays).
 */
export function contractTerms(contracts: HistoryContract[]): HistoryContract[] {
  const terms: HistoryContract[] = [];
  for (const contract of liveContracts(contracts)) {
    const previous = terms.at(-1);
    if (previous && !NEW_TERM_TYPES.has(contract.changeType)) {
      terms[terms.length - 1] = {
        ...previous,
        endDate:
          contract.endDate && (!previous.endDate || contract.endDate > previous.endDate)
            ? contract.endDate
            : contract.endDate === null
              ? null
              : previous.endDate,
        isCurrent: previous.isCurrent || contract.isCurrent,
        jobTitle: contract.jobTitle,
        status: contract.status,
      };
      continue;
    }
    terms.push({ ...contract });
  }
  return terms;
}

export function currentContract(contracts: HistoryContract[]): HistoryContract | null {
  const live = liveContracts(contracts);
  return live.find((contract) => contract.isCurrent) ?? live.at(-1) ?? null;
}

/** "5 yrs 10 mths", "1 yr", "4 mths", "Under a month". */
export function formatServiceLength(fromIso: string, toIso: string): string {
  const from = dayMs(fromIso);
  const to = dayMs(toIso);
  if (from === null || to === null || to < from) return "Under a month";
  const a = new Date(from);
  const b = new Date(to);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) months -= 1;
  if (months <= 0) return "Under a month";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years) parts.push(`${years} ${years === 1 ? "yr" : "yrs"}`);
  if (rest) parts.push(`${rest} ${rest === 1 ? "mth" : "mths"}`);
  return parts.join(" ");
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = dayMs(fromIso);
  const to = dayMs(toIso);
  if (from === null || to === null) return 0;
  return Math.round((to - from) / MS_DAY);
}

/** "in 59 days", "tomorrow", "today", "3 days ago". */
export function relativeDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

// ---------------------------------------------------------------------------
// The bar
// ---------------------------------------------------------------------------

export type HistoryBarSegmentKind = "probation" | "earlier" | "current" | "ending" | "gap";

export type HistoryBarSegment = {
  kind: HistoryBarSegmentKind;
  from: string;
  to: string;
  /** 0–100 along the bar. */
  left: number;
  width: number;
};

export type HistoryBarContractLabel = { id: string; label: string; left: number; width: number };

export type HistoryBarTick = { id: string; left: number; label: string; href: string | null };

export type HistoryBar = {
  start: string;
  end: string;
  /** True when the end is today because nothing ends (open-ended). */
  openEnded: boolean;
  segments: HistoryBarSegment[];
  contracts: HistoryBarContractLabel[];
  leaveTicks: HistoryBarTick[];
  todayLeft: number | null;
};

const BAR_LEAVE_STATUSES = new Set(["APPROVED", "RECEIVED", "MANAGER_APPROVED", "TAKEN", "COMPLETED"]);

function leaveLabel(leave: HistoryLeave): string {
  const days = leave.days ? ` · ${leave.days} ${leave.days === 1 ? "day" : "days"}` : "";
  const range =
    leave.startDate === leave.endDate
      ? formatDisplayDate(leave.startDate)
      : `${formatDisplayDate(leave.startDate)} – ${formatDisplayDate(leave.endDate)}`;
  return `${leave.leaveTypeName}${days} · ${range}`;
}

export function buildHistoryBar(input: {
  hireDate: string | null;
  terminationDate: string | null;
  contracts: HistoryContract[];
  leaves: HistoryLeave[];
  today: string;
}): HistoryBar | null {
  const contracts = contractTerms(input.contracts);
  const today = dayMs(input.today)!;
  const firstStart = dayMs(contracts[0]?.startDate) ?? dayMs(input.hireDate);
  if (firstStart === null) return null;
  const hire = dayMs(input.hireDate);
  const start = hire !== null && hire < firstStart ? hire : firstStart;

  const termination = dayMs(input.terminationDate);
  const lastEnd = dayMs(contracts.at(-1)?.endDate);
  const openEnded = termination === null && lastEnd === null;
  let end = termination ?? lastEnd ?? today;
  if (end <= start) end = start + MS_DAY;

  const span = end - start;
  const pct = (ms: number) => round2(Math.min(100, Math.max(0, ((ms - start) / span) * 100)));
  const segments: HistoryBarSegment[] = [];
  const push = (kind: HistoryBarSegmentKind, from: number, to: number) => {
    if (to <= from) return;
    segments.push({ kind, from: isoOf(from), to: isoOf(to), left: pct(from), width: round2(pct(to) - pct(from)) });
  };

  const labels: HistoryBarContractLabel[] = [];
  if (contracts.length === 0) {
    push("current", start, end);
  }
  contracts.forEach((contract, index) => {
    const cStart = Math.max(dayMs(contract.startDate)!, start);
    const cEnd = Math.min(dayMs(contract.endDate) ?? termination ?? end, end);
    const isLast = index === contracts.length - 1;
    const previousEnd = index > 0 ? dayMs(contracts[index - 1]!.endDate) : null;
    if (previousEnd !== null && cStart - previousEnd > MS_DAY) push("gap", previousEnd, cStart);
    if (index === 0 && start < cStart) push(isLast ? "current" : "earlier", start, cStart);

    const probationEnd = dayMs(contract.probationEndDate);
    let cursor = cStart;
    if (probationEnd !== null && probationEnd > cStart) {
      const probationTo = Math.min(probationEnd, cEnd);
      push("probation", cStart, probationTo);
      cursor = probationTo;
    }
    if (isLast && contract.endDate && termination === null) {
      const endingFromIso = addCalendarMonths(contract.endDate, -CONTRACT_END_SOON_MONTHS);
      const endingFrom = Math.max(dayMs(endingFromIso) ?? cEnd, cursor);
      push("current", cursor, endingFrom);
      push("ending", endingFrom, cEnd);
    } else {
      push(isLast ? "current" : "earlier", cursor, cEnd);
    }
    if (contracts.length > 1) {
      const from = new Date(cStart).getUTCFullYear();
      const to = dayMs(contract.endDate) !== null ? new Date(dayMs(contract.endDate)!).getUTCFullYear() : null;
      labels.push({
        id: contract.id,
        label: `Contract ${index + 1} · ${to && to !== from ? `${from} – ${to}` : from}`,
        left: pct(cStart),
        width: round2(pct(cEnd) - pct(cStart)),
      });
    }
  });

  const leaveTicks = input.leaves
    .filter((leave) => BAR_LEAVE_STATUSES.has(leave.status))
    .map((leave) => ({ leave, ms: dayMs(leave.startDate) }))
    .filter((row): row is { leave: HistoryLeave; ms: number } => row.ms !== null && row.ms >= start && row.ms <= end)
    .sort((a, b) => a.ms - b.ms)
    .map(({ leave, ms }) => ({ id: leave.id, left: pct(ms), label: leaveLabel(leave), href: leave.href }));

  return {
    start: isoOf(start),
    end: isoOf(end),
    openEnded,
    segments,
    contracts: labels,
    leaveTicks,
    todayLeft: today >= start && today <= end ? pct(today) : null,
  };
}

// ---------------------------------------------------------------------------
// Key dates and "Coming up"
// ---------------------------------------------------------------------------

export type HistoryViewer = {
  /** HR, the employee's manager, or the employee: may see leave balances. */
  seesLeaveBalance: boolean;
  /** HR, contract managers and the employee's manager: renewal decisions. */
  seesRenewalDecision: boolean;
  /** The employee looking at their own record. */
  isSelf: boolean;
};

export type HistoryKeyDates = {
  service: string | null;
  contractEnd: { date: string; label: string; warn: boolean } | null;
  vacationLeft: number | null;
};

export function buildKeyDates(input: {
  hireDate: string | null;
  terminationDate: string | null;
  contracts: HistoryContract[];
  vacationAvailable: number | null;
  today: string;
  viewer: HistoryViewer;
}): HistoryKeyDates {
  const contracts = liveContracts(input.contracts);
  const startIso = input.hireDate ?? contracts[0]?.startDate ?? null;
  const toIso = input.terminationDate && input.terminationDate < input.today ? input.terminationDate : input.today;
  const current = currentContract(input.contracts);
  let contractEnd: HistoryKeyDates["contractEnd"] = null;
  if (current?.endDate && !input.terminationDate) {
    const days = daysBetween(input.today, current.endDate);
    contractEnd =
      days >= 0 && days <= COMING_UP_WINDOW_DAYS
        ? { date: current.endDate, label: relativeDays(days), warn: true }
        : { date: current.endDate, label: formatDisplayDate(current.endDate), warn: days < 0 };
  }
  return {
    service: startIso ? formatServiceLength(startIso, toIso) : null,
    contractEnd,
    vacationLeft: input.viewer.seesLeaveBalance ? input.vacationAvailable : null,
  };
}

export type ComingUpItem = {
  id: string;
  icon: "probation" | "renewal" | "vacation-risk" | "leave" | "anniversary" | "contract-end";
  title: string;
  detail: string;
  warn: boolean;
  href: string | null;
  /** ISO day, for ordering. */
  at: string;
};

export function buildComingUp(input: {
  hireDate: string | null;
  terminationDate: string | null;
  contracts: HistoryContract[];
  leaves: HistoryLeave[];
  vacationAtRisk: { availableDays: number; contractEndDateIso: string } | null;
  today: string;
  viewer: HistoryViewer;
  contractHref: string | null;
  /** Days before the end that probation shows as a warning (the probation warning setting). */
  probationWarningDays?: number;
}): ComingUpItem[] {
  if (input.terminationDate && input.terminationDate <= input.today) return [];
  const items: ComingUpItem[] = [];
  const current = currentContract(input.contracts);
  const { viewer, today } = input;

  if (current?.probationEndDate && !current.probationConfirmed && current.probationEndDate >= today) {
    const days = daysBetween(today, current.probationEndDate);
    items.push({
      id: "probation",
      icon: "probation",
      title: viewer.isSelf ? "Probation ends" : "Probation confirmation due",
      detail: `${formatDisplayDate(current.probationEndDate)} · ${relativeDays(days)}`,
      warn: days <= (input.probationWarningDays ?? DEFAULT_PROBATION_WARNING_DAYS),
      href: input.contractHref,
      at: current.probationEndDate,
    });
  }

  const laterContract = current
    ? liveContracts(input.contracts).some((contract) => contract.startDate > current.startDate) ||
      input.contracts.some(
        (contract) =>
          contract.id !== current.id &&
          (contract.changeType === "RENEWAL" || contract.changeType === "EXTENSION") &&
          contract.startDate >= (current.endDate ?? "") &&
          contract.status !== "CANCELLED",
      )
    : false;

  if (current?.endDate && !laterContract) {
    const daysToEnd = daysBetween(today, current.endDate);
    if (daysToEnd >= 0 && daysToEnd <= COMING_UP_WINDOW_DAYS + RENEWAL_DECISION_DAYS) {
      if (viewer.seesRenewalDecision && !viewer.isSelf) {
        const decideBy = isoOf(dayMs(current.endDate)! - RENEWAL_DECISION_DAYS * MS_DAY);
        const daysToDecide = daysBetween(today, decideBy);
        items.push({
          id: "renewal",
          icon: "renewal",
          title: "Renewal decision due",
          detail: `by ${formatDisplayDate(decideBy)}${daysToDecide < 0 ? " · overdue" : ` · ${relativeDays(daysToDecide)}`}`,
          warn: daysToDecide <= 30,
          href: input.contractHref,
          at: decideBy,
        });
      } else if (daysToEnd <= COMING_UP_WINDOW_DAYS) {
        items.push({
          id: "contract-end",
          icon: "contract-end",
          title: "Contract ends",
          detail: `${formatDisplayDate(current.endDate)} · ${relativeDays(daysToEnd)}`,
          warn: true,
          href: input.contractHref,
          at: current.endDate,
        });
      }
    }
  }

  if (viewer.seesLeaveBalance && input.vacationAtRisk && input.vacationAtRisk.availableDays > 0) {
    const days = input.vacationAtRisk.availableDays;
    items.push({
      id: "vacation-risk",
      icon: "vacation-risk",
      title: `${days} vacation ${days === 1 ? "day" : "days"} at risk`,
      detail: `use by ${formatDisplayDate(input.vacationAtRisk.contractEndDateIso)}`,
      warn: true,
      href: null,
      at: input.vacationAtRisk.contractEndDateIso,
    });
  }

  const nextLeave = input.leaves
    .filter((leave) => BAR_LEAVE_STATUSES.has(leave.status) && leave.startDate > today)
    .sort((a, b) => (a.startDate < b.startDate ? -1 : 1))[0];
  if (nextLeave) {
    items.push({
      id: "next-leave",
      icon: "leave",
      title: "Leave booked",
      detail: `${formatDisplayDate(nextLeave.startDate)}${nextLeave.days ? ` · ${nextLeave.days} ${nextLeave.days === 1 ? "day" : "days"}` : ""} · ${nextLeave.leaveTypeName}`,
      warn: false,
      href: nextLeave.href,
      at: nextLeave.startDate,
    });
  }

  const startIso = input.hireDate ?? liveContracts(input.contracts)[0]?.startDate ?? null;
  const start = dayMs(startIso);
  if (start !== null && startIso) {
    const startDate = new Date(start);
    const todayDate = new Date(dayMs(today)!);
    let years = todayDate.getUTCFullYear() - startDate.getUTCFullYear();
    let next = Date.UTC(startDate.getUTCFullYear() + years, startDate.getUTCMonth(), startDate.getUTCDate());
    if (next < dayMs(today)!) {
      years += 1;
      next = Date.UTC(startDate.getUTCFullYear() + years, startDate.getUTCMonth(), startDate.getUTCDate());
    }
    const days = Math.round((next - dayMs(today)!) / MS_DAY);
    if (years >= 1 && days <= 60) {
      items.push({
        id: "anniversary",
        icon: "anniversary",
        title: `${years} ${years === 1 ? "year" : "years"} of service`,
        detail: `${formatDisplayDate(isoOf(next))} · ${relativeDays(days)}`,
        warn: false,
        href: null,
        at: isoOf(next),
      });
    }
  }

  // Warnings first, then by date.
  return items.sort((a, b) => (a.warn !== b.warn ? (a.warn ? -1 : 1) : a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export type HistoryActivityGroup = { id: string; label: string; events: HistoryEvent[] };

/**
 * Newest first, grouped by year. Qualifications and training dated before
 * the employee started go in a separate "Before joining" group at the end.
 */
export function groupHistoryEvents(events: HistoryEvent[], startDate: string | null): {
  groups: HistoryActivityGroup[];
  beforeJoining: HistoryEvent[];
} {
  const sorted = [...events].sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : kindRank(a.kind) - kindRank(b.kind),
  );
  const beforeJoining: HistoryEvent[] = [];
  const groups = new Map<string, HistoryEvent[]>();
  for (const event of sorted) {
    if (startDate && event.at < startDate && (event.kind === "qualification" || event.kind === "training")) {
      beforeJoining.push(event);
      continue;
    }
    const year = event.at.slice(0, 4);
    const list = groups.get(year) ?? [];
    list.push(event);
    groups.set(year, list);
  }
  return {
    groups: [...groups.entries()].map(([year, list]) => ({ id: year, label: year, events: list })),
    beforeJoining,
  };
}

/** Same day: newest-feeling first (exit, change, document … hire last). */
function kindRank(kind: HistoryEventKind): number {
  const order: HistoryEventKind[] = [
    "termination",
    "change",
    "correspondence",
    "leave",
    "asset",
    "appraisal",
    "training",
    "qualification",
    "lifecycle",
    "contract",
    "hire",
  ];
  return order.indexOf(kind);
}

/** "3 years", "18 months", "6 months" between a contract's start and end. */
export function contractLength(startIso: string, endIso: string | null): string | null {
  if (!endIso) return null;
  const a = dayMs(startIso);
  const b = dayMs(endIso);
  if (a === null || b === null || b <= a) return null;
  const months = Math.round((b - a) / (MS_DAY * 30.4375));
  if (months >= 12 && months % 12 === 0) return `${months / 12} ${months === 12 ? "year" : "years"}`;
  if (months >= 12 && months % 12 <= 1) return `${Math.round(months / 12)} years`;
  return `${months} ${months === 1 ? "month" : "months"}`;
}

/** Labels for an employee change request's fields ("address, phone"). */
const CHANGE_FIELD_LABEL: Record<string, string> = {
  firstName: "first name",
  middleName: "middle name",
  lastName: "last name",
  preferredName: "preferred name",
  dateOfBirth: "date of birth",
  personalEmail: "sign-in email",
  addressLine1: "address",
  addressLine2: "address",
  city: "address",
  region: "address",
  postalCode: "address",
  country: "address",
  nationalId: "ID number",
  nisNumber: "NIS number",
  birNumber: "BIR number",
  passportNumber: "passport",
  driversPermitNumber: "driver's permit",
};

export function describeChangedFields(changes: unknown): string {
  if (!changes || typeof changes !== "object") return "details";
  const labels = [
    ...new Set(
      Object.keys(changes as Record<string, unknown>).map(
        (key) => CHANGE_FIELD_LABEL[key] ?? key.replace(/([A-Z])/g, " $1").toLowerCase(),
      ),
    ),
  ];
  if (labels.length === 0) return "details";
  if (labels.length <= 3) return labels.join(", ");
  return `${labels.slice(0, 3).join(", ")} and ${labels.length - 3} more`;
}
