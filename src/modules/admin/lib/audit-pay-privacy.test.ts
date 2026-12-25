import { describe, expect, it } from "vitest";

import { auditPayAccess, HIDDEN_PAY_DESCRIPTION, HIDDEN_PAY_VALUE, hidePayInAuditRow, searchableDescriptionWhere } from "./audit-pay-privacy";

const access = (...codes: string[]) => auditPayAccess((code) => codes.includes(code));
const none = access("administration.view", "audit.view");
const contract = {
  moduleKey: "hr",
  entityType: "EmploymentContract",
  description: "Changed base pay from 9,500.00 to 10,000.00 for contract C-12.",
  oldValues: { baseSalary: "9500", status: "ACTIVE" },
  newValues: { baseSalary: "10000", status: "ACTIVE", allowances: [{ name: "Travel", amount: 500 }], changes: [{ field: "baseSalary", from: 1, to: 2 }, { field: "endDate", from: "a", to: "b" }] },
};
const payslip = { moduleKey: "payroll", entityType: "PayRun", description: "Posted: net 181,444.70.", oldValues: null, newValues: { net: 181444.7 } };

describe("pay in the audit trail", () => {
  it("hides salaries from someone with no pay access, and keeps the rest", () => {
    const row = hidePayInAuditRow(contract, none);
    expect(JSON.stringify(row)).not.toMatch(/9,?500|10,?000|"amount":500/);
    expect(row.oldValues).toEqual({ baseSalary: HIDDEN_PAY_VALUE, status: "ACTIVE" });
    expect(row.newValues.changes[1]).toEqual({ field: "endDate", from: "a", to: "b" });
    expect(row.description).toContain("contract C-12");
  });

  it("hides payroll rows' details altogether", () => {
    const row = hidePayInAuditRow(payslip, none);
    expect(row.description).toBe(HIDDEN_PAY_DESCRIPTION);
    expect(row.newValues).toBeNull();
    expect(row.entityType).toBe("PayRun");
  });

  it("salary access shows contracts but not payroll; payroll access shows both", () => {
    const hr = access("contracts.remuneration.view");
    expect(hidePayInAuditRow(contract, hr)).toBe(contract);
    expect(hidePayInAuditRow(payslip, hr).newValues).toBeNull();
    expect(hidePayInAuditRow(payslip, access("payroll.view"))).toBe(payslip);
    expect(hidePayInAuditRow(contract, access("payroll.view"))).toBe(contract);
  });

  it("does not add value fields to rows read without them", () => {
    const row = hidePayInAuditRow({ moduleKey: "payroll", entityType: "PayRun", description: "x" }, none);
    expect(Object.keys(row)).toEqual(["moduleKey", "entityType", "description"]);
  });

  it("does not let a search confirm a hidden amount", () => {
    expect(JSON.stringify(searchableDescriptionWhere("10,000", none))).toContain('"NOT"');
    expect(searchableDescriptionWhere("10,000", access("payroll.view"))).toEqual({ description: { contains: "10,000", mode: "insensitive" } });
  });
});
