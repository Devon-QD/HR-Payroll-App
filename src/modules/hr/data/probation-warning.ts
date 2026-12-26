import { requestCache } from "@/src/lib/request-memo";

import { prisma } from "@/lib/prisma";
import {
  DEFAULT_PROBATION_WARNING_DAYS,
  parseProbationWarningDays,
  PROBATION_WARNING_SETTING_CODE,
} from "@/src/modules/hr/lib/probation-warning";

/** The organisation's probation warning window in days (30 when never set). */
export const getProbationWarningDays = requestCache(async (organizationId: string | null | undefined): Promise<number> => {
  if (!organizationId) return DEFAULT_PROBATION_WARNING_DAYS;
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: PROBATION_WARNING_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return DEFAULT_PROBATION_WARNING_DAYS;
  return parseProbationWarningDays(row.value);
});
