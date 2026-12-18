import "server-only";

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import { loadOnHand } from "@/src/modules/consumables/data/stock-facts";
import { stockKey } from "@/src/modules/consumables/lib/stock-keys";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

/**
 * Tells the people who manage supplies when a store drops to an item's low
 * level (or runs out). One notice per item and store every 3 days at most,
 * so a busy week of issues does not flood the bell.
 */
const RELATED_TYPE = "ConsumableStock";
const DEDUPE_DAYS = 3;

type Pair = { itemId: string; locationId: string };

export async function notifyLowStockAfterChange(organizationId: string, pairs: Pair[]): Promise<number> {
  try {
    return await notifyLowStock(organizationId, pairs);
  } catch (error) {
    // An alert that fails must never undo or hide a stock change that worked.
    console.error("Low-stock notice failed", error);
    return 0;
  }
}

async function notifyLowStock(organizationId: string, pairs?: Pair[]): Promise<number> {
  if (pairs && pairs.length === 0) return 0;
  const settings = await getConsumablesSettings(organizationId);
  if (!settings.notifyLowStock) return 0;
  const levels = await prisma.consumableStockLevel.findMany({
    where: {
      organizationId,
      alertsOn: true,
      item: { isActive: true, vendorSupplied: false },
      ...(pairs ? { OR: pairs.map((p) => ({ itemId: p.itemId, locationId: p.locationId })) } : {}),
    },
    select: {
      itemId: true,
      locationId: true,
      lowLevel: true,
      item: { select: { name: true } },
      location: { select: { name: true } },
    },
  });
  if (levels.length === 0) return 0;
  const onHand = await loadOnHand(organizationId, { itemIds: [...new Set(levels.map((l) => l.itemId))] });
  const low = levels
    .map((l) => ({ ...l, hand: onHand.get(stockKey(l.itemId, l.locationId)) ?? 0 }))
    .filter((l) => l.hand <= 0 || (l.lowLevel > 0 && l.hand <= l.lowLevel));
  if (low.length === 0) return 0;

  const recipients = (await resolveRecipientsByPermissions(organizationId, ["consumables.manage"])).map((r) => ({
    ...r,
    sendEmail: settings.emailLowStock,
  }));
  if (recipients.length === 0) return 0;

  const since = new Date(Date.now() - DEDUPE_DAYS * 86_400_000);
  let sent = 0;
  for (const line of low) {
    const relatedId = stockKey(line.itemId, line.locationId);
    const recent = await prisma.notification.findFirst({
      where: { relatedType: RELATED_TYPE, relatedId, createdAt: { gte: since } },
      select: { id: true },
    });
    if (recent) continue;
    const out = line.hand <= 0;
    const title = out ? `Out of stock: ${line.item.name}` : `Low stock: ${line.item.name}`;
    const message = out
      ? `${line.location.name} has none left. Add it to the reorder list or move some from another store.`
      : `${line.location.name} has ${line.hand} left (low level ${line.lowLevel}).`;
    await createSystemNotification({
      title,
      message,
      severity: out ? NotificationSeverity.CRITICAL : NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/consumables/${line.itemId}`,
      relatedType: RELATED_TYPE,
      relatedId,
      recipients,
      email: settings.emailLowStock
        ? { subject: title, textBody: `${message}\n\nOpen: /assets/consumables/${line.itemId}`, actionLabel: "Open the item" }
        : undefined,
    });
    sent += 1;
  }
  return sent;
}

/** Daily sweep (scheduled job): anything still low that has not been flagged in the last few days. */
export async function notifyLowStockDaily(): Promise<{ organizations: number; notified: number }> {
  const orgs = await prisma.consumableStockLevel.findMany({
    where: { alertsOn: true },
    distinct: ["organizationId"],
    select: { organizationId: true },
  });
  let notified = 0;
  for (const { organizationId } of orgs) {
    try {
      notified += await notifyLowStock(organizationId);
    } catch (error) {
      console.error("Daily low-stock sweep failed for an organisation", error);
    }
  }
  return { organizations: orgs.length, notified };
}
