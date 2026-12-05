import { prisma } from "@/lib/prisma";
import { ACCOUNTING_EXPORT_SETTING_CODE, parseAccountingExport, type AccountingExportSettings } from "@/src/modules/payroll/lib/accounting-export";

/** The organisation's chart-of-accounts mapping for the payroll journal (defaults until saved). */
export async function getAccountingExportSettings(organizationId: string): Promise<AccountingExportSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: ACCOUNTING_EXPORT_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseAccountingExport(row && row.status === "ACTIVE" ? row.value : null);
}
