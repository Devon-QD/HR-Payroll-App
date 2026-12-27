/**
 * Leave booked in a later leave year (contract year) before that year starts:
 * the year is opened on demand with its own allowance, audited, never past
 * the contract end; the year-end job later adds the carried vacation once.
 *
 * Runs the real services against a small in-memory stand-in for Prisma.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { id: string };

const store = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  seq: 0,
}));

vi.mock("@/lib/prisma", () => {
  const num = (value: unknown) =>
    value != null && typeof value === "object" && "toString" in value
      ? Number(String(value))
      : (value as number);

  const cmp = (value: unknown) =>
    value instanceof Date ? value.getTime() : num(value);

  function matchField(value: unknown, condition: unknown): boolean {
    if (condition === null) {
      return value == null;
    }
    if (
      condition != null &&
      typeof condition === "object" &&
      !(condition instanceof Date) &&
      !("toFixed" in (condition as object))
    ) {
      const ops = condition as Record<string, unknown>;
      for (const [op, operand] of Object.entries(ops)) {
        if (op === "lte" && !(cmp(value) <= cmp(operand))) return false;
        if (op === "lt" && !(cmp(value) < cmp(operand))) return false;
        if (op === "gte" && !(cmp(value) >= cmp(operand))) return false;
        if (op === "gt" && !(cmp(value) > cmp(operand))) return false;
        if (op === "in" && !(operand as unknown[]).includes(value)) return false;
        if (op === "not" && value === operand) return false;
      }
      return true;
    }
    if (condition instanceof Date) {
      return value instanceof Date && value.getTime() === condition.getTime();
    }
    return value === condition;
  }

  // Relation filters (employee, contract, leaveType) and OR are not modelled:
  // the fixtures hold one organisation of staff with active leave types.
  const RELATIONS = new Set(["employee", "contract", "leaveType", "OR", "AND"]);

  function matches(row: Row, where: Record<string, unknown> = {}): boolean {
    return Object.entries(where).every(([key, condition]) => {
      if (RELATIONS.has(key)) return true;
      if (key.includes("_") && condition && typeof condition === "object") {
        // Compound unique (organizationId_settingCode).
        return matches(row, condition as Record<string, unknown>);
      }
      if (condition === undefined) return true;
      return matchField(row[key], condition);
    });
  }

  function sortRows(rows: Row[], orderBy: unknown): Row[] {
    const orders = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [])
      .flatMap((entry) => Object.entries(entry as Record<string, unknown>))
      .filter(([, dir]) => typeof dir === "string");
    return [...rows].sort((a, b) => {
      for (const [key, dir] of orders) {
        const diff = cmp(a[key]) - cmp(b[key]);
        if (diff !== 0) return dir === "desc" ? -diff : diff;
      }
      return 0;
    });
  }

  function withLeaveType(row: Row): Row {
    if (!("leaveTypeId" in row)) return row;
    const leaveType = store.tables.leaveType?.find(
      (type) => type.id === row.leaveTypeId,
    );
    return leaveType ? { ...row, leaveType } : row;
  }

  function delegate(table: string) {
    const rows = () => (store.tables[table] ??= []);
    return {
      findMany: async (args: { where?: Record<string, unknown>; orderBy?: unknown } = {}) =>
        sortRows(rows().filter((row) => matches(row, args.where)), args.orderBy).map(
          withLeaveType,
        ),
      findFirst: async (args: { where?: Record<string, unknown>; orderBy?: unknown } = {}) => {
        const found = sortRows(
          rows().filter((row) => matches(row, args.where)),
          args.orderBy,
        )[0];
        return found ? withLeaveType(found) : null;
      },
      findUnique: async (args: { where: Record<string, unknown> }) => {
        const found = rows().find((row) => matches(row, args.where));
        return found ? withLeaveType(found) : null;
      },
      create: async (args: { data: Record<string, unknown> }) => {
        store.seq += 1;
        // Column defaults of a new balance row (zeros, not superseded).
        const defaults =
          table === "employeeLeaveBalance"
            ? Object.fromEntries(
                ["openingBalance", "accrued", "adjustments", "carriedForward", "reserved", "taken", "expired"].map(
                  (key) => [key, 0],
                ),
              )
            : {};
        const row = {
          id: `${table}-${store.seq}`,
          ...defaults,
          supersededAt: null,
          ...args.data,
        } as Row;
        rows().push(row);
        return row;
      },
      update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = rows().find((candidate) => candidate.id === args.where.id);
        if (!row) throw new Error(`${table} ${args.where.id} not found`);
        Object.assign(row, args.data);
        return row;
      },
    };
  }

  const prisma: Record<string, unknown> = {
    // No leave here is given for an event.
    leaveEventVersion: { findMany: async () => [] },
    leaveRequestEvent: { findUnique: async () => null },
    // Nobody here is under an employment profile.
    employeeProfileAssignment: { findMany: async () => [] },
    employmentContract: delegate("employmentContract"),
    domainSetting: delegate("domainSetting"),
    employeeRecognisedService: delegate("employeeRecognisedService"),
    leaveType: delegate("leaveType"),
    leaveEntitlementRule: delegate("leaveEntitlementRule"),
    employeeLeaveBalance: delegate("employeeLeaveBalance"),
    employmentContractLeaveYear: delegate("employmentContractLeaveYear"),
    leaveBalanceTransaction: delegate("leaveBalanceTransaction"),
    auditEvent: delegate("auditEvent"),
    organizationHoliday: delegate("organizationHoliday"),
    leaveOverride: delegate("leaveOverride"),
    leaveRequestDay: delegate("leaveRequestDay"),
  };
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
    // Interactive transactions see the same store (no rollback needed here).
    const tx = { ...prisma };
    delete (tx as Record<string, unknown>).$transaction;
    return fn(tx);
  };
  return { prisma };
});

vi.mock("@/src/modules/hr/data/get-organization-holidays", () => ({
  getOrganizationHolidayDatesInRange: async () => [],
}));

// The document rules have their own tests; here no document is ever needed.
vi.mock("@/src/modules/hr/services/evaluate-leave-documents", async () => {
  const rules = await import("@/src/modules/hr/lib/leave-document-rules");
  return {
    evaluateLeaveDocuments: async (input: { leaveTypeId: string; leaveTypeName: string; category: string; startDate: Date; endDate: Date; quantity: number }) =>
      rules.evaluateLeaveApplication({
        request: {
          leaveTypeId: input.leaveTypeId,
          leaveTypeName: input.leaveTypeName,
          category: input.category,
          startDate: input.startDate.toISOString().slice(0, 10),
          endDate: input.endDate.toISOString().slice(0, 10),
          quantity: input.quantity,
        },
        ruleSet: { match: "ANY", rules: [], missingDocumentMode: null, documentDueDays: null, documentReminderDays: null, allowsDocumentWaiver: false },
        history: [],
        gap: { days: 2, basis: "WORKING" },
        holidays: new Set(),
        leaveYear: null,
        available: null,
        requiresBalance: false,
      }),
  };
});

import { Prisma } from "@/generated/prisma/client";
import { postLeaveCarryForwards } from "@/src/modules/hr/services/post-leave-carry-forward";
import {
  ensureRollingLeaveCyclesForContract,
  LEAVE_YEAR_OPENED_EARLY_ACTION,
  openLeaveYearForDate,
  projectUnopenedLeaveYears,
} from "@/src/modules/hr/services/rolling-leave-cycles";
import { shortensApprovedLeave, validateContractLeaveRequest } from "@/src/modules/hr/services/validate-contract-leave-request";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (value: number) => new Prisma.Decimal(value);

const TYPES = [
  { id: "lt-vac", code: "VAC", name: "Vacation", category: "VACATION", carryForwardAllowed: true },
  { id: "lt-sick", code: "SICK", name: "Sick", category: "SICK", carryForwardAllowed: false },
  { id: "lt-pers", code: "PERSONAL", name: "Personal", category: "PERSONAL", carryForwardAllowed: false },
];

function seedTypes() {
  store.tables.leaveType = TYPES.map((type) => ({
    ...type,
    organizationId: "org-1",
    isActive: true,
    requiresBalance: true,
    allowsNegativeBalance: false,
    leaveYearBasis: null,
    sortOrder: 0,
    carryForwardLimit: null,
    carryForwardExpiryDays: null,
    maximumConsecutiveDays: null,
    requiresDocument: false,
    documentRequiredAfter: null,
    minimumNoticeDays: 0,
  }));
}

function balanceRow(input: {
  id: string;
  contractId: string;
  leaveTypeId: string;
  start: string;
  end: string;
  entitlement: number;
  basis: string;
}): Row {
  return {
    id: input.id,
    employeeId: "emp-1",
    contractId: input.contractId,
    leaveTypeId: input.leaveTypeId,
    cycleStart: d(input.start),
    cycleEnd: d(input.end),
    entitlement: dec(input.entitlement),
    availableBalance: dec(input.entitlement),
    openingBalance: dec(0),
    accrued: dec(0),
    adjustments: dec(0),
    carriedForward: dec(0),
    reserved: dec(0),
    taken: dec(0),
    expired: dec(0),
    leaveYearBasis: input.basis,
    contract: { endDate: null },
    supersededAt: null,
  };
}

/**
 * A converted 3-year contract like CON-00011: contract year 1 runs
 * 12 Jan 2026 – 11 Jan 2027 and only year 1 has balances.
 */
