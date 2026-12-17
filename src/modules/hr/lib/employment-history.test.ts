import { describe, expect, it } from "vitest";

import {
  buildComingUp,
  buildHistoryBar,
  buildKeyDates,
  contractLength,
  contractTerms,
  describeChangedFields,
  formatServiceLength,
  groupHistoryEvents,
  historyFilterFor,
  type HistoryContract,
  type HistoryEvent,
  type HistoryLeave,
  type HistoryViewer,
} from "@/src/modules/hr/lib/employment-history";

function contract(overrides: Partial<HistoryContract>): HistoryContract {
  return {
    id: "c1",
    startDate: "2026-07-01",
    endDate: "2029-06-30",
    probationEndDate: "2027-01-01",
    status: "ACTIVE",
    changeType: "INITIAL",
    isCurrent: true,
    jobTitle: "Senior ICT Officer",
    ...overrides,
  };
}

function leave(overrides: Partial<HistoryLeave>): HistoryLeave {
  return {
    id: "l1",
    startDate: "2026-08-13",
    endDate: "2026-08-16",
    status: "APPROVED",
    leaveTypeName: "Vacation Leave",
    days: 3,
    href: "/people/leave/l1",
    ...overrides,
  };
}

const SELF: HistoryViewer = { seesLeaveBalance: true, seesRenewalDecision: false, isSelf: true };
const HR: HistoryViewer = { seesLeaveBalance: true, seesRenewalDecision: true, isSelf: false };
const COLLEAGUE: HistoryViewer = { seesLeaveBalance: false, seesRenewalDecision: false, isSelf: false };

describe("buildHistoryBar", () => {
  it("draws probation, the current term and its final three months without overlap", () => {
    const bar = buildHistoryBar({ hireDate: "2026-07-01", terminationDate: null, contracts: [contract({})], leaves: [], today: "2026-12-03" })!;
    expect(bar.segments.map((segment) => segment.kind)).toEqual(["probation", "current", "ending"]);
    expect(bar.segments[0]).toMatchObject({ from: "2026-07-01", to: "2027-01-01", left: 0 });
    expect(bar.segments.at(-1)).toMatchObject({ from: "2029-03-30", to: "2029-06-30" });
    const total = bar.segments.reduce((sum, segment) => sum + segment.width, 0);
    expect(Math.round(total)).toBe(100);
    expect(bar.todayLeft).toBeGreaterThan(10);
    expect(bar.todayLeft).toBeLessThan(20);
    expect(bar.contracts).toEqual([]);
  });

  it("shows earlier terms, the gap between them and a label per contract", () => {
    const bar = buildHistoryBar({
      hireDate: "2021-02-01",
      terminationDate: null,
      contracts: [
        contract({ id: "a", startDate: "2021-02-01", endDate: "2024-01-31", probationEndDate: "2021-08-01", isCurrent: false, status: "EXPIRED" }),
        contract({ id: "b", startDate: "2024-02-15", endDate: "2027-01-31", probationEndDate: null, changeType: "RENEWAL" }),
      ],
      leaves: [],
      today: "2026-12-03",
    })!;
    expect(bar.segments.map((segment) => segment.kind)).toEqual(["probation", "earlier", "gap", "current", "ending"]);
    expect(bar.contracts.map((label) => label.label)).toEqual(["Contract 1 · 2021 – 2024", "Contract 2 · 2024 – 2027"]);
  });

  it("treats an amendment as part of the same contract", () => {
    const terms = contractTerms([
      contract({ id: "a", isCurrent: false, status: "SUPERSEDED" }),
      contract({ id: "b", startDate: "2027-03-01", endDate: "2029-12-31", changeType: "SALARY_ADJUSTMENT", probationEndDate: null }),
    ]);
    expect(terms).toHaveLength(1);
    expect(terms[0]).toMatchObject({ id: "a", endDate: "2029-12-31", isCurrent: true, probationEndDate: "2027-01-01" });
  });

  it("ignores drafts and cancelled contracts", () => {
    expect(contractTerms([contract({ status: "DRAFT" }), contract({ id: "x", status: "CANCELLED" })])).toEqual([]);
  });

  it("puts a tick for each approved leave, with its dates in the label", () => {
    const bar = buildHistoryBar({
      hireDate: "2026-07-01",
      terminationDate: null,
      contracts: [contract({})],
      leaves: [leave({}), leave({ id: "l2", status: "REJECTED" }), leave({ id: "l3", status: "RECEIVED", leaveTypeName: "Sick Leave", startDate: "2026-09-02", endDate: "2026-09-02", days: 1 })],
      today: "2026-12-03",
    })!;
    expect(bar.leaveTicks.map((tick) => tick.label)).toEqual([
      "Vacation Leave · 3 days · 13 Aug 2026 – 16 Aug 2026",
      "Sick Leave · 1 day · 2 Sep 2026",
    ]);
  });

  it("returns nothing without a start date", () => {
    expect(buildHistoryBar({ hireDate: null, terminationDate: null, contracts: [], leaves: [], today: "2026-12-03" })).toBeNull();
  });
});

