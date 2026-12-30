import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { formatNumber } from "@/src/modules/inventory/lib/ledger-rules";
import { fromMilli, toMilli } from "@/src/modules/inventory/lib/quantity";
import { isVarianceReason, postingLines, scopesOverlap, staleLines, submitProblems, type CountLine, type VarianceReason } from "@/src/modules/inventory/lib/stocktakes";
import { SELF_SERVE_RECIPIENT, selfServeCategoryIds } from "@/src/modules/inventory/lib/issue-style";
import { isWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { averageCosts } from "@/src/modules/inventory/services/costing";
import { InventoryRefusal, postStockInTx } from "@/src/modules/inventory/services/stock-engine";

/**
 * Stocktakes: start a count (expected quantities frozen), record counts,
 * send for approval, approve (one STOCKTAKE movement through the stock
 * engine sets stock to what was counted), send back or cancel.
 */

type Tx = Prisma.TransactionClient;
/** `within`: the categories this person's register looks after; none given = all stock. */
type Actor = { organizationId: string; userId: string; within?: Within; audit?: AuditRequestMetadata };

const OPEN = ["COUNTING", "SUBMITTED"];
const lineKey = (l: { itemId: string; locationId: string; batchId: string | null }) => `${l.itemId}|${l.locationId}|${l.batchId ?? ""}`;

async function audit(tx: Tx, actor: Actor, stocktakeId: string, action: string, description: string, newValues?: Record<string, unknown>) {
  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType: "InventoryStocktake",
    entityId: stocktakeId,
    description,
    newValues: newValues as Prisma.InputJsonValue | undefined,
    ...(actor.audit ?? {}),
  });
}

async function nextCountNumber(tx: Tx, organizationId: string): Promise<string> {
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" }).format(new Date()));
  const [row] = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "inventory"."sequences" ("organizationId", "kind", "year", "lastValue")
    VALUES (${organizationId}, 'CNT', ${year}, 1)
    ON CONFLICT ("organizationId", "kind", "year") DO UPDATE SET "lastValue" = "inventory"."sequences"."lastValue" + 1
    RETURNING "lastValue"`;
  return formatNumber("CNT", year, row.lastValue);
}

/** The stocktake, locked for this transaction, in one of the given statuses. */
async function lockStocktake(tx: Tx, organizationId: string, id: string, statuses: string[]) {
  await tx.$queryRaw`SELECT "id" FROM "inventory"."stocktakes" WHERE "id" = ${id} FOR UPDATE`;
  const stocktake = await tx.inventoryStocktake.findFirst({ where: { id, organizationId } });
  if (!stocktake) throw new InventoryRefusal("We couldn't find this count. It may have been deleted — refresh the page.");
  if (!statuses.includes(stocktake.status)) {
    throw new InventoryRefusal(
      stocktake.status === "APPROVED"
        ? "That count is already approved."
        : stocktake.status === "CANCELLED"
          ? "That count was cancelled."
          : stocktake.status === "SUBMITTED"
            ? "That count is waiting for approval. Send it back to counting first."
            : "That count is still being counted.",
    );
  }
  return stocktake;
}

function toCountLine(l: { id: string; itemId: string; locationId: string; batchId: string | null; expected: Prisma.Decimal; counted: Prisma.Decimal | null; reason: string | null; note: string | null }): CountLine {
  return {
    id: l.id,
    itemId: l.itemId,
    locationId: l.locationId,
    batchId: l.batchId,
    expected: toMilli(l.expected) ?? 0,
    counted: l.counted === null ? null : (toMilli(l.counted) ?? 0),
    reason: l.reason,
    note: l.note,
  };
}

/** Current on-hand of each line's balance (locked when `lock`), in thousandths. */
async function currentOnHand(tx: Tx, organizationId: string, lines: { itemId: string; locationId: string }[], lock: boolean): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (lines.length === 0) return out;
  const itemIds = [...new Set(lines.map((l) => l.itemId))];
  const locationIds = [...new Set(lines.map((l) => l.locationId))];
  const rows = await tx.$queryRaw<{ itemId: string; locationId: string; batchId: string | null; onHand: Prisma.Decimal }[]>`
    SELECT "itemId", "locationId", "batchId", "onHand"
    FROM "inventory"."balances"
    WHERE "organizationId" = ${organizationId}
      AND "itemId" IN (${Prisma.join(itemIds)})
      AND "locationId" IN (${Prisma.join(locationIds)})
    ORDER BY "itemId", "locationId", "batchId" NULLS FIRST
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  for (const r of rows) out.set(lineKey(r), toMilli(r.onHand) ?? 0);
  return out;
}

