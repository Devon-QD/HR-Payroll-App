import "server-only";

import { NotificationSeverity } from "@/generated/prisma/client";
import type { AssetScopeFacts } from "@/src/modules/assets/authz/asset-scope";
import { assetAlertRecipients } from "@/src/modules/assets/services/asset-alert-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type DamageReported = {
  organizationId: string;
  reportId: string;
  /** Who reported it: they are not told about their own report. */
  reporterUserId: string;
  reporterName: string;
  asset: AssetScopeFacts & { id: string; assetNumber: string };
  needsRepair: boolean;
  condition: string;
  notes: string;
};

/**
 * Bell and email to whoever looks after the register the asset is in, and the
 * assets team. Returns how many people were told. The report is already
 * saved, so a failure here must never undo it.
 */
export async function notifyDamageReported(input: DamageReported): Promise<number> {
  try {
    const everyone = await assetAlertRecipients(["assets.manage"], { repairers: true })(input.organizationId, input.asset);
    const recipients = everyone.filter((person) => person.userId !== input.reporterUserId);
    if (recipients.length === 0) return 0;
    const title = `${input.needsRepair ? "Needs repair" : "Damage reported"}: ${input.asset.assetNumber}`;
    const message = `${input.reporterName} says: ${input.notes} Condition now: ${input.condition.toLowerCase()}.`;
    await createSystemNotification({
      title,
      message,
      severity: NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/${input.asset.id}`,
      relatedType: "AssetEssReport",
      relatedId: input.reportId,
      recipients,
      email: { subject: title, textBody: message, actionLabel: "Open the asset" },
    });
    return new Set(recipients.map((person) => person.userId)).size;
  } catch (error) {
    console.error("Damage report saved, but nobody could be told", error);
    return 0;
  }
}
