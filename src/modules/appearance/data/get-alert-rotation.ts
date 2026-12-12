import { prisma } from "@/lib/prisma";
import {
  ALERT_ROTATION_SETTING_CODE,
  DEFAULT_ALERT_ROTATION,
  parseAlertRotation,
  type AlertRotation,
} from "@/src/core/dashboard/alert-rotation";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/** Which alerts take turns on Home, for the signed-in person's organisation. */
export async function getAlertRotation(): Promise<AlertRotation> {
  try {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) return DEFAULT_ALERT_ROTATION;
    const row = await prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: ALERT_ROTATION_SETTING_CODE } },
      select: { value: true, status: true },
    });
    return row && row.status === "ACTIVE" ? parseAlertRotation(row.value) : DEFAULT_ALERT_ROTATION;
  } catch (error) {
    // Only decides what moves; never take Home down over it.
    console.error("Unable to load the rotating alerts setting:", error);
    return DEFAULT_ALERT_ROTATION;
  }
}
