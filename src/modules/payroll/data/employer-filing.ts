import { prisma } from "@/lib/prisma";
import { EMPLOYER_FILING_SETTING_CODE, parseEmployerFiling, type EmployerFilingDetails } from "@/src/modules/payroll/lib/employer-filing";

/** The organisation's filing details; the trade name defaults to its legal name. */
export async function getEmployerFiling(organizationId: string): Promise<EmployerFilingDetails> {
  const [row, organization] = await Promise.all([
    prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: EMPLOYER_FILING_SETTING_CODE } },
      select: { value: true, status: true },
    }),
    prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, legalName: true, phone: true } }),
  ]);
  const details = parseEmployerFiling(row && row.status === "ACTIVE" ? row.value : null);
  return {
    ...details,
    tradeName: details.tradeName || organization?.legalName || organization?.name || "",
    telephone: details.telephone || organization?.phone || "",
  };
}
