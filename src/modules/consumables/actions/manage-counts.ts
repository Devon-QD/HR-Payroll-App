"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireConsumablesActor } from "@/src/modules/consumables/data/consumables-access";
import { loadOnHand, loadUnitCosts } from "@/src/modules/consumables/data/stock-facts";
import { stockKey } from "@/src/modules/consumables/lib/stock-keys";
import { countDifference } from "@/src/modules/consumables/lib/count-rules";
import { notifyLowStockAfterChange } from "@/src/modules/consumables/services/notify-low-stock";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type CountFormState = { status: "idle" | "error" | "success"; message: string };

class CountError extends Error {}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

function refresh(countId?: string) {
  revalidatePath("/assets/consumables");
  revalidatePath("/assets/consumables/counts");
  if (countId) revalidatePath(`/assets/consumables/counts/${countId}`);
}

/**
 * Starts a count of one store: a line for every item stocked or with levels
 * there, showing what the ledger says is on the shelf now.
 */
export async function startCount(_prev: CountFormState, formData: FormData): Promise<CountFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const locationId = text(formData, "locationId");
  if (!locationId) return { status: "error", message: "Choose a store to count." };
  const store = await prisma.consumableStore.findFirst({ where: { organizationId: actor.organizationId, locationId }, select: { locationId: true } });
  if (!store) return { status: "error", message: "That store is not set up for supplies." };
  const open = await prisma.consumableCount.findFirst({
    where: { organizationId: actor.organizationId, locationId, status: { in: ["OPEN", "SUBMITTED"] } },
    select: { id: true },
  });
  if (open) redirect(`/assets/consumables/counts/${open.id}`);

  const [onHand, levels, items] = await Promise.all([
    loadOnHand(actor.organizationId, { locationId }),
    prisma.consumableStockLevel.findMany({ where: { organizationId: actor.organizationId, locationId }, select: { itemId: true } }),
    prisma.consumableItem.findMany({ where: { organizationId: actor.organizationId, isActive: true }, select: { id: true } }),
  ]);
  const withLevels = new Set(levels.map((l) => l.itemId));
  const lines = items
    .filter((i) => withLevels.has(i.id) || (onHand.get(stockKey(i.id, locationId)) ?? 0) !== 0)
    .map((i) => ({ itemId: i.id, expected: onHand.get(stockKey(i.id, locationId)) ?? 0 }));
  if (lines.length === 0) return { status: "error", message: "Nothing is stocked in this store yet." };

  const count = await prisma.consumableCount.create({
    data: {
      organizationId: actor.organizationId,
      locationId,
      note: text(formData, "note"),
      startedByUserId: actor.userId,
      lines: { create: lines },
    },
    select: { id: true },
  });
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action: "CONSUMABLE_COUNT_STARTED",
    entityType: "ConsumableCount",
    entityId: count.id,
    description: `Started a stock count (${lines.length} items)`,
    ...(await getAuditRequestMetadata(formData)),
  });
  refresh();
  redirect(`/assets/consumables/counts/${count.id}`);
}

type Entry = { lineId: string; counted: number | null; reason: string | null };

function parseEntries(formData: FormData): Entry[] {
  const out: Entry[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("counted.") || typeof value !== "string") continue;
    const lineId = key.slice("counted.".length);
    const trimmed = value.trim();
    const counted = trimmed === "" ? null : /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
    const reason = formData.get(`reason.${lineId}`);
    out.push({ lineId, counted, reason: typeof reason === "string" && reason.trim() ? reason.trim() : null });
  }
  return out;
}

/** Saves what has been counted so far; "submit" also sends it for approval. */
export async function saveCount(_prev: CountFormState, formData: FormData): Promise<CountFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const countId = text(formData, "countId");
  const submit = text(formData, "intent") === "submit";
  if (!countId) return { status: "error", message: "This count no longer exists." };
  const entries = parseEntries(formData);
  if (entries.some((e) => Number.isNaN(e.counted))) return { status: "error", message: "Counts must be whole numbers of 0 or more." };
  try {
    await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "consumable-count", actor.organizationId, countId);
      const count = await tx.consumableCount.findFirst({
        where: { id: countId, organizationId: actor.organizationId },
        select: { status: true, lines: { select: { id: true, expected: true, counted: true, reason: true } } },
      });
      if (!count) throw new CountError("This count no longer exists.");
      if (count.status !== "OPEN") throw new CountError("This count has been sent for approval and can no longer be changed.");
      const byId = new Map(count.lines.map((l) => [l.id, l]));
      const now = new Date();
      for (const entry of entries) {
        const line = byId.get(entry.lineId);
        if (!line) continue;
        if (line.counted === entry.counted && line.reason === entry.reason) continue;
        await tx.consumableCountLine.update({
          where: { id: line.id },
          data: {
            counted: entry.counted,
            reason: entry.reason,
            countedByUserId: entry.counted === null ? null : actor.userId,
            countedAt: entry.counted === null ? null : now,
          },
        });
        line.counted = entry.counted;
        line.reason = entry.reason;
      }
      if (submit) {
        const lines = [...byId.values()];
        if (lines.some((l) => l.counted === null)) throw new CountError("Count every line before sending it for approval (enter 0 for none).");
        if (lines.some((l) => countDifference(l.expected, l.counted) !== 0 && !l.reason)) {
          throw new CountError("Give a reason for every line that differs.");
        }
        await tx.consumableCount.update({
          where: { id: countId },
          data: { status: "SUBMITTED", submittedByUserId: actor.userId, submittedAt: now },
        });
      }
    });
  } catch (error) {
    if (error instanceof CountError) return { status: "error", message: error.message };
    throw error;
  }
  if (submit) {
    await recordAuditEvent(prisma, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "assets",
      action: "CONSUMABLE_COUNT_SUBMITTED",
      entityType: "ConsumableCount",
      entityId: countId,
      description: "Sent a stock count for approval",
      ...(await getAuditRequestMetadata(formData)),
    });
    try {
      const recipients = (await resolveRecipientsByPermissions(actor.organizationId, ["consumables.manage"])).filter((r) => r.userId !== actor.userId);
      if (recipients.length) {
        await createSystemNotification({
          title: "Stock count to approve",
          message: "A store has been counted. Approving it corrects stock to what was found.",
          severity: NotificationSeverity.INFORMATION,
          moduleKey: "assets",
          actionUrl: `/assets/consumables/counts/${countId}`,
          relatedType: "ConsumableCount",
          relatedId: countId,
          recipients,
        });
      }
    } catch (error) {
      console.error("Count approval notice failed", error);
    }
  }
  refresh(countId);
  return { status: "success", message: submit ? "Sent for approval." : "Saved." };
}

