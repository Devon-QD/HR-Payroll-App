import "server-only";

import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import {
  CONSUMABLES_SETTING_CODE,
  DEFAULT_CONSUMABLES_SETTINGS,
  parseConsumablesSettings,
  type ConsumablesSettings,
} from "@/src/modules/consumables/lib/consumables-settings";

export const getConsumablesSettings = requestCache(async (organizationId: string): Promise<ConsumablesSettings> => {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: CONSUMABLES_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return DEFAULT_CONSUMABLES_SETTINGS;
  return parseConsumablesSettings(row.value);
});
