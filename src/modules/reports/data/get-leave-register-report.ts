import { LeaveRequestStatus, type Prisma } from "@/generated/prisma/client";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { leaveDocumentStatus } from "@/src/modules/hr/lib/leave-document-rules";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getEmployeeLeaveYearUsage } from "@/src/modules/hr/data/get-employee-leave-year-usage";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { splitContractIntoLeaveYears } from "@/src/modules/hr/lib/contract-leave-years";
import { resolveYearScopedBalanceAmounts } from "@/src/modules/hr/lib/contract-year-leave-display";
import { buildChargeableLeaveDays } from "@/src/modules/hr/lib/leave-day-math";
import { leaveStatusLabel } from "@/src/modules/hr/lib/leave-status-label";
import { anniversaryInYear, contractYearIndex, previewYearEndLoss } from "@/src/modules/hr/lib/leave-year";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import {
  addDaysIso,
  BRADFORD_BANDS_SETTING,
  buildAbsences,
  frequencyByPerson,
  frequencyOf,
  lengthSpread,
  monthlyByType,
  monthOfYearSpread,
  paceSeries,
  parseBradfordBands,
  previousYearPeriod,
  requestInPeriod,
  roundDays,
  scaleDaysToTotal,
  shiftYears,
  totalsByType,
  weekdaySpread,
  type Absence,
  type BradfordBand,
  type Frequency,
  type MonthTypeCell,
  type PacePoint,
  type PersonFrequency,
  type ReportLeaveRequest,
  type ReportLeaveType,
  type ReportPeriod,
  type RequestInPeriod,
} from "@/src/modules/reports/lib/leave-report-math";

export type LeaveRegisterMode = "year" | "contract" | "range";
export type LeaveRegisterStatus = "approved" | "all";

export type LeaveRegisterFilters = {
  employeeId: string | null;
  mode: LeaveRegisterMode;
  /** Chosen leave year: `<contractId>:<from>`. */
  year: string | null;
  contractId: string | null;
  from: string;
  to: string;
  typeIds: string[];
  status: LeaveRegisterStatus;
};

export type LeaveRegisterSearch = {
  employee?: string;
  mode?: string;
  year?: string;
  contract?: string;
  dateFrom?: string;
  dateTo?: string;
  type?: string | string[];
  status?: string;
};

export type LeaveYearOption = {
  key: string;
  contractId: string;
  label: string;
  from: string;
  to: string;
  isCurrent: boolean;
};

export type LeaveContractOption = {
  id: string;
  label: string;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
};

export type LeaveRegisterEmployee = {
  id: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  jobTitle: string | null;
  hireDate: string | null;
};

export type LeaveTypeSummary = {
  type: ReportLeaveType;
  used: number;
  booked: number;
  requests: number;
  /** Balance figures for the chosen leave year; null outside "Contract year". */
  balance: {
    entitlement: number;
    carriedForward: number | null;
    adjustments: number | null;
    expired: number | null;
    available: number;
  } | null;
  /** Unused days at the end of the leave year that will be lost. */
  yearEnd: { lost: number; carried: number; cycleEnd: string } | null;
  previousUsed: number | null;
  frequency: Frequency;
};

export type LeaveRegisterReport = {
  filters: LeaveRegisterFilters;
  today: string;
  period: ReportPeriod;
  periodLabel: string;
  previousPeriod: ReportPeriod | null;
  employees: { id: string; label: string }[];
  employee: LeaveRegisterEmployee | null;
  contracts: LeaveContractOption[];
  yearOptions: LeaveYearOption[];
  /** Every leave type of the organisation, in its own order, with its colour. */
  types: ReportLeaveType[];
  rows: RequestInPeriod[];
  summaries: LeaveTypeSummary[];
  totals: { used: number; booked: number; paidUsed: number; unpaidUsed: number; requests: number };
  months: string[];
  monthly: { typeId: string; cells: MonthTypeCell[] }[];
  pace: { entitlement: number; points: PacePoint[]; totalDays: number; elapsedDays: number; evenPaceToday: number; usedToday: number } | null;
  absences: Absence[];
  frequency: Frequency;
  /** Unplanned leave only (sick): where Bradford and weekend patterns apply. */
  sickFrequency: Frequency | null;
  lengths: { label: string; value: number }[];
  weekdays: number[];
  monthOfYear: number[];
  people: PersonFrequency[];
  /** Everyone view, sick leave only, for people allowed to see sick-leave patterns. */
  sickByPerson: Record<string, Frequency>;
  departments: { name: string; byType: Record<string, number>; people: number }[];
  bradfordBands: BradfordBand[];
  /** Sick-leave patterns (Bradford score, weekdays) need leave or people management. */
  canSeeSickPatterns: boolean;
};

