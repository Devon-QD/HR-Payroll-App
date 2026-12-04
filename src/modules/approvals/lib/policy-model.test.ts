import { describe, expect, it } from "vitest";

import {
  filterPolicies,
  findBottlenecks,
  findSeparationOfDutiesRisks,
  findUnresolvablePermissionSteps,
  findVacantPositionSteps,
  sequenceText,
  sortFindings,
  summarise,
  type PolicyView,
} from "@/src/modules/approvals/lib/policy-model";

function policy(partial: Partial<PolicyView>): PolicyView {
  return {
    key: "leave:vacation",
    name: "Vacation leave",
    module: "Leave",
    trigger: "An employee requests leave",
    appliesTo: "All staff",
    steps: [
      { kind: "APPROVE", label: "Supervisor", authority: "SUPERVISOR" },
      { kind: "VERIFY", label: "HR", authority: "PERMISSION", permission: "leave.manage" },
    ],
    source: "CONFIGURED",
    status: "ACTIVE",
    rules: [],
    editHref: null,
    editLabel: null,
    pending: 0,
    oldestPendingAt: null,
    lastChangedAt: null,
    ...partial,
  };
}

describe("policy directory", () => {
  it("shows the sequence", () => {
    expect(sequenceText(policy({}).steps)).toBe("Supervisor → HR");
  });

  it("filters by text, module and source", () => {
    const list = [policy({}), policy({ key: "pay", name: "Pay run", module: "Payroll", source: "BUILT_IN", steps: [] })];
    expect(filterPolicies(list, { query: "hr", module: "", source: "" }).map((p) => p.key)).toEqual(["leave:vacation"]);
    expect(filterPolicies(list, { query: "", module: "Payroll", source: "" }).map((p) => p.key)).toEqual(["pay"]);
    expect(filterPolicies(list, { query: "", module: "", source: "CONFIGURED" }).map((p) => p.key)).toEqual(["leave:vacation"]);
  });

  it("summarises, counting a policy once however many findings it has", () => {
    const list = [policy({ pending: 2 }), policy({ key: "pay", source: "BUILT_IN", status: "SHADOW", pending: 1 })];
    const findings = [
      { id: "a", severity: "critical" as const, title: "", detail: "", policyKey: "pay", fixHref: null, fixLabel: null },
      { id: "b", severity: "warning" as const, title: "", detail: "", policyKey: "pay", fixHref: null, fixLabel: null },
      { id: "c", severity: "info" as const, title: "", detail: "", policyKey: "leave:vacation", fixHref: null, fixLabel: null },
    ];
    expect(summarise(list, findings)).toEqual({ total: 2, configured: 1, builtIn: 1, shadow: 1, needingAttention: 1, pending: 3 });
  });
});

describe("policy health", () => {
  it("flags permission steps nobody active can take", () => {
    const found = findUnresolvablePermissionSteps([policy({})], { "leave.manage": [{ id: "u1", name: "Sam", isActive: false }] });
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe("critical");
    expect(found[0]!.title).toBe("Nobody can verify: Vacation leave");
    expect(findUnresolvablePermissionSteps([policy({})], { "leave.manage": [{ id: "u1", name: "Sam", isActive: true }] })).toEqual([]);
  });

  it("flags removed and vacant approving positions", () => {
    const withPosition = policy({ steps: [{ kind: "APPROVE", label: "GM", authority: "POSITION", positionId: "p1" }] });
    expect(findVacantPositionSteps([withPosition], {})[0]!.severity).toBe("critical");
    expect(findVacantPositionSteps([withPosition], { p1: { title: "General Manager", holderName: null } })[0]!.title).toContain("General Manager is vacant");
    expect(findVacantPositionSteps([withPosition], { p1: { title: "General Manager", holderName: "Alex" } })).toEqual([]);
  });

  it("flags people who can both prepare and approve", () => {
    const found = findSeparationOfDutiesRisks([
      { key: "payroll:run", name: "Pay run", prepare: [{ id: "a", name: "Ana" }, { id: "b", name: "Ben" }], approve: [{ id: "a", name: "Ana" }, { id: "c", name: "Cy" }] },
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]!.detail).toContain("Ana");
    expect(found[0]!.detail).not.toContain("Ben");
    expect(findSeparationOfDutiesRisks([{ key: "x", name: "X", prepare: [{ id: "a", name: "Ana" }], approve: [{ id: "c", name: "Cy" }] }])).toEqual([]);
  });

  it("flags requests waiting longer than expected", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    expect(findBottlenecks([policy({ pending: 2, oldestPendingAt: "2026-12-01T09:00:00.000Z" })], now, 5)).toHaveLength(1);
    expect(findBottlenecks([policy({ pending: 2, oldestPendingAt: "2026-12-08T09:00:00.000Z" })], now, 5)).toEqual([]);
    expect(findBottlenecks([policy({ pending: 0, oldestPendingAt: null })], now, 5)).toEqual([]);
  });

  it("sorts critical first", () => {
    const sorted = sortFindings([
      { id: "i", severity: "info", title: "b", detail: "", policyKey: null, fixHref: null, fixLabel: null },
      { id: "c", severity: "critical", title: "a", detail: "", policyKey: null, fixHref: null, fixLabel: null },
    ]);
    expect(sorted.map((f) => f.id)).toEqual(["c", "i"]);
  });
});