export async function startStocktake(
  actor: Actor,
  input: { title: string; locationIds: string[]; categoryIds: string[]; blind: boolean; notes: string | null },
): Promise<{ id: string; number: string; lines: number }> {
  return prisma.$transaction(
    async (tx) => {
      const stockLocations = await tx.inventoryLocationSetting.findMany({
        where: { organizationId: actor.organizationId, holdsStock: true },
        select: { locationId: true },
      });
      const allowed = new Set(stockLocations.map((l) => l.locationId));
      if (allowed.size === 0) throw new InventoryRefusal("Choose the places that hold stock first, in Inventory settings.");
      const chosen = [...new Set(input.locationIds)];
      if (chosen.some((id) => !allowed.has(id))) throw new InventoryRefusal("Choose places that hold stock.");

      // One open count per place at a time (serialised per organisation).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inventory-stocktake:${actor.organizationId}`}))`;
      const open = await tx.inventoryStocktake.findMany({
        where: { organizationId: actor.organizationId, status: { in: OPEN } },
        select: { number: true, locationIds: true },
      });
      const clash = open.find((o) => scopesOverlap(o.locationIds, chosen));
      if (clash) throw new InventoryRefusal(`${clash.number} is still open for some of these places. Finish or cancel it first.`);

      const categories = await tx.inventoryCategory.findMany({ where: { organizationId: actor.organizationId }, select: { id: true, parentId: true } });
      const known = new Set(categories.map((c) => c.id));
      const within = actor.within ?? null;
      // Nothing chosen means everything the person looks after.
      const chosenCategories = [...new Set(input.categoryIds.length || !within ? input.categoryIds : within)];
      if (chosenCategories.some((id) => !isWithin(within, id))) throw new InventoryRefusal("Your register does not look after one of these kinds of stock.");
      if (chosenCategories.some((id) => !known.has(id))) throw new InventoryRefusal("A category was not found. Reload the page.");
      let categoryScope: Set<string> | null = null;
      if (chosenCategories.length) {
        categoryScope = new Set(chosenCategories);
        for (let grew = true; grew; ) {
          grew = false;
          for (const c of categories) {
            if (c.parentId && categoryScope.has(c.parentId) && !categoryScope.has(c.id)) {
              categoryScope.add(c.id);
              grew = true;
            }
          }
        }
        // A subcategory may belong to another register.
        for (const id of categoryScope) if (!isWithin(within, id)) categoryScope.delete(id);
      }

      const locations = chosen.length ? chosen : [...allowed];
      const balances = await tx.inventoryBalance.findMany({
        where: {
          organizationId: actor.organizationId,
          locationId: { in: locations },
          OR: [{ onHand: { not: 0 } }, { item: { status: "ACTIVE" } }],
          ...(categoryScope ? { item: { categoryId: { in: [...categoryScope] } } } : {}),
        },
        select: { itemId: true, locationId: true, batchId: true, onHand: true },
      });

      const number = await nextCountNumber(tx, actor.organizationId);
      const created = await tx.inventoryStocktake.create({
        data: {
          organizationId: actor.organizationId,
          number,
          title: input.title,
          blind: input.blind,
          locationIds: chosen,
          categoryIds: chosenCategories,
          notes: input.notes,
          startedByUserId: actor.userId,
          lines: { create: balances.map((b) => ({ itemId: b.itemId, locationId: b.locationId, batchId: b.batchId, expected: b.onHand })) },
        },
        select: { id: true },
      });
      await audit(tx, actor, created.id, "INVENTORY_STOCKTAKE_STARTED", `Started ${number}: ${input.title} (${balances.length} lines).`, {
        number,
        locations: chosen.length || "all",
        categories: chosenCategories.length || "all",
        blind: input.blind,
      });
      return { id: created.id, number, lines: balances.length };
    },
    { timeout: 30_000 },
  );
}

export type CountEntry = { lineId: string; counted: number | null; reason: string | null; note: string | null };

