import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getRegister, type RegisterRow } from "@/src/modules/inventory/data/get-inventory";
import { stockAlertOf } from "@/src/modules/inventory/lib/stock-alerts";
import { loadStockManagers } from "@/src/modules/inventory/data/stock-audience";
import { mergeNotificationRecipients, toNotificationRecipients } from "@/src/modules/notifications/lib/notification-recipient-mappers";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type StockLevelAlertResult = { considered: number; notified: number; skipped: number };

/**
 * Tells whoever restocks (inventory.receive, else inventory.items.manage) and
 * whoever manages the item's register when
 * an item reaches its reorder point, critical level or zero. Runs with the
 * scheduled jobs (every 15 minutes).
 *
 * One notification per item and level until stock comes in: a receipt (any
 * movement into stock from outside) ends the condition, and the next drop
 * alerts again. A worse level alerts at once (reorder, then critical, then out).
 * Past notifications are kept, so the history stays.
 */
export async function notifyStockLevels(): Promise<StockLevelAlertResult> {
  const orgs = await prisma.inventoryItem.findMany({
    where: { status: "ACTIVE" },
    distinct: ["organizationId"],
    select: { organizationId: true },
  });
  const result: StockLevelAlertResult = { considered: 0, notified: 0, skipped: 0 };
  for (const { organizationId } of orgs) {
    const { rows } = await getRegister(organizationId);
    const alerts = rows.map((row) => ({ row, alert: stockAlertOf(row) })).filter((a) => a.alert !== null);
    result.considered += alerts.length;
    if (alerts.length === 0) continue;

    let recipients = await resolveRecipientsByPermissions(organizationId, ["inventory.receive"]);
    if (recipients.length === 0) recipients = await resolveRecipientsByPermissions(organizationId, ["inventory.items.manage"]);

    // Also whoever manages the register the item belongs to.
    const managers = await loadStockManagers(organizationId);
    const lastIn = await lastIncoming(organizationId, alerts.map((a) => a.row.id));
    for (const { row, alert } of alerts) {
      const since = lastIn.get(row.id) ?? new Date(0);
      const sent = await prisma.notification.findFirst({
        where: { relatedType: "InventoryItem", relatedId: row.id, title: alert!.title, createdAt: { gt: since } },
        select: { id: true },
      });
      const told = mergeNotificationRecipients(recipients, toNotificationRecipients(managers([row.categoryId])));
      if (sent || told.length === 0) {
        result.skipped += 1;
        continue;
      }
      await createSystemNotification({
        title: alert!.title,
        message: alert!.message,
        severity: alert!.level === "reorder" ? NotificationSeverity.WARNING : NotificationSeverity.ERROR,
        moduleKey: "inventory",
        actionUrl: `/assets/inventory/receive?item=${row.id}`,
        relatedType: "InventoryItem",
        relatedId: row.id,
        recipients: told,
        email: { subject: alert!.title, textBody: alert!.message, actionLabel: "Receive stock" },
      });
      result.notified += 1;
    }
  }
  return result;
}

/** When stock last came in for each item (when it was recorded): a posted line into a place with no "from" (receipt, return, opening, correction in). */
async function lastIncoming(organizationId: string, itemIds: RegisterRow["id"][]): Promise<Map<string, Date>> {
  const incoming = { itemId: { in: itemIds }, fromLocationId: null, toLocationId: { not: null } };
  const txs = await prisma.inventoryTransaction.findMany({
    where: { organizationId, status: "POSTED", lines: { some: incoming } },
    select: { createdAt: true, lines: { where: incoming, select: { itemId: true } } },
  });
  const last = new Map<string, Date>();
  for (const tx of txs) {
    for (const line of tx.lines) {
      const seen = last.get(line.itemId);
      if (!seen || tx.createdAt > seen) last.set(line.itemId, tx.createdAt);
    }
  }
  return last;
}