describe("buildKeyDates", () => {
  it("gives the length of service and a countdown when the contract ends soon", () => {
    const keys = buildKeyDates({
      hireDate: "2021-02-01",
      terminationDate: null,
      contracts: [contract({ startDate: "2024-02-15", endDate: "2027-01-31", probationEndDate: null })],
      vacationAvailable: 18,
      today: "2026-12-03",
      viewer: HR,
    });
    expect(keys).toEqual({ service: "5 yrs 10 mths", contractEnd: { date: "2027-01-31", label: "in 59 days", warn: true }, vacationLeft: 18 });
  });

  it("hides the leave balance from people who can't see it", () => {
    const keys = buildKeyDates({ hireDate: "2026-07-01", terminationDate: null, contracts: [contract({})], vacationAvailable: 20, today: "2026-12-03", viewer: COLLEAGUE });
    expect(keys.vacationLeft).toBeNull();
    expect(keys.contractEnd).toMatchObject({ label: "30 Jun 2029", warn: false });
  });
});

describe("buildComingUp", () => {
  const base = {
    hireDate: "2021-02-01",
    terminationDate: null,
    contracts: [contract({ startDate: "2024-02-15", endDate: "2027-01-31", probationEndDate: null })],
    leaves: [leave({ id: "next", startDate: "2026-12-22", endDate: "2026-12-24" })],
    vacationAtRisk: { availableDays: 8, contractEndDateIso: "2027-01-31" },
    today: "2026-12-03",
    contractHref: "/contracts",
  };

  it("shows HR the renewal decision (overdue), vacation at risk, booked leave and the anniversary", () => {
    const items = buildComingUp({ ...base, viewer: HR });
    expect(items.map((item) => item.id)).toEqual(["renewal", "vacation-risk", "next-leave", "anniversary"]);
    expect(items[0]!.detail).toBe("by 2 Nov 2026 · overdue");
    expect(items[3]!.title).toBe("6 years of service");
  });

  it("shows the employee the contract end instead of the renewal decision", () => {
    const items = buildComingUp({ ...base, viewer: SELF });
    expect(items.map((item) => item.id)).toEqual(["contract-end", "vacation-risk", "next-leave", "anniversary"]);
    expect(items[0]!.detail).toBe("31 Jan 2027 · in 59 days");
  });

  it("never shows leave items to someone who can't see leave balances", () => {
    expect(buildComingUp({ ...base, viewer: COLLEAGUE }).map((item) => item.id)).not.toContain("vacation-risk");
  });

  it("skips the renewal once the next contract exists", () => {
    const items = buildComingUp({
      ...base,
      contracts: [...base.contracts, contract({ id: "r", startDate: "2027-02-01", endDate: "2030-01-31", changeType: "RENEWAL", status: "APPROVED", isCurrent: false, probationEndDate: null })],
      viewer: HR,
    });
    expect(items.map((item) => item.id)).not.toContain("renewal");
  });

  it("names probation for the reader", () => {
    const input = { ...base, contracts: [contract({})], vacationAtRisk: null, leaves: [] };
    expect(buildComingUp({ ...input, viewer: SELF })[0]).toMatchObject({ title: "Probation ends", detail: "1 Jan 2027 · in 29 days", warn: true });
    expect(buildComingUp({ ...input, viewer: HR })[0]!.title).toBe("Probation confirmation due");
  });

  it("warns about probation inside the warning window only", () => {
    const input = { ...base, contracts: [contract({})], vacationAtRisk: null, leaves: [], viewer: HR };
    expect(buildComingUp(input)[0]!.warn).toBe(true); // 29 days, default 30
    expect(buildComingUp({ ...input, probationWarningDays: 14 })[0]!.warn).toBe(false);
    expect(buildComingUp({ ...input, probationWarningDays: 29 })[0]!.warn).toBe(true);
  });

  it("is empty after the employee has left", () => {
    expect(buildComingUp({ ...base, terminationDate: "2026-11-30", viewer: HR })).toEqual([]);
  });
});

describe("groupHistoryEvents", () => {
  const event = (id: string, at: string, kind: HistoryEvent["kind"]): HistoryEvent => ({ id, at, kind, title: id, detail: "", href: null });

  it("groups newest first by year and moves earlier qualifications to Before joining", () => {
    const { groups, beforeJoining } = groupHistoryEvents(
      [event("hire", "2026-07-01", "hire"), event("degree", "2022-07-07", "qualification"), event("leave", "2026-08-13", "leave"), event("doc", "2026-07-01", "correspondence")],
      "2026-07-01",
    );
    expect(groups.map((group) => [group.label, group.events.map((row) => row.id)])).toEqual([["2026", ["leave", "doc", "hire"]]]);
    expect(beforeJoining.map((row) => row.id)).toEqual(["degree"]);
  });
});

describe("helpers", () => {
  it("formats service length", () => {
    expect(formatServiceLength("2026-07-01", "2026-12-03")).toBe("5 mths");
    expect(formatServiceLength("2025-12-03", "2026-12-03")).toBe("1 yr");
    expect(formatServiceLength("2026-11-20", "2026-12-03")).toBe("Under a month");
  });

  it("describes a contract's length", () => {
    expect(contractLength("2024-02-15", "2027-01-31")).toBe("3 years");
    expect(contractLength("2026-07-01", "2026-12-31")).toBe("6 months");
    expect(contractLength("2026-07-01", null)).toBeNull();
  });

  it("maps kinds to filters", () => {
    expect(historyFilterFor("change")).toBe("documents");
    expect(historyFilterFor("qualification")).toBe("development");
    expect(historyFilterFor("contract")).toBe("employment");
  });

  it("names changed fields without values", () => {
    expect(describeChangedFields({ addressLine1: "x", city: "y", personalEmail: "z" })).toBe("address, sign-in email");
    expect(describeChangedFields(null)).toBe("details");
  });
});