export async function saveCounts(actor: Actor, stocktakeId: string, entries: CountEntry[]): Promise<number> {
  if (entries.length === 0) return 0;
  return prisma.$transaction(
    async (tx) => {
      await lockStocktake(tx, actor.organizationId, stocktakeId, ["COUNTING"]);
      const lines = await tx.inventoryStocktakeLine.findMany({
        where: { stocktakeId, id: { in: entries.map((e) => e.lineId) } },
        select: { id: true, counted: true, reason: true, note: true, item: { select: { name: true, baseUnit: { select: { name: true, allowsFraction: true } } } } },
      });
      const byId = new Map(lines.map((l) => [l.id, l]));
      const now = new Date();
      let changed = 0;
      for (const e of entries) {
        const line = byId.get(e.lineId);
        if (!line) throw new InventoryRefusal("A line was not found. Reload the page.");
        if (e.counted !== null) {
          if (!Number.isInteger(e.counted) || e.counted < 0) throw new InventoryRefusal(`${line.item.name}: enter a count of zero or more.`);
          if (!line.item.baseUnit.allowsFraction && e.counted % 1000 !== 0) throw new InventoryRefusal(`${line.item.name} is counted in whole ${line.item.baseUnit.name.toLowerCase()}.`);
        }
        const reason = e.reason && isVarianceReason(e.reason) ? e.reason : null;
        const note = e.note?.trim().slice(0, 300) || null;
        const before = line.counted === null ? null : (toMilli(line.counted) ?? 0);
        if (before === e.counted && line.reason === reason && (line.note ?? null) === note) continue;
        await tx.inventoryStocktakeLine.update({
          where: { id: line.id },
          data: {
            counted: e.counted === null ? null : fromMilli(e.counted),
            ...(before !== e.counted ? { countedAt: e.counted === null ? null : now, countedByUserId: e.counted === null ? null : actor.userId } : {}),
            reason,
            note,
          },
        });
        changed += 1;
      }
      return changed;
    },
    { timeout: 30_000 },
  );
}

/** An item found during the count that was not on the list. */
export async function addCountLine(actor: Actor, stocktakeId: string, input: { itemId: string; locationId: string; batchId: string | null; counted: number }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, ["COUNTING"]);
    if (stocktake.locationIds.length && !stocktake.locationIds.includes(input.locationId)) throw new InventoryRefusal("That place is not part of this count.");
    const setting = await tx.inventoryLocationSetting.findFirst({ where: { organizationId: actor.organizationId, locationId: input.locationId, holdsStock: true }, select: { locationId: true } });
    if (!setting) throw new InventoryRefusal("Choose a place that holds stock.");
    const item = await tx.inventoryItem.findFirst({
      where: { id: input.itemId, organizationId: actor.organizationId },
      select: { id: true, name: true, categoryId: true, tracksBatches: true, baseUnit: { select: { name: true, allowsFraction: true } } },
    });
    if (item && !isWithin(actor.within ?? null, item.categoryId)) throw new InventoryRefusal(`Your register does not look after ${item.name}.`);
    if (!item) throw new InventoryRefusal("We couldn't find this item. It may have been deleted — refresh the page.");
    if (item.tracksBatches && !input.batchId) throw new InventoryRefusal(`${item.name} is tracked by batch: choose the batch.`);
    if (!item.baseUnit.allowsFraction && input.counted % 1000 !== 0) throw new InventoryRefusal(`${item.name} is counted in whole ${item.baseUnit.name.toLowerCase()}.`);
    const existing = await tx.inventoryStocktakeLine.findFirst({ where: { stocktakeId, itemId: item.id, locationId: input.locationId, batchId: input.batchId }, select: { id: true } });
    if (existing) throw new InventoryRefusal(`${item.name} is already on the list for that place. Enter the count on its line.`);
    const balance = await tx.inventoryBalance.findFirst({
      where: { itemId: item.id, locationId: input.locationId, batchId: input.batchId },
      select: { onHand: true },
    });
    await tx.inventoryStocktakeLine.create({
      data: {
        stocktakeId,
        itemId: item.id,
        locationId: input.locationId,
        batchId: input.batchId,
        expected: balance?.onHand ?? 0,
        counted: fromMilli(input.counted),
        countedAt: new Date(),
        countedByUserId: actor.userId,
        addedDuringCount: true,
      },
    });
  });
}

