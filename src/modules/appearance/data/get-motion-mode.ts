import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { DEFAULT_MOTION_MODE, MOTION_SETTING_CODE, parseMotionSetting, type MotionMode } from "@/src/lib/theme/motion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export async function loadMotionMode(organizationId: string): Promise<MotionMode> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: MOTION_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return row && row.status === "ACTIVE" ? parseMotionSetting(row.value) : DEFAULT_MOTION_MODE;
}

/** Session-scoped animations mode for the root layout (no session → on). */
export const getMotionMode = cache(async (): Promise<MotionMode> => {
  try {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) return DEFAULT_MOTION_MODE;
    return await loadMotionMode(organizationId);
  } catch (error) {
    // Cosmetic; never take the page down over it.
    console.error("Unable to load the animations setting:", error);
    return DEFAULT_MOTION_MODE;
  }
});
