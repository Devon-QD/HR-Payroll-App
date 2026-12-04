import { describe, expect, it } from "vitest";

import {
  canAddToPayRun,
  canDecide,
  canEmployeeEdit,
  formatClaimNumber,
  nextClaimSequence,
  receiptRequired,
  validateClaim,
} from "@/src/modules/expenses/lib/expense-claims";

const fuel = { name: "Fuel", limitAmount: 300, receiptRequiredAbove: 0, isActive: true };
const meals = { name: "Meals", limitAmount: null, receiptRequiredAbove: 50, isActive: true };
const parking = { name: "Parking", limitAmount: null, receiptRequiredAbove: null, isActive: true };

describe("expense claims", () => {
  it("numbers claims", () => {
    expect(formatClaimNumber(7)).toBe("EXP-00007");
    expect(nextClaimSequence(["EXP-00002", "EXP-00011", "OTHER"])).toBe(12);
    expect(nextClaimSequence([])).toBe(1);
  });

  it("knows when a receipt is needed", () => {
    expect(receiptRequired(fuel, 10)).toBe(true);
    expect(receiptRequired(meals, 40)).toBe(false);
    expect(receiptRequired(meals, 60)).toBe(true);
    expect(receiptRequired(parking, 500)).toBe(false);
  });

  it("checks a claim before it is sent", () => {
    const base = { amount: 120, incurredOn: "2026-12-01", today: "2026-12-04", description: "Site visit", category: fuel, hasReceipt: true };
    expect(validateClaim(base)).toEqual([]);
    expect(validateClaim({ ...base, amount: 400 })).toContain("Fuel claims are limited to 300.00.");
    expect(validateClaim({ ...base, hasReceipt: false })).toContain("Attach the receipt.");
    expect(validateClaim({ ...base, incurredOn: "2026-12-09" })).toContain("The date can't be in the future.");
    expect(validateClaim({ ...base, amount: 0 })).toContain("Enter an amount above zero.");
    expect(validateClaim({ ...base, amount: 10.555 })).toContain("Use at most two decimal places.");
    expect(validateClaim({ ...base, category: null })).toContain("Choose a category.");
  });

  it("allows each step only at the right time", () => {
    expect(canEmployeeEdit("RETURNED")).toBe(true);
    expect(canEmployeeEdit("APPROVED")).toBe(false);
    expect(canDecide("SUBMITTED")).toBe(true);
    expect(canDecide("RETURNED")).toBe(false);
    expect(canAddToPayRun("APPROVED")).toBe(true);
    expect(canAddToPayRun("PAID")).toBe(false);
  });
});

describe("deleting a claim made in error", () => {
  it("never once it is on a pay run, paid or already deleted", async () => {
    const { canDeleteClaim } = await import("@/src/modules/expenses/lib/expense-claims");
    for (const status of ["IN_PAY_RUN", "PAID", "DELETED"] as const) {
      expect(canDeleteClaim(status, { own: true, admin: true })).toBe(false);
    }
  });
  it("the claimant until it is approved; HR and payroll any other claim", async () => {
    const { canDeleteClaim } = await import("@/src/modules/expenses/lib/expense-claims");
    expect(canDeleteClaim("SUBMITTED", { own: true, admin: false })).toBe(true);
    expect(canDeleteClaim("REJECTED", { own: true, admin: false })).toBe(true);
    expect(canDeleteClaim("APPROVED", { own: true, admin: false })).toBe(false);
    expect(canDeleteClaim("APPROVED", { own: false, admin: true })).toBe(true);
    expect(canDeleteClaim("SUBMITTED", { own: false, admin: false })).toBe(false);
  });
});
