import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { MFA_SWITCH_SETTING_CODE, parseMfaSwitch } from "@/src/modules/auth/lib/mfa-switch";

async function load(organizationId: string): Promise<boolean> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: MFA_SWITCH_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return true;
  return parseMfaSwitch(row.value).enabled;
}

/** Whether this organisation enforces two-step verification (default yes). */
export const isMfaEnforced = cache(load);
