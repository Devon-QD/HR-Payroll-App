/** The organisation's dated pay rules, or the defaults until one is saved. */
import { prisma } from "@/lib/prisma";
import { PAY_RULES_DEFAULT, PAY_RULES_SETTING_CODE, normalizePayRules, type PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";

export async function getPayRules(organizationId: string): Promise<{ versions: PayRulesVersion[]; saved: boolean }> {
  const setting = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: PAY_RULES_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!setting || setting.status !== "ACTIVE") return { versions: structuredClone([...PAY_RULES_DEFAULT]), saved: false };
  const versions = normalizePayRules((setting.value as { versions?: unknown } | null)?.versions);
  return { versions: versions.length > 0 ? versions : structuredClone([...PAY_RULES_DEFAULT]), saved: true };
}
