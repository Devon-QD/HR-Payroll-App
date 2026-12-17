import { prisma } from "@/lib/prisma";
import { parsePayrollRetention, PAYROLL_RETENTION_SETTING_CODE, type PayrollRetention } from "@/src/modules/payroll/lib/payroll-retention";

export async function getPayrollRetention(organizationId: string): Promise<PayrollRetention> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: PAYROLL_RETENTION_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return { years: null };
  return parsePayrollRetention(row.value);
}
