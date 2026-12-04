import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Guard: moving approval rights to the Finance Manager must not weaken the
 * per-record maker-checker. The approving user must never be the preparer.
 */
const REPO_ROOT = path.resolve(__dirname, "../../../..");
const read = (file: string) => readFileSync(path.join(REPO_ROOT, file), "utf8");

describe("pay-run / ACH approval still refuses the preparer", () => {
  it("approveDraftPayRun refuses the pay run's creator and gates on the approval route", () => {
    const source = read("src/modules/payroll/actions/manage-pay-run.ts");
    const body = source.slice(
      source.indexOf("export async function approveDraftPayRun"),
      source.indexOf("export async function postPayRun"),
    );
    // The configured route (default: canApprovePayroll on payroll.pay_runs.approve) and maker-checker.
    expect(body).toMatch(/checkPayrollApprover\(\{[\s\S]*processKey: "payroll:run"[\s\S]*preparerUserIds: await payRunPreparers\(payRun\)/);
    expect(body).toMatch(/payRun\.createdById === actor\.actor\.userId/);
    expect(body).toMatch(/requireRecentMfa\(\)/);
    const guard = read("src/modules/approvals/services/payroll-approval-guard.ts");
    expect(guard).toMatch(/canApprovePayroll\(/);
    expect(guard).toMatch(/mayApproveAsChecker\(/);
  });

  it("approvePayRunPaymentBatch gates on the approval route; the service refuses the preparer", () => {
    const action = read("src/modules/payroll/actions/manage-payroll-payments.ts");
    expect(action).toMatch(/checkPayrollApprover\(\{[\s\S]*processKey: "payroll:payment_batch"[\s\S]*preparerUserIds: \[pending\.preparedByUserId\]/);
    const service = read("src/modules/payroll/services/ach-payment-batch.ts");
    expect(service).toMatch(/batch\.preparedByUserId === input\.actorUserId/);
  });

  it("statutory override and tax adjustment decisions gate on canApprovePayroll", () => {
    expect(read("src/modules/payroll/actions/manage-statutory-overrides.ts")).toMatch(
      /canApprovePayroll\(actor\.actor\.permissions, "payroll\.statutory_override\.approve"\)/,
    );
    expect(read("src/modules/payroll/actions/manage-tax-year-adjustments.ts")).toMatch(
      /canApprovePayroll\(actor\.actor\.permissions, "payroll\.tax_adjustments\.approve"\)/,
    );
  });
});
