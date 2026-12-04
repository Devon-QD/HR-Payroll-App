import { describe, expect, it } from "vitest";

import { deleteEmployeePayrollHistory } from "@/src/modules/payroll/lib/delete-employee-payroll-history";
import { deletePayRunDependents } from "@/src/modules/payroll/lib/delete-pay-run-dependents";

function recordingClient() {
  const calls: Array<{ model: string; args: unknown }> = [];
  const client = new Proxy(
    {},
    {
      get: (_target, model: string) => ({
        deleteMany: async (args: unknown) => {
          calls.push({ model, args });
          return { count: 0 };
        },
        findMany: async (args: unknown) => {
          calls.push({ model: `${model}.find`, args });
          return model === "payRun" ? [{ id: "run-1" }] : [];
        },
        updateMany: async (args: unknown) => {
          calls.push({ model: `${model}.update`, args });
          return { count: 0 };
        },
      }),
    },
  );
  return { calls, client };
}

describe("deletePayRunDependents", () => {
  it("releases expense claims, then deletes ACH batches before payments, line items and payslips", async () => {
    const { calls, client } = recordingClient();

    await deletePayRunDependents(client as never, { id: "run-1" });

    expect(calls.map((call) => call.model)).toEqual([
      "payRun.find",
      "expenseClaim.update",
      "achPaymentBatch",
      "payrollLineItem",
      "payrollPayment",
      "payslip",
    ]);
    expect(calls[1]!.args).toEqual({
      where: { payRunId: { in: ["run-1"] }, status: "IN_PAY_RUN" },
      data: { status: "APPROVED", payRunId: null, payrollLineItemId: null },
    });
    for (const call of calls.slice(2)) {
      expect(call.args).toEqual({ where: { payRun: { id: "run-1" } } });
    }
  });
});

describe("deleteEmployeePayrollHistory", () => {
  it("is a no-op without employees", async () => {
    const { calls, client } = recordingClient();

    await deleteEmployeePayrollHistory(client as never, []);

    expect(calls).toEqual([]);
  });

  it("clears every Restrict payroll child scoped to the employees", async () => {
    const { calls, client } = recordingClient();

    await deleteEmployeePayrollHistory(client as never, ["e1", "e2"]);

    expect(calls.map((call) => call.model)).toEqual([
      "gratuityAccrualEntry",
      "employeeGratuitySettlement",
      "payrollLineItem",
      "payrollPayment",
      "employeePriorEmploymentYtd",
      "employeeOpeningYtdBalance",
      "employeeTaxYearAdjustment",
      "employeeAnnualPayrollProjection",
      "employeePayrollStatutoryOverride",
      "employeeEarningTreatmentOverride",
      "employeeTaxProfile",
      "employeeBankAccount",
    ]);
    for (const call of calls) {
      expect(call.args).toEqual({
        where: { employeeId: { in: ["e1", "e2"] } },
      });
    }
  });
});
