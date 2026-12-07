import "server-only";

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { recipientsFromUsers, resolveRecipientsByPermission } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export const APPRAISAL_RELATED_TYPE = "PerformanceAppraisal";

/** Someone to tell: a user, or everyone with a permission (a route pool). */
export type AppraisalAudience = { userId: string | null; capabilityCode?: string | null };

async function usersFor(organizationId: string, audience: AppraisalAudience[], excludeUserIds: string[], sendEmail: boolean) {
  const ids = [...new Set(audience.map((a) => a.userId).filter((v): v is string => Boolean(v)))];
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids }, isActive: true },
        select: { id: true, email: true, firstName: true, lastName: true, isActive: true },
      })
    : [];
  const direct = recipientsFromUsers(users, { excludeUserIds, sendEmail });
  const pools = [...new Set(audience.filter((a) => !a.userId && a.capabilityCode).map((a) => a.capabilityCode!))];
  const pooled = (await Promise.all(pools.map((code) => resolveRecipientsByPermission(organizationId, code, { excludeUserIds, sendEmail })))).flat();
  return [...new Map([...direct, ...pooled].map((r) => [r.userId, r])).values()];
}

/**
 * In-app notification about one appraisal. Never fails the action that
 * caused it. The message never carries ratings or comments (confidential).
 */
export async function notifyAppraisal(input: {
  organizationId: string;
  appraisalId: string;
  to: AppraisalAudience[];
  title: string;
  message: string;
  actorUserId?: string | null;
  /** Never notify the appraisal's subject through a pool (e.g. HR reviewing their own). */
  excludeUserIds?: string[];
  severity?: NotificationSeverity;
  /** Also email the recipients (for hand-offs that must not be missed). */
  email?: boolean;
}): Promise<void> {
  try {
    const exclude = [...(input.excludeUserIds ?? []), ...(input.actorUserId ? [input.actorUserId] : [])];
    const recipients = await usersFor(input.organizationId, input.to, exclude, input.email ?? false);
    if (recipients.length === 0) return;
    await createSystemNotification({
      title: input.title,
      message: input.message,
      severity: input.severity ?? NotificationSeverity.INFORMATION,
      moduleKey: "hr",
      actionUrl: `/appraisals/${input.appraisalId}`,
      relatedType: APPRAISAL_RELATED_TYPE,
      relatedId: input.appraisalId,
      recipients,
    });
  } catch (error) {
    console.error(`[appraisals] notification "${input.title}" failed:`, error);
  }
}