/**
 * A second person approves: each difference becomes a stock correction
 * linked to its count line. Or sends it back to be counted again.
 */
export async function decideCount(_prev: CountFormState, formData: FormData): Promise<CountFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const countId = text(formData, "countId");
  const decision = text(formData, "decision");
  if (!countId || (decision !== "approve" && decision !== "return")) return { status: "error", message: "Choose approve or send back." };
  let pairs: { itemId: string; locationId: string }[] = [];
  try {
    const count = await prisma.consumableCount.findFirst({
      where: { id: countId, organizationId: actor.organizationId },
      select: { locationId: true, lines: { select: { itemId: true } } },
    });
    if (!count) throw new CountError("This count no longer exists.");
    const items = await prisma.consumableItem.findMany({
      where: { organizationId: actor.organizationId, id: { in: count.lines.map((l) => l.itemId) } },
      select: { id: true, standardCost: true },
    });
    const costs = await loadUnitCosts(actor.organizationId, items);
    pairs = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "consumable-count", actor.organizationId, countId);
      const current = await tx.consumableCount.findFirst({
        where: { id: countId, organizationId: actor.organizationId },
        select: {
          status: true,
          locationId: true,
          startedByUserId: true,
          submittedByUserId: true,
          lines: { select: { id: true, itemId: true, expected: true, counted: true, reason: true } },
        },
      });
      if (!current) throw new CountError("This count no longer exists.");
      if (current.status !== "SUBMITTED") throw new CountError("This count is not waiting for approval.");
      if (current.submittedByUserId === actor.userId || current.startedByUserId === actor.userId) {
        throw new CountError("Someone who did not count the store has to approve it.");
      }
      if (decision === "return") {
        await tx.consumableCount.update({ where: { id: countId }, data: { status: "OPEN", submittedAt: null, submittedByUserId: null } });
        return [];
      }
      const now = new Date();
      const changed: { itemId: string; locationId: string }[] = [];
      for (const line of current.lines) {
        const diff = countDifference(line.expected, line.counted);
        if (diff === 0) continue;
        await lockAdvisoryXact(tx, "consumable-stock", actor.organizationId, stockKey(line.itemId, current.locationId));
        await tx.consumableMovement.create({
          data: {
            organizationId: actor.organizationId,
            itemId: line.itemId,
            locationId: current.locationId,
            kind: "ADJUST",
            quantity: diff,
            unitCost: costs.get(line.itemId) ?? null,
            reason: line.reason ?? "Stock count",
            note: "Stock count",
            countLineId: line.id,
            occurredAt: now,
            createdByUserId: actor.userId,
          },
        });
        changed.push({ itemId: line.itemId, locationId: current.locationId });
      }
      await tx.consumableCount.update({ where: { id: countId }, data: { status: "APPROVED", approvedByUserId: actor.userId, approvedAt: now } });
      return changed;
    });
  } catch (error) {
    if (error instanceof CountError) return { status: "error", message: error.message };
    throw error;
  }
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action: decision === "approve" ? "CONSUMABLE_COUNT_APPROVED" : "CONSUMABLE_COUNT_RETURNED",
    entityType: "ConsumableCount",
    entityId: countId,
    description: decision === "approve" ? `Approved a stock count (${pairs.length} corrections)` : "Sent a stock count back to be checked",
    ...(await getAuditRequestMetadata(formData)),
  });
  if (pairs.length) await notifyLowStockAfterChange(actor.organizationId, pairs);
  refresh(countId);
  return {
    status: "success",
    message:
      decision === "return"
        ? "Sent back to be checked."
        : pairs.length
          ? `Approved. ${pairs.length} line${pairs.length === 1 ? "" : "s"} corrected.`
          : "Approved. Everything matched.",
  };
}

/** Stop an open count without changing stock. */
export async function cancelCount(_prev: CountFormState, formData: FormData): Promise<CountFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const countId = text(formData, "countId");
  if (!countId) return { status: "error", message: "This count no longer exists." };
  const updated = await prisma.consumableCount.updateMany({
    where: { id: countId, organizationId: actor.organizationId, status: { in: ["OPEN", "SUBMITTED"] } },
    data: { status: "CANCELLED" },
  });
  if (updated.count === 0) return { status: "error", message: "Only an open count can be cancelled." };
  refresh(countId);
  return { status: "success", message: "Count cancelled. Stock is unchanged." };
}
