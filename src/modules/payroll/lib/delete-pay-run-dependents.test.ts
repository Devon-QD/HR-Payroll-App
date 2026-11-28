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
      }),
    },
  );
  return { calls, client };
}

describe("deletePayRunDependents", () => {
  it("deletes ACH batches before payments, then line items and payslips", async () => {
    const { calls, client } = recordingClient();

    await deletePayRunDependents(client as never, { id: "run-1" });

    expect(calls.map((call) => call.model)).toEqual([
      "achPaymentBatch",
      "payrollLineItem",
      "payrollPayment",
      "payslip",
    ]);
    for (const call of calls) {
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