function seedConvertedContract() {
  seedTypes();
  store.tables.employmentContract = [
    {
      id: "con-1",
      employeeId: "emp-1",
      startDate: d("2026-01-12"),
      endDate: d("2029-01-11"),
      vacationLeaveDaysOverride: null,
      sickLeaveDaysOverride: null,
      employee: {
        organizationId: "org-1",
        employmentType: "FULL_TIME",
        hireDate: d("2026-01-12"),
        workforceCategory: "STAFF",
      },
    },
  ];
  store.tables.domainSetting = [
    {
      id: "set-1",
      organizationId: "org-1",
      settingCode: "leave.year",
      status: "ACTIVE",
      value: { basis: "CONTRACT_YEAR" },
    },
  ];
  store.tables.employmentContractLeaveYear = [1, 2, 3].map((yearIndex) => ({
    id: `ly-${yearIndex}`,
    contractId: "con-1",
    yearIndex,
    periodStart: d(`${2025 + yearIndex}-01-12`),
    periodEnd: d(`${2026 + yearIndex}-01-11`),
    vacationDays: dec([15, 20, 30][yearIndex - 1]),
    additionalVacationDays: null,
    sickDays: dec(14),
    personalDays: dec(5),
  }));
  store.tables.employeeLeaveBalance = [
    balanceRow({ id: "y1-vac", contractId: "con-1", leaveTypeId: "lt-vac", start: "2026-01-12", end: "2027-01-11", entitlement: 15, basis: "CONTRACT_YEAR" }),
    balanceRow({ id: "y1-sick", contractId: "con-1", leaveTypeId: "lt-sick", start: "2026-01-12", end: "2027-01-11", entitlement: 14, basis: "CONTRACT_YEAR" }),
    balanceRow({ id: "y1-pers", contractId: "con-1", leaveTypeId: "lt-pers", start: "2026-01-12", end: "2027-01-11", entitlement: 5, basis: "CONTRACT_YEAR" }),
  ];
}

