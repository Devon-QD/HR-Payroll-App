import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addUtcDays, startOfUtcDay } from "@/src/modules/assets/lib/asset-loan";
import { assetAlertRecipients, assetScopeSelect } from "@/src/modules/assets/services/asset-alert-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type AssetWarrantyReminderResult = {
  considered: number;
  notified: number;
  skipped: number;
};

/**
 * Notifies the assets team and whoever manages the asset's register when warrantyEndsOn is within 30/60/90 days or
 * already expired. Dedupes per asset + window label within 14 days.
 */
export async function notifyAssetWarrantyExpiryReminders(): Promise<AssetWarrantyReminderResult> {
  const today = startOfUtcDay();
  const windowEnd = addUtcDays(today, 90);

  const assets = await prisma.asset.findMany({
    where: {
      archivedAt: null,
      warrantyEndsOn: {
        not: null,
        lte: windowEnd,
      },
      status: { notIn: ["RETIRED", "LOST", "STOLEN"] },
    },
    select: {
      id: true,
      organizationId: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      warrantyEndsOn: true,
      supplierName: true,
      supplierRef: true,
      ...assetScopeSelect,
    },
  });

  const recipientsFor = assetAlertRecipients(["assets.manage"]);

  let notified = 0;
  let skipped = 0;
  const dedupeSince = addUtcDays(today, -14);

  for (const asset of assets) {
    if (!asset.warrantyEndsOn) {
      skipped += 1;
      continue;
    }

    const daysUntil = Math.ceil(
      (asset.warrantyEndsOn.getTime() - today.getTime()) /
        (1000 * 60 * 60 * 24),
    );

    let windowLabel: string;
    if (daysUntil < 0) {
      windowLabel = "expired";
    } else if (daysUntil <= 30) {
      windowLabel = "within 30 days";
    } else if (daysUntil <= 60) {
      windowLabel = "within 60 days";
    } else if (daysUntil <= 90) {
      windowLabel = "within 90 days";
    } else {
      skipped += 1;
      continue;
    }

    const recipients = await recipientsFor(asset.organizationId, asset);
    if (recipients.length === 0) {
      skipped += 1;
      continue;
    }

    const endIso = asset.warrantyEndsOn.toISOString().slice(0, 10);
    const product = [asset.manufacturer, asset.modelName]
      .filter(Boolean)
      .join(" ");
    const supplierNote = asset.supplierName
      ? ` Supplier: ${asset.supplierName}${asset.supplierRef ? ` (${asset.supplierRef})` : ""}.`
      : "";
    const title = `Warranty ${windowLabel}: ${asset.assetNumber}`;
    const existing = await prisma.notification.findFirst({
      where: {
        relatedType: "Asset",
        relatedId: asset.id,
        title,
        createdAt: { gte: dedupeSince },
      },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    await createSystemNotification({
      title,
      message:
        daysUntil < 0
          ? `${product || "Asset"} warranty ended ${endIso}.${supplierNote}`
          : `${product || "Asset"} warranty ends ${endIso}.${supplierNote}`,
      severity:
        daysUntil < 0 || daysUntil <= 30
          ? NotificationSeverity.WARNING
          : NotificationSeverity.INFORMATION,
      moduleKey: "assets",
      actionUrl: `/assets/${asset.id}`,
      relatedType: "Asset",
      relatedId: asset.id,
      recipients,
    });
    notified += 1;
  }

  return {
    considered: assets.length,
    notified,
    skipped,
  };
}
