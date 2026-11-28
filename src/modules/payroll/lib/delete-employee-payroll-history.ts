import type { Prisma } from "@/generated/prisma/client";

type EmployeePayrollHistoryClient = Pick<
  Prisma.TransactionClient,
  | "gratuityAccrualEntry"
  | "employeeGratuitySettlement"
  | "payrollLineItem"
  | "payrollPayment"
  | "employeePriorEmploymentYtd"
  | "employeeOpeningYtdBalance"
  | "employeeTaxYearAdjustment"
  | "employeeAnnualPayrollProjection"
  | "employeePayrollStatutoryOverride"
  | "employeeEarningTreatmentOverride"
  | "employeeTaxProfile"
  | "employeeBankAccount"
>;

/**
 * Payroll, tax, gratuity and bank history Restrict deletion of their Employee
 * (and gratuity rows Restrict their EmploymentContract). Only the demo-data
 * reset hard-deletes employees; it clears this history explicitly first.
 *
 * Callers must already have removed ACH batches for these employees' pay runs:
 * batch details Restrict the payment allocations that cascade from payments.
 */
export async function deleteEmployeePayrollHistory(
  client: EmployeePayrollHistoryClient,
  employeeIds: readonly string[],
): Promise<void> {
  if (employeeIds.length === 0) {
    return;
  }

  const where = { employeeId: { in: [...employeeIds] } };

  await client.gratuityAccrualEntry.deleteMany({ where });
  await client.employeeGratuitySettlement.deleteMany({ where });
  await client.payrollLineItem.deleteMany({ where });
  await client.payrollPayment.deleteMany({ where });
  await client.employeePriorEmploymentYtd.deleteMany({ where });
  await client.employeeOpeningYtdBalance.deleteMany({ where });
  await client.employeeTaxYearAdjustment.deleteMany({ where });
  await client.employeeAnnualPayrollProjection.deleteMany({ where });
  await client.employeePayrollStatutoryOverride.deleteMany({ where });
  await client.employeeEarningTreatmentOverride.deleteMany({ where });
  await client.employeeTaxProfile.deleteMany({ where });
  await client.employeeBankAccount.deleteMany({ where });
}