function balances(contractId = "con-1") {
  return (store.tables.employeeLeaveBalance ?? [])
    .filter((row) => row.contractId === contractId)
    .map((row) => ({
      type: String(row.leaveTypeId).replace("lt-", ""),
      start: (row.cycleStart as Date).toISOString().slice(0, 10),
      end: (row.cycleEnd as Date).toISOString().slice(0, 10),
      entitlement: Number(String(row.entitlement)),
      carried: Number(String(row.carriedForward)),
      reserved: Number(String(row.reserved)),
      available: Number(String(row.availableBalance)),
      expired: Number(String(row.expired)),
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.start.localeCompare(b.start));
}

function audits() {
  return (store.tables.auditEvent ?? []).filter(
    (event) => event.action === LEAVE_YEAR_OPENED_EARLY_ACTION,
  );
}

beforeEach(() => {
  store.tables = {};
  store.seq = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(d("2026-12-04"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("booking in a later contract year before it starts", () => {
  it("opens contract year 2 with its own allowance and books against it", async () => {
    seedConvertedContract();
    const before = JSON.stringify(store.tables.employeeLeaveBalance);

    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1",
      contractId: "con-1",
      leaveTypeId: "lt-vac",
      startDate: d("2027-01-20"),
      endDate: d("2027-01-22"),
      actorUserId: "user-1",
    });

    const year2Vac = store.tables.employeeLeaveBalance.find(
      (row) => row.leaveTypeId === "lt-vac" && (row.cycleStart as Date).getTime() === d("2027-01-12").getTime(),
    );
    expect(year2Vac).toBeDefined();
    expect(validated.leaveBalanceId).toBe(year2Vac!.id);
    expect(validated.requestedQuantity.toString()).toBe("3");

    // Year 2 of every leave type, each with its own allowance; not year 3.
    expect(balances().filter((row) => row.start === "2027-01-12")).toEqual([
      { type: "pers", start: "2027-01-12", end: "2028-01-11", entitlement: 5, carried: 0, reserved: 0, available: 5, expired: 0 },
      { type: "sick", start: "2027-01-12", end: "2028-01-11", entitlement: 14, carried: 0, reserved: 0, available: 14, expired: 0 },
      { type: "vac", start: "2027-01-12", end: "2028-01-11", entitlement: 20, carried: 0, reserved: 0, available: 20, expired: 0 },
    ]);
    expect(balances().some((row) => row.start === "2028-01-12")).toBe(false);

    // Existing rows untouched; one audit event per row opened early.
    expect(JSON.stringify(store.tables.employeeLeaveBalance.slice(0, 3))).toBe(before);
    expect(audits()).toHaveLength(3);
    expect(audits()[0]).toMatchObject({
      userId: "user-1",
      entityType: "EmploymentContract",
      entityId: "con-1",
      newValues: expect.objectContaining({ contractYear: 2, requestedFor: "2027-01-20" }),
    });

    // Asking again (another request, the form, the nightly job) adds nothing.
    await openLeaveYearForDate("con-1", d("2027-03-01"));
    await ensureRollingLeaveCyclesForContract("con-1");
    expect(balances()).toHaveLength(6);
    expect(audits()).toHaveLength(3);
  });

  it("refuses more than the later year's own allowance before its carry arrives", async () => {
    seedConvertedContract();
    await expect(
      validateContractLeaveRequest({
        employeeId: "emp-1",
        contractId: "con-1",
        leaveTypeId: "lt-vac",
        // 25 working days in year 2 (allowance 20).
        startDate: d("2027-02-01"),
        endDate: d("2027-03-05"),
      }),
    ).rejects.toThrow(/available balance of 20 days for the year starting 2027-01-12/);
  });

  it("refuses leave past the contract end and opens nothing", async () => {
    seedConvertedContract();
    await expect(
      validateContractLeaveRequest({
        employeeId: "emp-1",
        contractId: "con-1",
        leaveTypeId: "lt-vac",
        startDate: d("2029-01-14"),
        endDate: d("2029-01-16"),
      }),
    ).rejects.toThrow(/within the selected contract period/);
    await expect(
      validateContractLeaveRequest({
        employeeId: "emp-1",
        contractId: "con-1",
        leaveTypeId: "lt-vac",
        // Starts in the last contract year, ends after the contract.
        startDate: d("2029-01-10"),
        endDate: d("2029-01-15"),
      }),
    ).rejects.toThrow(/within the selected contract period/);

    expect(await openLeaveYearForDate("con-1", d("2029-02-01"))).toEqual({ created: 0 });
    expect(balances()).toHaveLength(3);
    expect(audits()).toHaveLength(0);
  });

  it("opens the last contract year clipped to the contract end", async () => {
    seedConvertedContract();
    await openLeaveYearForDate("con-1", d("2028-06-01"));
    const vac = balances().filter((row) => row.type === "vac");
    expect(vac.map((row) => [row.start, row.end, row.entitlement])).toEqual([
      ["2026-01-12", "2027-01-11", 15],
      ["2027-01-12", "2028-01-11", 20],
      ["2028-01-12", "2029-01-11", 30],
    ]);
  });

  it("shows a year not opened yet with its allowance, without writing", async () => {
    seedConvertedContract();
    const projected = await projectUnopenedLeaveYears("con-1", d("2029-01-11"));
    expect(
      projected
        .filter((grant) => grant.leaveType.code === "VAC")
        .map((grant) => [grant.contractYear, grant.entitlementDays]),
    ).toEqual([
      [2, 20],
      [3, 30],
    ]);
    expect(balances()).toHaveLength(3);
  });
});

describe("year-end carry into a year opened early", () => {
  it("adds the carried vacation once, keeps leave booked ahead, and never double-counts", async () => {
    seedConvertedContract();
    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1",
      contractId: "con-1",
      leaveTypeId: "lt-vac",
      startDate: d("2027-01-20"),
      endDate: d("2027-01-22"),
    });
    // The request is saved: 3 days reserved on year 2 (as create-leave-request does).
    const year2 = store.tables.employeeLeaveBalance.find(
      (row) => row.id === validated.leaveBalanceId,
    )!;
    year2.reserved = dec(3);
    year2.availableBalance = dec(17);
    // 4 vacation days used in year 1: 11 left at its end.
    const year1 = store.tables.employeeLeaveBalance.find((row) => row.id === "y1-vac")!;
    year1.taken = dec(4);
    year1.availableBalance = dec(11);

    // Year 1 ends; the nightly jobs run on 12 Jan 2027, then again later.
    vi.setSystemTime(d("2027-01-12"));
    await ensureRollingLeaveCyclesForContract("con-1");
    await postLeaveCarryForwards({ asOf: d("2027-01-12") });
    const once = balances();
    await ensureRollingLeaveCyclesForContract("con-1");
    await postLeaveCarryForwards({ asOf: d("2027-01-13") });
    await postLeaveCarryForwards({ asOf: d("2027-02-01") });

    expect(balances()).toEqual(once);
    const vac = once.filter((row) => row.type === "vac");
    expect(vac).toEqual([
      { type: "vac", start: "2026-01-12", end: "2027-01-11", entitlement: 15, carried: 0, reserved: 0, available: 0, expired: 0 },
      // 20 allowance + 11 rolled over − 3 booked ahead.
      { type: "vac", start: "2027-01-12", end: "2028-01-11", entitlement: 20, carried: 11, reserved: 3, available: 28, expired: 0 },
    ]);
    // Sick and personal do not carry: lost at the end of year 1, year 2 as granted.
    expect(once.filter((row) => row.type !== "vac")).toEqual([
      { type: "pers", start: "2026-01-12", end: "2027-01-11", entitlement: 5, carried: 0, reserved: 0, available: 0, expired: 5 },
      { type: "pers", start: "2027-01-12", end: "2028-01-11", entitlement: 5, carried: 0, reserved: 0, available: 5, expired: 0 },
      { type: "sick", start: "2026-01-12", end: "2027-01-11", entitlement: 14, carried: 0, reserved: 0, available: 0, expired: 14 },
      { type: "sick", start: "2027-01-12", end: "2028-01-11", entitlement: 14, carried: 0, reserved: 0, available: 14, expired: 0 },
    ]);

    const carryIn = store.tables.leaveBalanceTransaction.filter(
      (entry) => entry.leaveBalanceId === year2.id && entry.transactionType === "CARRY_FORWARD",
    );
    expect(carryIn).toHaveLength(1);
  });
});

describe("permanent staff on a calendar or anniversary leave year", () => {
  function seedPermanent(basis: "CALENDAR_YEAR" | "ANNIVERSARY") {
    seedTypes();
    store.tables.employmentContract = [
      {
        id: "con-p",
        employeeId: "emp-1",
        startDate: d("2025-04-01"),
        endDate: null,
        vacationLeaveDaysOverride: null,
        sickLeaveDaysOverride: null,
        employee: {
          organizationId: "org-1",
          employmentType: "FULL_TIME",
          hireDate: d("2025-04-01"),
          workforceCategory: "STAFF",
        },
      },
    ];
    store.tables.domainSetting = [
      { id: "set-1", organizationId: "org-1", settingCode: "leave.year", status: "ACTIVE", value: { basis } },
    ];
    store.tables.leaveEntitlementRule = [
      {
        id: "rule-vac",
        organizationId: "org-1",
        leaveTypeId: "lt-vac",
        isActive: true,
        employmentType: null,
        annualEntitlement: dec(15),
        accrualMethod: "ANNUAL_GRANT",
        prorateFirstYear: true,
        prorateFinalYear: true,
        minimumServiceMonths: 0,
        maximumServiceMonths: null,
        effectiveFrom: d("2020-01-01"),
        effectiveTo: null,
        priority: 0,
      },
    ];
    store.tables.employmentContractLeaveYear = [];
    store.tables.employeeLeaveBalance = [];
  }

  it("calendar year: next year's balance opens when leave is booked in it", async () => {
    seedPermanent("CALENDAR_YEAR");
    await ensureRollingLeaveCyclesForContract("con-p");
    expect(balances("con-p").map((row) => [row.start, row.end])).toEqual([
      ["2025-04-01", "2025-12-31"],
      ["2026-01-01", "2026-12-31"],
    ]);

    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1",
      contractId: "con-p",
      leaveTypeId: "lt-vac",
      startDate: d("2027-01-06"),
      endDate: d("2027-01-08"),
    });
    const next = store.tables.employeeLeaveBalance.find((row) => row.id === validated.leaveBalanceId)!;
    expect([(next.cycleStart as Date).toISOString().slice(0, 10), Number(String(next.entitlement))]).toEqual([
      "2027-01-01",
      15,
    ]);
    expect(audits()).toHaveLength(1);
  });

  it("anniversary year: the next anniversary year opens the same way", async () => {
    seedPermanent("ANNIVERSARY");
    await ensureRollingLeaveCyclesForContract("con-p");
    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1",
      contractId: "con-p",
      leaveTypeId: "lt-vac",
      startDate: d("2027-04-05"),
      endDate: d("2027-04-06"),
    });
    const next = store.tables.employeeLeaveBalance.find((row) => row.id === validated.leaveBalanceId)!;
    expect((next.cycleStart as Date).toISOString().slice(0, 10)).toBe("2027-04-01");
    expect(Number(String(next.entitlement))).toBe(15);
  });
});

