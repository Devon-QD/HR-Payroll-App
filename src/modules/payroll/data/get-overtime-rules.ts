/** The organisation's dated overtime rules, or the T&T defaults until one is saved. */
import { prisma } from "@/lib/prisma";
import {
  OVERTIME_SETTING_CODE,
  TT_OVERTIME_DEFAULT,
  normalizeOvertimeVersions,
  type OvertimeVersion,
} from "@/src/modules/payroll/lib/overtime-rules";

export async function getOvertimeRules(organizationId: string): Promise<{ versions: OvertimeVersion[]; saved: boolean }> {
  const setting = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: OVERTIME_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!setting || setting.status !== "ACTIVE") return { versions: structuredClone([...TT_OVERTIME_DEFAULT]), saved: false };
  const value = setting.value as { versions?: unknown } | null;
  return { versions: normalizeOvertimeVersions(value?.versions), saved: true };
}
