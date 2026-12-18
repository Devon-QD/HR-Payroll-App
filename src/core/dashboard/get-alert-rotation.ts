import { prisma } from "@/lib/prisma";
import {
  ALERT_ROTATION_SETTING_CODE,
  DEFAULT_ALERT_ROTATION,
  resolveAlertRotation,
  type AlertRotation,
} from "@/src/core/dashboard/alert-rotation";

/**
 * Which alerts take turns on this person's Home: their own choice from
 * Customise Home, else the organisation's earlier site-wide choice, else all.
 */
export async function getAlertRotation(
  userId: string,
  organizationId: string | null,
): Promise<AlertRotation> {
  try {
    const [layout, setting] = await Promise.all([
      prisma.userHomeLayout.findUnique({ where: { userId }, select: { alertRotation: true } }),
      organizationId
        ? prisma.domainSetting.findUnique({
            where: { organizationId_settingCode: { organizationId, settingCode: ALERT_ROTATION_SETTING_CODE } },
            select: { value: true, status: true },
          })
        : null,
    ]);
    return resolveAlertRotation(
      layout?.alertRotation ?? null,
      setting?.status === "ACTIVE" ? setting.value : null,
    );
  } catch (error) {
    // Only decides what moves; never take Home down over it.
    console.error("Unable to load the rotating alerts choice:", error);
    return DEFAULT_ALERT_ROTATION;
  }
}