const APPROVED_STATUSES: LeaveRequestStatus[] = [LeaveRequestStatus.APPROVED, LeaveRequestStatus.RECEIVED];
const WAITING_STATUSES: LeaveRequestStatus[] = [
  LeaveRequestStatus.SUBMITTED,
  LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT,
  LeaveRequestStatus.PENDING_APPROVAL,
  LeaveRequestStatus.MANAGER_APPROVED,
];


function isIsoDate(value: string | undefined | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function iso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function readLeaveRegisterSearch(params: URLSearchParams | Record<string, string | string[] | undefined>): LeaveRegisterSearch {
  if (params instanceof URLSearchParams) {
    return {
      employee: params.get("employee") ?? undefined,
      mode: params.get("mode") ?? undefined,
      year: params.get("year") ?? undefined,
      contract: params.get("contract") ?? undefined,
      dateFrom: params.get("dateFrom") ?? undefined,
      dateTo: params.get("dateTo") ?? undefined,
      type: params.getAll("type"),
      status: params.get("status") ?? undefined,
    };
  }
  return {
    employee: first(params.employee),
    mode: first(params.mode),
    year: first(params.year),
    contract: first(params.contract),
    dateFrom: first(params.dateFrom),
    dateTo: first(params.dateTo),
    type: params.type,
    status: first(params.status),
  };
}

/** The query string for these filters (print, Excel, links). */
export function leaveRegisterQuery(filters: LeaveRegisterFilters): string {
  const params = new URLSearchParams();
  if (filters.employeeId) params.set("employee", filters.employeeId);
  params.set("mode", filters.mode);
  if (filters.mode === "year" && filters.year) params.set("year", filters.year);
  if (filters.mode === "contract" && filters.contractId) params.set("contract", filters.contractId);
  params.set("dateFrom", filters.from);
  params.set("dateTo", filters.to);
  for (const id of filters.typeIds) params.append("type", id);
  if (filters.status !== "approved") params.set("status", filters.status);
  return params.toString();
}

function displayName(person: { firstName: string; lastName: string; preferredName?: string | null }): string {
  return `${person.preferredName || person.firstName} ${person.lastName}`.trim();
}

function formatShort(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00.000Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

type ContractRow = {
  id: string;
  contractNumber: string | null;
  startDate: Date;
  endDate: Date | null;
  isCurrent: boolean;
  status: string;
};

type BalanceRow = {
  contractId: string;
  leaveTypeId: string;
  cycleStart: Date;
  cycleEnd: Date;
  leaveYearBasis: string | null;
};

/** Leave years of each contract: the cycles balances are kept in, else the contract's anniversary years. */
export function leaveYearOptions(contracts: readonly ContractRow[], balances: readonly BalanceRow[], today: string): LeaveYearOption[] {
  const options: LeaveYearOption[] = [];
  const horizon = shiftYears(today, 1);
  for (const contract of contracts) {
    const prefix = contract.isCurrent ? "" : `${contract.contractNumber ?? "Earlier contract"} · `;
    const own = balances.filter((b) => b.contractId === contract.id && b.leaveYearBasis != null);
    const seen = new Set<string>();
    const add = (from: string, to: string, label: string) => {
      if (seen.has(from) || from > horizon) return;
      seen.add(from);
      options.push({
        key: `${contract.id}:${from}`,
        contractId: contract.id,
        label: `${prefix}${label} · ${formatShort(from)} – ${formatShort(to)}`,
        from,
        to,
        isCurrent: contract.isCurrent && from <= today && to >= today,
      });
    };
    for (const cycle of own) {
      const from = iso(cycle.cycleStart);
      const to = iso(cycle.cycleEnd);
      const label =
        cycle.leaveYearBasis === "CONTRACT_YEAR"
          ? `Contract year ${contractYearIndex(contract.startDate, cycle.cycleStart)}`
          : cycle.leaveYearBasis === "CALENDAR_YEAR"
            ? `Leave year ${from.slice(0, 4)}`
            : "Leave year";
      add(from, to, label);
    }
    if (seen.size === 0) {
      if (contract.endDate) {
        for (const year of splitContractIntoLeaveYears(contract.startDate, contract.endDate)) {
          add(iso(year.periodStart), iso(year.periodEnd ?? contract.endDate), `Contract year ${year.yearIndex}`);
        }
      } else {
        const startYear = contract.startDate.getUTCFullYear();
        for (let index = 1; index < 60; index += 1) {
          const from = iso(anniversaryInYear(contract.startDate, startYear + index - 1));
          if (from > horizon) break;
          const to = addDaysIso(iso(anniversaryInYear(contract.startDate, startYear + index)), -1);
          add(from, to, `Contract year ${index}`);
        }
      }
    }
  }
  return options.sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0));
}

