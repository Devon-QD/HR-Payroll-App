import "server-only";

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import { loadOnHand } from "@/src/modules/consumables/data/stock-facts";
import { expiringBatches } from "@/src/modules/consumables/lib/expiry-rules";
import { stockKey } from "@/src/modules/consumables/lib/stock-keys";
import { notifyLowStockDaily } from "@/src/modules/consumables/services/notify-low-stock";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayTT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());

/** Once a day: low stock still not flagged, stock about to expire, deliveries now late. */
export async function runSuppliesDaily() {
  const lowStock = await notifyLowStockDaily();
  const orgs = await prisma.consumableItem.findMany({ distinct: ["organizationId"], select: { organizationId: true } });
  let expiring = 0;
  let late = 0;
  for (const { organizationId } of orgs) {
    try {
      expiring += await notifyExpiring(organizationId);
      late += await notifyLateDeliveries(organizationId);
    } catch (error) {
      console.error("Daily supplies check failed for an organisation", error);
    }
  }
  return { lowStock, expiring, late };
}

async function managers(organizationId: string) {
  return resolveRecipientsByPermissions(organizationId, ["consumables.manage"]);
}

/** One notice per received batch, the first day it comes inside the warning window. */
async function notifyExpiring(organizationId: string): Promise<number> {
  const settings = await getConsumablesSettings(organizationId);
  const receipts = await prisma.consumableMovement.findMany({
    where: { organizationId, quantity: { gt: 0 }, kind: { in: ["RECEIVE", "TRANSFER_IN", "RETURN"] }, item: { isActive: true } },
    select: { id: true, itemId: true, locationId: true, quantity: true, expiresOn: true, occurredAt: true },
  });
  if (!receipts.some((r) => r.expiresOn)) return 0;
  const today = todayTT();
  const onHand = await loadOnHand(organizationId, { itemIds: [...new Set(receipts.filter((r) => r.expiresOn).map((r) => r.itemId))] });
  const byPair = new Map<string, typeof receipts>();
  for (const r of receipts) {
    const key = stockKey(r.itemId, r.locationId);
    if (!byPair.has(key)) byPair.set(key, []);
    byPair.get(key)!.push(r);
  }
  const found: { movementId: string; itemId: string; locationId: string; left: number; expiresOn: string }[] = [];
  for (const [key, list] of byPair) {
    if (!list.some((r) => r.expiresOn)) continue;
    const batches = expiringBatches(
      onHand.get(key) ?? 0,
      list.map((r) => ({ id: r.id, quantity: r.quantity, expiresOn: r.expiresOn ? iso(r.expiresOn) : null, occurredAt: r.occurredAt.toISOString(), unitCost: null })),
      today,
      settings.expiryWarningDays,
    );
    for (const b of batches) found.push({ movementId: b.id, itemId: list[0].itemId, locationId: list[0].locationId, left: b.left, expiresOn: b.expiresOn! });
  }
  if (found.length === 0) return 0;
  const already = new Set(
    (
      await prisma.notification.findMany({
        where: { relatedType: "ConsumableExpiry", relatedId: { in: found.map((f) => f.movementId) } },
        select: { relatedId: true },
      })
    ).map((n) => n.relatedId),
  );
  const fresh = found.filter((f) => !already.has(f.movementId));
  if (fresh.length === 0) return 0;
  const recipients = await managers(organizationId);
  if (recipients.length === 0) return 0;
  const [items, stores] = await Promise.all([
    prisma.consumableItem.findMany({ where: { id: { in: fresh.map((f) => f.itemId) } }, select: { id: true, name: true } }),
    prisma.location.findMany({ where: { id: { in: fresh.map((f) => f.locationId) } }, select: { id: true, name: true } }),
  ]);
  const itemName = new Map(items.map((i) => [i.id, i.name]));
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  for (const f of fresh) {
    const past = f.expiresOn < today;
    await createSystemNotification({
      title: `${past ? "Expired" : "Expiring"}: ${itemName.get(f.itemId) ?? "supplies"}`,
      message: `${f.left} at ${storeName.get(f.locationId) ?? "a store"} ${past ? "expired" : "expire"} on ${f.expiresOn}. Use these first or write them off.`,
      severity: past ? NotificationSeverity.ERROR : NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/consumables/${f.itemId}`,
      relatedType: "ConsumableExpiry",
      relatedId: f.movementId,
      recipients,
    });
  }
  return fresh.length;
}

/** One notice per order, the day after its expected delivery passes. */
async function notifyLateDeliveries(organizationId: string): Promise<number> {
  const today = todayTT();
  const orders = await prisma.consumableOrder.findMany({
    where: { organizationId, status: "ORDERED", expectedOn: { lt: new Date(`${today}T00:00:00Z`) } },
    select: { id: true, number: true, expectedOn: true, supplier: { select: { name: true } } },
  });
  if (orders.length === 0) return 0;
  const already = new Set(
    (
      await prisma.notification.findMany({
        where: { relatedType: "ConsumableOrderLate", relatedId: { in: orders.map((o) => o.id) } },
        select: { relatedId: true },
      })
    ).map((n) => n.relatedId),
  );
  const fresh = orders.filter((o) => !already.has(o.id));
  if (fresh.length === 0) return 0;
  const recipients = await managers(organizationId);
  if (recipients.length === 0) return 0;
  for (const o of fresh) {
    await createSystemNotification({
      title: `Delivery late: ${o.number}`,
      message: `${o.supplier?.name ?? "The supplier"} was due to deliver on ${o.expectedOn ? iso(o.expectedOn) : "an earlier day"}. Chase it or change the date.`,
      severity: NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/consumables/orders/${o.id}`,
      relatedType: "ConsumableOrderLate",
      relatedId: o.id,
      recipients,
    });
  }
  return fresh.length;
}