export async function submitStocktake(actor: Actor, stocktakeId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, ["COUNTING"]);
    const lines = await tx.inventoryStocktakeLine.findMany({ where: { stocktakeId } });
    const problems = submitProblems(lines.map(toCountLine));
    if (problems.length) throw new InventoryRefusal(problems.join(" "));
    await tx.inventoryStocktake.update({ where: { id: stocktakeId }, data: { status: "SUBMITTED", submittedAt: new Date(), submittedByUserId: actor.userId } });
    await audit(tx, actor, stocktakeId, "INVENTORY_STOCKTAKE_SUBMITTED", `Sent ${stocktake.number} for approval.`);
  });
}

/** Back to counting (to correct a count, or after lines were refreshed). */
export async function reopenStocktake(actor: Actor, stocktakeId: string, note: string | null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, ["SUBMITTED"]);
    await tx.inventoryStocktake.update({ where: { id: stocktakeId }, data: { status: "COUNTING", submittedAt: null, submittedByUserId: null, decisionNote: note } });
    await audit(tx, actor, stocktakeId, "INVENTORY_STOCKTAKE_REOPENED", `Sent ${stocktake.number} back to counting${note ? `: ${note}` : ""}.`);
  });
}

/**
 * Lines whose stock moved since the count started get today's figure as
 * expected and are counted again; the count goes back to counting.
 */
export async function refreshStaleLines(actor: Actor, stocktakeId: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, ["COUNTING", "SUBMITTED"]);
    const lines = (await tx.inventoryStocktakeLine.findMany({ where: { stocktakeId } })).map(toCountLine);
    const current = await currentOnHand(tx, actor.organizationId, lines, false);
    const stale = staleLines(lines, current, lineKey);
    for (const l of stale) {
      await tx.inventoryStocktakeLine.update({
        where: { id: l.id },
        data: { expected: fromMilli(current.get(lineKey(l)) ?? 0), counted: null, countedAt: null, countedByUserId: null, reason: null },
      });
    }
    if (stale.length && stocktake.status === "SUBMITTED") {
      await tx.inventoryStocktake.update({ where: { id: stocktakeId }, data: { status: "COUNTING", submittedAt: null, submittedByUserId: null } });
    }
    if (stale.length) await audit(tx, actor, stocktakeId, "INVENTORY_STOCKTAKE_REFRESHED", `${stocktake.number}: ${stale.length} line${stale.length === 1 ? "" : "s"} to count again (stock moved during the count).`);
    return stale.length;
  });
}

/**
 * Sets stock to the count. What staff took is posted as an issue, so every
 * report of use counts it; any other difference is a stocktake correction.
 */
async function postCount(
  tx: Tx,
  actor: Actor,
  count: { id: string; number: string; title: string },
  lines: CountLine[],
  unitOf: Map<string, string>,
  note: string | null,
): Promise<{ transactionId: string; number: string } | null> {
  const changes = postingLines(lines);
  if (!changes.length) return null;
  const costs = await averageCosts(actor.organizationId, changes.map((c) => c.itemId), tx);
  const post = async (type: "ISSUE" | "STOCKTAKE", part: typeof changes) =>
    part.length
      ? postStockInTx(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          type,
          idempotencyKey: type === "ISSUE" ? `stocktake-used:${count.id}` : `stocktake:${count.id}`,
          reference: count.number,
          reason: `Stocktake ${count.number}: ${count.title}`,
          notes: note,
          audit: actor.audit,
          ...(type === "ISSUE" ? { recipient: { type: "OTHER" as const, text: SELF_SERVE_RECIPIENT } } : {}),
          lines: part.map((c) => ({
            itemId: c.itemId,
            batchId: c.batchId,
            fromLocationId: c.direction === "remove" ? c.locationId : null,
            toLocationId: c.direction === "add" ? c.locationId : null,
            enteredQuantity: c.quantity,
            enteredUnitId: unitOf.get(c.itemId)!,
            unitCost: costs.has(c.itemId) ? costs.get(c.itemId)!.toFixed(4) : null,
            reason: c.reason,
          })),
        })
      : null;
  const used = await post("ISSUE", changes.filter((c) => c.used));
  const corrected = await post("STOCKTAKE", changes.filter((c) => !c.used));
  if (!used || !corrected) return used ?? corrected;
  return { transactionId: corrected.transactionId, number: `${corrected.number} and ${used.number}` };
}