export async function getLeaveRegisterReport(
  search: LeaveRegisterSearch,
  capabilities: UserCapabilities | null,
): Promise<LeaveRegisterReport> {
  const organizationId = await getSessionOrganizationId();
  const today = todayIsoDate();
  const orgWhere = organizationId ? { organizationId } : {};

  const [leaveTypes, employeesList, bandsSetting] = await Promise.all([
    prisma.leaveType.findMany({
      where: { ...orgWhere },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        colour: true,
        isPaid: true,
        isActive: true,
        carryForwardAllowed: true,
        carryForwardLimit: true,
        carryForwardExpiryDays: true,
        requiresDocument: true,
        documentRequiredAfter: true,
        chargesWeekendBetween: true,
        countsCalendarDays: true,
      },
    }),
    prisma.employee.findMany({
      where: { ...orgWhere, ...staffOnlyEmployeeWhere() },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true, isArchived: true },
    }),
    organizationId
      ? prisma.domainSetting.findUnique({
          where: { organizationId_settingCode: { organizationId, settingCode: BRADFORD_BANDS_SETTING } },
          select: { value: true, status: true },
        })
      : null,
  ]);

  const types: ReportLeaveType[] = leaveTypes.map((type) => ({
    id: type.id,
    code: type.code,
    name: type.name,
    category: type.category,
    isPaid: type.isPaid,
    colour: resolveLeaveDisplayColour({
      leaveTypeCategory: type.category,
      leaveTypeColour: type.colour,
      leaveTypeCode: type.code,
      leaveTypeName: type.name,
    }),
  }));
  const typeById = new Map(leaveTypes.map((type) => [type.id, type]));

  const employees = employeesList.map((person) => ({
    id: person.id,
    label: `${displayName(person)} (${person.employeeNumber})${person.isArchived ? " · left" : ""}`,
  }));

  const employeeId = search.employee && employeesList.some((p) => p.id === search.employee) ? search.employee : null;

  // ---- The chosen person, their contracts and leave years.
  let employee: LeaveRegisterEmployee | null = null;
  let contracts: ContractRow[] = [];
  let balances: (BalanceRow & {
    leaveTypeId: string;
    entitlement: Prisma.Decimal;
    carriedForward: Prisma.Decimal;
    adjustments: Prisma.Decimal;
    expired: Prisma.Decimal;
    reserved: Prisma.Decimal;
    taken: Prisma.Decimal;
    availableBalance: Prisma.Decimal;
  })[] = [];

  if (employeeId) {
    const person = await prisma.employee.findFirst({
      where: { id: employeeId, ...orgWhere, ...staffOnlyEmployeeWhere() },
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        preferredName: true,
        hireDate: true,
        department: { select: { name: true } },
        contracts: {
          where: { status: { not: "DRAFT" } },
          orderBy: { startDate: "desc" },
          select: { id: true, contractNumber: true, startDate: true, endDate: true, isCurrent: true, status: true, jobTitle: true },
        },
        leaveBalances: {
          where: { supersededAt: null },
          select: {
            contractId: true,
            leaveTypeId: true,
            cycleStart: true,
            cycleEnd: true,
            leaveYearBasis: true,
            entitlement: true,
            carriedForward: true,
            adjustments: true,
            expired: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        },
      },
    });
    if (person) {
      contracts = person.contracts;
      balances = person.leaveBalances;
      const current = person.contracts.find((c) => c.isCurrent) ?? person.contracts[0];
      employee = {
        id: person.id,
        employeeNumber: person.employeeNumber,
        displayName: displayName(person),
        departmentName: person.department?.name ?? null,
        jobTitle: current?.jobTitle ?? null,
        hireDate: person.hireDate ? iso(person.hireDate) : null,
      };
    }
  }

  const yearOptions = employee ? leaveYearOptions(contracts, balances, today) : [];
  const contractOptions: LeaveContractOption[] = contracts.map((c) => ({
    id: c.id,
    label: `${c.contractNumber ?? "Contract"} · ${formatShort(iso(c.startDate))} – ${c.endDate ? formatShort(iso(c.endDate)) : "open-ended"}${c.isCurrent ? " (current)" : ""}`,
    startDate: iso(c.startDate),
    endDate: c.endDate ? iso(c.endDate) : null,
    isCurrent: c.isCurrent,
  }));

  // ---- The period.
  const requestedMode: LeaveRegisterMode =
    search.mode === "range" || search.mode === "contract" || search.mode === "year" ? search.mode : employee ? "year" : "range";
  let mode: LeaveRegisterMode = employee ? requestedMode : "range";
  let year: string | null = null;
  let contractId: string | null = null;
  let period: ReportPeriod;
  let periodLabel: string;

  const fallbackRange = (): ReportPeriod => {
    const from = isIsoDate(search.dateFrom) ? search.dateFrom : `${today.slice(0, 4)}-01-01`;
    const to = isIsoDate(search.dateTo) ? search.dateTo : `${today.slice(0, 4)}-12-31`;
    return from <= to ? { from, to } : { from: to, to: from };
  };

  if (mode === "year" && yearOptions.length > 0) {
    const chosen =
      yearOptions.find((o) => o.key === search.year) ??
      yearOptions.find((o) => o.isCurrent) ??
      yearOptions.find((o) => o.from <= today) ??
      yearOptions[yearOptions.length - 1]!;
    year = chosen.key;
    contractId = chosen.contractId;
    period = { from: chosen.from, to: chosen.to };
    periodLabel = chosen.label;
  } else if (mode === "contract" && contractOptions.length > 0) {
    const chosen = contractOptions.find((c) => c.id === search.contract) ?? contractOptions.find((c) => c.isCurrent) ?? contractOptions[0]!;
    contractId = chosen.id;
    const to = chosen.endDate ?? today;
    period = { from: chosen.startDate, to: to < chosen.startDate ? chosen.startDate : to };
    periodLabel = `Since the contract started · ${formatShort(period.from)} – ${formatShort(period.to)}`;
  } else {
    mode = "range";
    period = fallbackRange();
    periodLabel = `${formatShort(period.from)} – ${formatShort(period.to)}`;
  }

  const typeIds = (Array.isArray(search.type) ? search.type : search.type ? [search.type] : []).filter((id) => typeById.has(id));
  const status: LeaveRegisterStatus = search.status === "all" ? "all" : "approved";
  const filters: LeaveRegisterFilters = {
    employeeId: employee?.id ?? null,
    mode,
    year,
    contractId,
    from: period.from,
    to: period.to,
    typeIds,
    status,
  };

  // A contract year compares with the leave year before it (when there is one); dates with the same dates a year earlier.
  let previousPeriod: ReportPeriod | null = null;
  if (mode === "range") previousPeriod = previousYearPeriod(period);
  else if (mode === "year") {
    const earlier = yearOptions.filter((o) => o.to < period.from).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
    previousPeriod = earlier ? { from: earlier.from, to: earlier.to } : null;
  }

  // ---- Leave in the period (and the same dates a year earlier).
  const loadRequests = async (window: ReportPeriod) => {
    const statuses = status === "all" ? [...APPROVED_STATUSES, ...WAITING_STATUSES] : APPROVED_STATUSES;
    const holidays = await (organizationId
      ? getOrganizationHolidayDatesInRange({
          organizationId,
          startDate: new Date(`${addDaysIso(window.from, -400)}T00:00:00.000Z`),
          endDate: new Date(`${addDaysIso(window.to, 400)}T00:00:00.000Z`),
        })
      : Promise.resolve([] as string[]));
    const requests = await prisma.leaveRequest.findMany({
      where: {
        ...orgWhere,
        status: { in: statuses },
        startDate: { lte: new Date(`${window.to}T23:59:59.999Z`) },
        endDate: { gte: new Date(`${window.from}T00:00:00.000Z`) },
        ...(employee ? { employeeId: employee.id } : {}),
        ...(typeIds.length > 0 ? { leaveTypeId: { in: typeIds } } : {}),
        employee: staffOnlyEmployeeWhere(),
      },
      orderBy: [{ startDate: "asc" }],
      select: {
        id: true,
        requestNumber: true,
        status: true,
        startDate: true,
        endDate: true,
        requestedQuantity: true,
        approvedAt: true,
        receivedAt: true,
        leaveTypeId: true,
        physicalDocumentReceivedAt: true,
        evaluation: true,
        documentWaivedAt: true,
        finalDecisionBy: { select: { firstName: true, lastName: true } },
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
            preferredName: true,
            department: { select: { name: true } },
          },
        },
        days: { select: { leaveDate: true, quantity: true }, orderBy: { leaveDate: "asc" } },
        _count: { select: { attachments: true } },
      },
    });
    const rows: ReportLeaveRequest[] = requests.map((request) => {
      const type = typeById.get(request.leaveTypeId);
      const startDate = iso(request.startDate);
      const endDate = iso(request.endDate);
      const total = Number(request.requestedQuantity.toString());
      let days = request.days.map((day) => ({ date: iso(day.leaveDate), quantity: Number(day.quantity.toString()) }));
      if (days.length === 0) {
        days = scaleDaysToTotal(
          buildChargeableLeaveDays(startDate, endDate, holidays, type?.category, type?.chargesWeekendBetween, type?.countsCalendarDays).map((d) => ({ date: d.date, quantity: d.quantity })),
          total,
        );
      }
      const documents = leaveDocumentStatus({
        evaluation: request.evaluation,
        legacy: {
          requiresDocument: Boolean(type?.requiresDocument),
          documentRequiredAfter: type?.documentRequiredAfter?.toString() ?? null,
          requestedQuantity: String(total),
        },
        attachmentCount: request._count.attachments,
        physicalDocumentReceived: request.physicalDocumentReceivedAt != null,
        waived: request.documentWaivedAt != null,
      });
      const needsDocument = documents.required;
      return {
        id: request.id,
        requestNumber: request.requestNumber,
        employeeId: request.employee.id,
        employeeNumber: request.employee.employeeNumber,
        displayName: displayName(request.employee),
        departmentName: request.employee.department?.name ?? null,
        leaveTypeId: request.leaveTypeId,
        isApproved: APPROVED_STATUSES.includes(request.status),
        statusLabel: leaveStatusLabel(request.status, type?.category),
        startDate,
        endDate,
        totalDays: Number.isFinite(total) ? total : 0,
        days: days.filter((d) => d.quantity > 0),
        approvedAt: (request.approvedAt ?? request.receivedAt)?.toISOString() ?? null,
        approvedByName: request.finalDecisionBy ? `${request.finalDecisionBy.firstName} ${request.finalDecisionBy.lastName}`.trim() : null,
        document: !needsDocument
          ? "not-needed"
          : request._count.attachments > 0
            ? "attached"
            : request.physicalDocumentReceivedAt
              ? "received"
              : request.documentWaivedAt
                ? "waived"
                : "missing",
      };
    });
    return {
      rows: rows.map((row) => requestInPeriod(row, window, today)).filter((row) => row.daysInPeriod > 0),
      holidays: new Set(holidays),
    };
  };

  const [current, previous] = await Promise.all([
    loadRequests(period),
    previousPeriod ? loadRequests(previousPeriod) : Promise.resolve(null),
  ]);
  const rows = current.rows;
  const holidays = current.holidays;

  const absences = buildAbsences(rows, period, holidays);
  const byType = totalsByType(rows);
  const previousByType = previous ? totalsByType(previous.rows) : null;

  // ---- Balances for the chosen leave year (same rules as the person's Leave tab).
  const chosenYear = mode === "year" ? yearOptions.find((o) => o.key === year) ?? null : null;
  const balanceByType = new Map<string, LeaveTypeSummary["balance"]>();
  const yearEndByType = new Map<string, LeaveTypeSummary["yearEnd"]>();
  if (employee && chosenYear) {
    const contract = contracts.find((c) => c.id === chosenYear.contractId)!;
    const own = balances.filter((b) => b.contractId === chosenYear.contractId);
    const wholeContract = own.filter((b) => b.leaveYearBasis == null);
    let leaveYears: Parameters<typeof resolveYearScopedBalanceAmounts>[0]["leaveYears"] = [];
    let usage: Awaited<ReturnType<typeof getEmployeeLeaveYearUsage>> = [];
    if (wholeContract.length > 0) {
      const [stored, used] = await Promise.all([
        prisma.employmentContractLeaveYear.findMany({
          where: { contractId: contract.id },
          orderBy: { yearIndex: "asc" },
        }),
        getEmployeeLeaveYearUsage(employee.id, contract.id),
      ]);
      leaveYears = stored.map((y) => ({
        yearIndex: y.yearIndex,
        periodStart: iso(y.periodStart),
        periodEnd: y.periodEnd ? iso(y.periodEnd) : null,
        vacationDays: y.vacationDays?.toString() ?? null,
        personalDays: y.personalDays?.toString() ?? null,
        additionalVacationDays: y.additionalVacationDays?.toString() ?? null,
        sickDays: y.sickDays?.toString() ?? null,
      }));
      usage = used;
    }
    const yearIndex = contractYearIndex(contract.startDate, new Date(`${chosenYear.from}T00:00:00.000Z`));
    for (const balance of own) {
      const type = typeById.get(balance.leaveTypeId);
      if (!type) continue;
      if (balance.leaveYearBasis != null) {
        if (iso(balance.cycleStart) !== chosenYear.from) continue;
        const available = Number(balance.availableBalance.toString());
        balanceByType.set(balance.leaveTypeId, {
          entitlement: Number(balance.entitlement.toString()),
          carriedForward: Number(balance.carriedForward.toString()),
          adjustments: Number(balance.adjustments.toString()),
          expired: Number(balance.expired.toString()),
          available,
        });
        const cycleEnd = iso(balance.cycleEnd);
        // Use-or-lose matters for vacation; other leave not carrying over is normal.
        if (cycleEnd >= today && type.category === "VACATION") {
          const hasNextCycle = contract.endDate == null || iso(contract.endDate) > cycleEnd;
          const preview = previewYearEndLoss({
            cycleEnd: balance.cycleEnd,
            availableBalance: available,
            carryForwardAllowed: type.carryForwardAllowed,
            carryForwardLimit: type.carryForwardLimit?.toString() ?? null,
            carryForwardExpiryDays: type.carryForwardExpiryDays,
            hasNextCycle,
          });
          if (preview.lost > 0) yearEndByType.set(balance.leaveTypeId, { lost: preview.lost, carried: preview.carried, cycleEnd });
        }
      } else {
        const scoped = resolveYearScopedBalanceAmounts({
          leaveTypeCategory: type.category,
          leaveTypeCode: type.code,
          leaveYears,
          currentYearIndex: yearIndex,
          usage,
          ledger: {
            entitlement: balance.entitlement.toString(),
            reserved: balance.reserved.toString(),
            taken: balance.taken.toString(),
            availableBalance: balance.availableBalance.toString(),
          },
        });
        balanceByType.set(balance.leaveTypeId, {
          entitlement: Number(scoped.entitlement),
          carriedForward: scoped.rolledOverFromPriorYears == null ? null : Number(scoped.rolledOverFromPriorYears),
          adjustments: scoped.yearScoped ? null : Number(balance.adjustments.toString()),
          expired: scoped.yearScoped ? null : Number(balance.expired.toString()),
          available: Number(scoped.availableBalance),
        });
      }
    }
  }

  const shownTypes = types.filter((type) =>
    typeIds.length > 0 ? typeIds.includes(type.id) : byType.has(type.id) || balanceByType.has(type.id),
  );
  const summaries: LeaveTypeSummary[] = shownTypes.map((type) => {
    const totals = byType.get(type.id);
    return {
      type,
      used: totals?.used ?? 0,
      booked: totals?.booked ?? 0,
      requests: totals?.requests ?? 0,
      balance: balanceByType.get(type.id) ?? null,
      yearEnd: yearEndByType.get(type.id) ?? null,
      previousUsed: previousByType ? roundDays((previousByType.get(type.id)?.used ?? 0) + (previousByType.get(type.id)?.booked ?? 0)) : null,
      frequency: frequencyOf(absences.filter((a) => a.leaveTypeId === type.id), holidays),
    };
  });

  const totals = rows.reduce(
    (acc, row) => {
      const paid = typeById.get(row.leaveTypeId)?.isPaid ?? true;
      acc.used = roundDays(acc.used + row.used);
      acc.booked = roundDays(acc.booked + row.booked);
      if (paid) acc.paidUsed = roundDays(acc.paidUsed + row.daysInPeriod);
      else acc.unpaidUsed = roundDays(acc.unpaidUsed + row.daysInPeriod);
      acc.requests += 1;
      return acc;
    },
    { used: 0, booked: 0, paidUsed: 0, unpaidUsed: 0, requests: 0 },
  );

  const { months, byType: monthlyMap } = monthlyByType(rows, period, today);
  const monthly = types
    .filter((type) => monthlyMap.has(type.id))
    .map((type) => ({ typeId: type.id, cells: monthlyMap.get(type.id)! }));

  // Pace: vacation entitlement for the chosen leave year.
  let pace: LeaveRegisterReport["pace"] = null;
  if (chosenYear) {
    const vacationTypes = leaveTypes.filter((t) => t.category === "VACATION" && (typeIds.length === 0 || typeIds.includes(t.id)));
    const entitlement = vacationTypes.reduce((acc, t) => {
      const balance = balanceByType.get(t.id);
      return acc + (balance ? balance.entitlement + (balance.carriedForward ?? 0) + (balance.adjustments ?? 0) : 0);
    }, 0);
    if (entitlement > 0) {
      const vacationIds = new Set(vacationTypes.map((t) => t.id));
      pace = { entitlement: roundDays(entitlement), ...paceSeries(rows.filter((r) => vacationIds.has(r.leaveTypeId)), period, today, entitlement) };
    }
  }

  const sickIds = new Set(leaveTypes.filter((t) => t.category === "SICK").map((t) => t.id));
  const sickAbsences = absences.filter((a) => sickIds.has(a.leaveTypeId));
  const sickRows = rows.filter((r) => sickIds.has(r.leaveTypeId));
  const canSeeSickPatterns = Boolean(capabilities?.can("leave.manage") || capabilities?.can("people.manage"));

  const people = employee ? [] : frequencyByPerson(rows, absences, holidays);
  const sickByPerson: Record<string, Frequency> = {};
  if (!employee && canSeeSickPatterns) {
    for (const person of people) {
      const own = sickAbsences.filter((a) => a.employeeId === person.employeeId);
      if (own.length > 0) sickByPerson[person.employeeId] = frequencyOf(own, holidays);
    }
  }

  const departmentMap = new Map<string, { name: string; byType: Record<string, number>; people: Set<string> }>();
  if (!employee) {
    for (const row of rows) {
      const name = row.departmentName ?? "No department";
      const entry = departmentMap.get(name) ?? { name, byType: {}, people: new Set<string>() };
      entry.byType[row.leaveTypeId] = roundDays((entry.byType[row.leaveTypeId] ?? 0) + row.daysInPeriod);
      entry.people.add(row.employeeId);
      departmentMap.set(name, entry);
    }
  }

  return {
    filters,
    today,
    period,
    periodLabel,
    previousPeriod,
    employees,
    employee,
    contracts: contractOptions,
    yearOptions,
    types,
    rows,
    summaries,
    totals,
    months,
    monthly,
    pace,
    absences,
    frequency: frequencyOf(absences, holidays),
    sickFrequency: sickIds.size > 0 && sickRows.length > 0 ? frequencyOf(sickAbsences, holidays) : null,
    lengths: lengthSpread(absences),
    weekdays: weekdaySpread(canSeeSickPatterns ? rows : rows.filter((r) => !sickIds.has(r.leaveTypeId)), period),
    monthOfYear: monthOfYearSpread(rows, period),
    people,
    sickByPerson,
    departments: [...departmentMap.values()]
      .map((d) => ({ name: d.name, byType: d.byType, people: d.people.size }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    bradfordBands: parseBradfordBands(bandsSetting?.status === "ACTIVE" ? bandsSetting.value : null),
    canSeeSickPatterns,
  };
}