describe("shortening leave already approved", () => {
  // Vacation that opens 11 months into each contract year (12 Dec 2026 here),
  // with 30 days' notice: both rules for starting leave, not for ending it.
  function seedWaitedVacation() {
    seedConvertedContract();
    const vacation = store.tables.leaveType.find((type) => type.id === "lt-vac")!;
    Object.assign(vacation, { waitBeforeUseMonths: 11, waitCountsEachYear: true, minimumNoticeDays: 30 });
  }
  const approved = { startDate: d("2026-12-01"), endDate: d("2026-12-10") };
  const givesBack = { leaveBalanceId: "y1-vac", quantity: dec(8), vacationSliceQuantity: null };

  it("a new request in the wait is refused", async () => {
    seedWaitedVacation();
    await expect(
      validateContractLeaveRequest({ employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac", startDate: d("2026-12-01"), endDate: d("2026-12-03"), skipNotice: true }),
    ).rejects.toThrow(/11 months/);
  });

  it("back early: an earlier last day is not refused for the wait or notice, and gives days back", async () => {
    seedWaitedVacation();
    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac",
      startDate: approved.startDate, endDate: d("2026-12-03"),
      approved, givesBack,
    });
    expect(validated.requestedQuantity.toString()).toBe("3");
    expect(validated.leaveBalanceId).toBe("y1-vac");
    expect(validated.shortNotice).toBeNull();
  });

  it("going back to the approved last day is not refused either", async () => {
    seedWaitedVacation();
    const validated = await validateContractLeaveRequest({
      employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac",
      startDate: approved.startDate, endDate: approved.endDate, skipNotice: true,
      approved, givesBack: { ...givesBack, quantity: dec(3) },
    });
    expect(validated.requestedQuantity.toString()).toBe("8");
  });

  it("a later last day or another first day is checked like new leave", async () => {
    seedWaitedVacation();
    await expect(
      validateContractLeaveRequest({ employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac", startDate: approved.startDate, endDate: d("2026-12-11"), skipNotice: true, approved, givesBack }),
    ).rejects.toThrow(/11 months/);
    await expect(
      validateContractLeaveRequest({ employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac", startDate: d("2026-12-02"), endDate: d("2026-12-03"), approved, givesBack }),
    ).rejects.toThrow(/notice/i);
  });

  it("the balance is still checked", async () => {
    seedWaitedVacation();
    const row = store.tables.employeeLeaveBalance.find((balance) => balance.id === "y1-vac")!;
    row.availableBalance = dec(1);
    await expect(
      validateContractLeaveRequest({
        employeeId: "emp-1", contractId: "con-1", leaveTypeId: "lt-vac",
        startDate: approved.startDate, endDate: d("2026-12-03"),
        // Taken from no balance (old records): nothing to give back.
        approved, givesBack: { leaveBalanceId: null, quantity: dec(8), vacationSliceQuantity: null },
      }),
    ).rejects.toThrow(/exceeds the available balance/);
  });
});

describe("shortensApprovedLeave", () => {
  const approved = { startDate: d("2026-12-01"), endDate: d("2026-12-10") };
  it("is the same first day and a last day no later", () => {
    expect(shortensApprovedLeave({ startDate: d("2026-12-01"), endDate: d("2026-12-03") }, approved)).toBe(true);
    expect(shortensApprovedLeave({ startDate: d("2026-12-01"), endDate: d("2026-12-10") }, approved)).toBe(true);
    expect(shortensApprovedLeave({ startDate: d("2026-12-01"), endDate: d("2026-12-11") }, approved)).toBe(false);
    expect(shortensApprovedLeave({ startDate: d("2026-12-02"), endDate: d("2026-12-03") }, approved)).toBe(false);
    expect(shortensApprovedLeave({ startDate: d("2026-12-01"), endDate: d("2026-11-30") }, approved)).toBe(false);
    expect(shortensApprovedLeave({ startDate: d("2026-12-01"), endDate: d("2026-12-03") }, null)).toBe(false);
  });
});