export async function approveStocktake(actor: Actor, stocktakeId: string, note: string | null): Promise<{ transactionId: string | null; number: string | null }> {
  return prisma.$transaction(
    async (tx) => {
      const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, ["SUBMITTED"]);
      const rows = await tx.inventoryStocktakeLine.findMany({ where: { stocktakeId }, include: { item: { select: { name: true, baseUnitId: true } } } });
      if (actor.within && (stocktake.submittedByUserId === actor.userId || rows.some((r) => r.countedByUserId === actor.userId))) {
        throw new InventoryRefusal("You took part in this count, so someone else approves it.");
      }
      const lines = rows.map(toCountLine);
      const problems = submitProblems(lines);
      if (problems.length) throw new InventoryRefusal(problems.join(" "));

      // Lock the balances in the engine's order, then make sure nothing moved since the count started.
      const current = await currentOnHand(tx, actor.organizationId, lines, true);
      const stale = staleLines(lines, current, lineKey);
      if (stale.length) {
        const names = [...new Set(stale.map((l) => rows.find((r) => r.id === l.id)?.item.name ?? "An item"))].slice(0, 5).join(", ");
        throw new InventoryRefusal(`Stock moved during the count for ${stale.length} line${stale.length === 1 ? "" : "s"} (${names}). Count those again first.`);
      }

      const posted = await postCount(tx, actor, { id: stocktakeId, number: stocktake.number, title: stocktake.title }, lines, new Map(rows.map((r) => [r.itemId, r.item.baseUnitId])), note);
      await tx.inventoryStocktake.update({
        where: { id: stocktakeId },
        data: { status: "APPROVED", decidedAt: new Date(), decidedByUserId: actor.userId, decisionNote: note, transactionId: posted?.transactionId ?? null },
      });
      await audit(
        tx,
        actor,
        stocktakeId,
        "INVENTORY_STOCKTAKE_APPROVED",
        `Approved ${stocktake.number}${posted ? `; stock set to the count by ${posted.number}` : "; everything matched"}.`,
        { number: stocktake.number, changes: postingLines(lines).length, movement: posted?.number ?? null, countedBy: stocktake.submittedByUserId, selfApproved: stocktake.submittedByUserId === actor.userId },
      );
      return { transactionId: posted?.transactionId ?? null, number: posted?.number ?? null };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}

export async function cancelStocktake(actor: Actor, stocktakeId: string, reason: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const stocktake = await lockStocktake(tx, actor.organizationId, stocktakeId, OPEN);
    await tx.inventoryStocktake.update({ where: { id: stocktakeId }, data: { status: "CANCELLED", decidedAt: new Date(), decidedByUserId: actor.userId, decisionNote: reason } });
    await audit(tx, actor, stocktakeId, "INVENTORY_STOCKTAKE_CANCELLED", `Cancelled ${stocktake.number}: ${reason}.`);
  });
}

export type QuickCountEntry = { itemId: string; seen: number; left: number };

/**
 * What is left of the things staff just take: one save, no second person.
 * Kept as a count like any other. Fewer than before is what was used.
 */
export async function saveQuickCount(
  actor: Actor,
  input: {
    locationId: string;
    entries: QuickCountEntry[];
    /** Given by someone who may correct stock: any item without batches, and why it differs. */
    correct?: { reason: VarianceReason | null };
  },
): Promise<{ id: string; number: string; counted: number; used: number; more: number }> {
  const entries = [...new Map(input.entries.map((e) => [e.itemId, e])).values()];
  if (entries.length === 0) throw new InventoryRefusal("Type how many are left of at least one item.");
  if (entries.length > 500) throw new InventoryRefusal("Up to 500 items at a time.");
  return prisma.$transaction(
    async (tx) => {
      const org = actor.organizationId;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inventory-stocktake:${org}`}))`;
      const place = await tx.inventoryLocationSetting.findFirst({ where: { organizationId: org, locationId: input.locationId, holdsStock: true }, select: { location: { select: { name: true } } } });
      if (!place) throw new InventoryRefusal("Choose a place that holds stock.");
      const itemIds = entries.map((e) => e.itemId);
      const [categories, items, open] = await Promise.all([
        tx.inventoryCategory.findMany({ where: { organizationId: org }, select: { id: true, parentId: true, issueStyle: true } }),
        tx.inventoryItem.findMany({
          where: { id: { in: itemIds }, organizationId: org, status: "ACTIVE" },
          select: { id: true, name: true, categoryId: true, baseUnitId: true, tracksBatches: true, baseUnit: { select: { name: true, allowsFraction: true } }, _count: { select: { compatibility: true } } },
        }),
        tx.inventoryStocktakeLine.findFirst({
          where: { locationId: input.locationId, itemId: { in: itemIds }, stocktake: { organizationId: org, status: { in: OPEN } } },
          select: { stocktake: { select: { number: true } } },
        }),
      ]);
      if (open) throw new InventoryRefusal(`${open.stocktake.number} is still open for some of these items. Finish or cancel it first.`);
      const selfServe = new Set(selfServeCategoryIds(categories));
      const byId = new Map(items.map((i) => [i.id, i]));
      const current = await currentOnHand(tx, org, itemIds.map((itemId) => ({ itemId, locationId: input.locationId })), true);
      const lines: CountLine[] = entries.map((e) => {
        const item = byId.get(e.itemId);
        if (!item) throw new InventoryRefusal("We couldn't find one of these items. It may have been deleted — refresh the page.");
        if (!isWithin(actor.within ?? null, item.categoryId)) throw new InventoryRefusal(`Your register does not look after ${item.name}.`);
        const taken = selfServe.has(item.categoryId) && item._count.compatibility === 0;
        if (item.tracksBatches || (!taken && !input.correct)) throw new InventoryRefusal(`${item.name} needs a full count. Use Start a count.`);
        if (!Number.isInteger(e.left) || e.left < 0) throw new InventoryRefusal(`${item.name}: enter zero or more.`);
        if (!item.baseUnit.allowsFraction && e.left % 1000 !== 0) throw new InventoryRefusal(`${item.name} is counted in whole ${item.baseUnit.name.toLowerCase()}.`);
        const onHand = current.get(lineKey({ itemId: e.itemId, locationId: input.locationId, batchId: null })) ?? 0;
        if (onHand !== e.seen) throw new InventoryRefusal(`Stock of ${item.name} changed while you were counting. Refresh the page and check it again.`);
        const v = e.left - onHand;
        const why = taken ? null : (input.correct?.reason ?? null);
        if (v !== 0 && !taken && !why) throw new InventoryRefusal(`Say why the count of ${item.name} is different.`);
        return { id: e.itemId, itemId: e.itemId, locationId: input.locationId, batchId: null, expected: onHand, counted: e.left, reason: v === 0 ? null : (why ?? (v < 0 ? "USED" : "MISCOUNT")) };
      });
      const number = await nextCountNumber(tx, org);
      const title = `Quick count, ${place.location.name}`.slice(0, 120);
      const now = new Date();
      const stocktake = await tx.inventoryStocktake.create({
        data: {
          organizationId: org,
          number,
          title,
          status: "APPROVED",
          locationIds: [input.locationId],
          startedAt: now,
          startedByUserId: actor.userId,
          submittedAt: now,
          submittedByUserId: actor.userId,
          decidedAt: now,
          decidedByUserId: actor.userId,
          lines: {
            create: lines.map((l) => ({ itemId: l.itemId, locationId: l.locationId, expected: fromMilli(l.expected), counted: fromMilli(l.counted ?? 0), countedAt: now, countedByUserId: actor.userId, reason: l.reason })),
          },
        },
        select: { id: true },
      });
      const posted = await postCount(tx, actor, { id: stocktake.id, number, title }, lines, new Map(items.map((i) => [i.id, i.baseUnitId])), null);
      if (posted) await tx.inventoryStocktake.update({ where: { id: stocktake.id }, data: { transactionId: posted.transactionId } });
      const changes = postingLines(lines);
      const used = changes.filter((c) => c.used).length;
      await audit(tx, actor, stocktake.id, "INVENTORY_QUICK_COUNT", `Quick count ${number}: ${lines.length} item${lines.length === 1 ? "" : "s"}${posted ? `; stock set to the count by ${posted.number}` : "; everything matched"}.`, {
        number,
        items: lines.length,
        used,
        movement: posted?.number ?? null,
      });
      return { id: stocktake.id, number, counted: lines.length, used, more: changes.length - used };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}
