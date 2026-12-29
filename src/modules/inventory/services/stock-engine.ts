import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  balanceDeltas,
  balanceKey,
  findShortfalls,
  formatNumber,
  lineShapeError,
  NUMBER_PREFIX,
  reservedPartAllowed,
  reversalOf,
  TRANSACTION_LABELS,
  type BalanceState,
  type LedgerLine,
  type TransactionType,
} from "@/src/modules/inventory/lib/ledger-rules";
import { fromMilli, toBaseUnits, toMilli, type Milli } from "@/src/modules/inventory/lib/quantity";
import { APP_TIME_ZONE } from "@/src/lib/today";

/**
 * The stock engine: the only code that writes inventory balances.
 *
 * Every change is a POSTED transaction with lines (the ledger). In the same
 * database transaction the touched balance rows are locked in a fixed order,
 * checked (never negative, never more reserved than on hand, never taking
 * someone else's reservation) and updated. Two people issuing the last toner
 * at once: the second waits for the first's lock, then sees it gone.
 */

type Tx = Prisma.TransactionClient;

/** A refusal written for the person who tried, safe to show as is. */
export class InventoryRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryRefusal";
  }
}

export type StockLineInput = {
  itemId: string;
  batchId?: string | null;
  fromLocationId?: string | null;
  toLocationId?: string | null;
  /** As typed, in thousandths, in `enteredUnitId` (the base unit or one of the item's pack sizes). */
  enteredQuantity: Milli;
  enteredUnitId: string;
  /** Cost of one base unit, e.g. "685.00". */
  unitCost?: string | null;
  /** Part of this line taken from (or returned to) a reservation, base units in thousandths. */
  fromReserved?: Milli;
  reason?: string | null;
};

export type StockRecipient = {
  type: "EMPLOYEE" | "DEPARTMENT" | "LOCATION" | "ASSET" | "PROJECT" | "OTHER";
  employeeId?: string | null;
  departmentId?: string | null;
  locationId?: string | null;
  assetId?: string | null;
  text?: string | null;
};

export type PostStockInput = {
  organizationId: string;
  actorUserId: string;
  type: TransactionType;
  lines: StockLineInput[];
  occurredAt?: Date;
  /** One per form load: posting the same form twice returns the first result. */
  idempotencyKey?: string | null;
  recipient?: StockRecipient | null;
  supplierId?: string | null;
  reason?: string | null;
  reference?: string | null;
  notes?: string | null;
  needsAcknowledgement?: boolean;
  audit?: AuditRequestMetadata;
};

export type PostStockResult = { transactionId: string; number: string; replayed: boolean };

/** Types that may still move stock of an archived item (to clear it out). */
const CLEAR_OUT: readonly TransactionType[] = ["ADJUSTMENT", "STOCKTAKE", "WRITE_OFF", "EXPIRED", "DAMAGED", "TRANSFER", "RELEASE"];

/** Post a stock movement in its own database transaction. */
export async function postStock(input: PostStockInput): Promise<PostStockResult> {
  try {
    return await prisma.$transaction((tx) => postStockInTx(tx, input), { timeout: 20_000, maxWait: 10_000 });
  } catch (error) {
    // Two submits of one form raced: the loser reads the winner's result.
    if (input.idempotencyKey && isUniqueConstraintError(error)) {
      const existing = await findByKey(prisma, input.organizationId, input.idempotencyKey);
      if (existing) return { ...existing, replayed: true };
    }
    throw error;
  }
}

/** Post inside a caller's transaction (requests, stocktakes): all or nothing together. */
export async function postStockInTx(tx: Tx, input: PostStockInput, reversal?: { of: { id: string; number: string } }): Promise<PostStockResult> {
  if (input.idempotencyKey) {
    const existing = await findByKey(tx, input.organizationId, input.idempotencyKey);
    if (existing) return { ...existing, replayed: true };
  }
  if (input.lines.length === 0) throw new InventoryRefusal("Add at least one item.");
  if (input.lines.length > 500) throw new InventoryRefusal("Up to 500 lines at a time.");

  const ledger = await resolveLines(tx, input, Boolean(reversal));
  const deltas = balanceDeltas(input.type, ledger.map((l) => l.ledger));

  // Make sure every touched balance row exists, then lock them in one fixed order.
  await tx.inventoryBalance.createMany({
    data: [...deltas.values()].map((d) => ({ organizationId: input.organizationId, itemId: d.itemId, locationId: d.locationId, batchId: d.batchId })),
    skipDuplicates: true,
  });
  const itemIds = [...new Set([...deltas.values()].map((d) => d.itemId))];
  const locationIds = [...new Set([...deltas.values()].map((d) => d.locationId))];
  const locked = await tx.$queryRaw<{ id: string; itemId: string; locationId: string; batchId: string | null; onHand: Prisma.Decimal; reserved: Prisma.Decimal }[]>`
    SELECT "id", "itemId", "locationId", "batchId", "onHand", "reserved"
    FROM "inventory"."balances"
    WHERE "organizationId" = ${input.organizationId}
      AND "itemId" IN (${Prisma.join(itemIds)})
      AND "locationId" IN (${Prisma.join(locationIds)})
    ORDER BY "itemId", "locationId", "batchId" NULLS FIRST
    FOR UPDATE`;
  const current = new Map<string, BalanceState & { id: string }>();
  for (const row of locked) {
    current.set(balanceKey(row.itemId, row.locationId, row.batchId), { id: row.id, onHand: toMilli(row.onHand) ?? 0, reserved: toMilli(row.reserved) ?? 0 });
  }

  const shortfalls = findShortfalls(current, deltas);
  if (shortfalls.length > 0) {
    const names = await describeShortfalls(tx, shortfalls);
    throw new InventoryRefusal(names);
  }

  const number = await nextNumber(tx, input.organizationId, reversal ? "REV" : NUMBER_PREFIX[input.type], input.occurredAt ?? new Date());
  const now = new Date();
  const recipient = input.recipient ?? null;
  const created = await tx.inventoryTransaction.create({
    data: {
      organizationId: input.organizationId,
      number,
      type: input.type,
      status: "POSTED",
      occurredAt: input.occurredAt ?? now,
      postedAt: now,
      createdByUserId: input.actorUserId,
      postedByUserId: input.actorUserId,
      recipientType: recipient?.type ?? null,
      recipientEmployeeId: recipient?.employeeId ?? null,
      recipientDepartmentId: recipient?.departmentId ?? null,
      recipientLocationId: recipient?.locationId ?? null,
      recipientAssetId: recipient?.assetId ?? null,
      recipientText: recipient?.text?.trim() || null,
      supplierId: input.supplierId ?? null,
      reason: input.reason?.trim() || null,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      idempotencyKey: input.idempotencyKey ?? null,
      reversesId: reversal?.of.id ?? null,
      needsAcknowledgement: input.needsAcknowledgement ?? false,
      lines: {
        create: ledger.map((l, index) => ({
          lineNo: index + 1,
          itemId: l.ledger.itemId,
          batchId: l.ledger.batchId,
          fromLocationId: l.ledger.fromLocationId,
          toLocationId: l.ledger.toLocationId,
          quantity: fromMilli(l.ledger.quantity),
          enteredQuantity: fromMilli(l.enteredQuantity),
          enteredUnitId: l.enteredUnitId,
          unitCost: l.unitCost,
          fromReserved: fromMilli(l.ledger.fromReserved),
          reason: l.reason,
        })),
      },
    },
    select: { id: true },
  });

  for (const [key, delta] of deltas) {
    const row = current.get(key);
    if (!row) throw new Error(`Balance row ${key} was not locked`);
    await tx.$executeRaw`
      UPDATE "inventory"."balances"
      SET "onHand" = "onHand" + ${fromMilli(delta.onHand)}::numeric,
          "reserved" = "reserved" + ${fromMilli(delta.reserved)}::numeric,
          "version" = "version" + 1,
          "updatedAt" = ${now}
      WHERE "id" = ${row.id}`;
  }

  await recordAuditEvent(tx, {
    userId: input.actorUserId,
    organizationId: input.organizationId,
    moduleKey: "assets",
    action: reversal ? "INVENTORY_REVERSED" : `INVENTORY_${input.type}`,
    entityType: "InventoryTransaction",
    entityId: created.id,
    description: reversal
      ? `${number} reverses ${reversal.of.number}${input.reason ? `: ${input.reason}` : ""}.`
      : `${number}: ${TRANSACTION_LABELS[input.type].toLowerCase()} ${ledger.length} line${ledger.length === 1 ? "" : "s"}.`,
    newValues: {
      number,
      type: input.type,
      reverses: reversal?.of.number ?? null,
      for: recipient
        ? { type: recipient.type, assetId: recipient.assetId ?? null, departmentId: recipient.departmentId ?? null, employeeId: recipient.employeeId ?? null, locationId: recipient.locationId ?? null }
        : null,
      lines: ledger.map((l) => ({ item: l.itemName, quantity: fromMilli(l.ledger.quantity), from: l.ledger.fromLocationId, to: l.ledger.toLocationId })),
    } as Prisma.InputJsonValue,
    ...(input.audit ?? {}),
  });

  return { transactionId: created.id, number, replayed: false };
}

/**
 * Undo a posted movement by posting its mirror, linked to it. The original
 * stays as it was. Refused when the stock has since moved on (e.g. a receipt
 * whose items were already issued).
 */
export async function reverseStock(input: ReverseStockInput): Promise<PostStockResult> {
  return prisma.$transaction((tx) => reverseStockInTx(tx, input), { timeout: 20_000, maxWait: 10_000 });
}

export type ReverseStockInput = { organizationId: string; actorUserId: string; transactionId: string; reason: string; audit?: AuditRequestMetadata };

/** Undo inside a caller's transaction: all or nothing together. */
export async function reverseStockInTx(tx: Tx, input: ReverseStockInput): Promise<PostStockResult> {
  const reason = input.reason.trim();
  if (!reason) throw new InventoryRefusal("Give the reason for reversing it.");
  await tx.$queryRaw`SELECT "id" FROM "inventory"."transactions" WHERE "id" = ${input.transactionId} FOR UPDATE`;
  const original = await tx.inventoryTransaction.findFirst({
    where: { id: input.transactionId, organizationId: input.organizationId },
    include: { lines: { orderBy: { lineNo: "asc" } }, reversedBy: { select: { number: true } } },
  });
  if (!original) throw new InventoryRefusal("We couldn't find this movement. It may have been deleted — refresh the page.");
  if (original.status !== "POSTED") throw new InventoryRefusal("Only confirmed movements are reversed; a draft can be changed or deleted.");
  if (original.reversedBy) throw new InventoryRefusal(`It was already reversed by ${original.reversedBy.number}.`);
  if (original.reversesId) throw new InventoryRefusal("This is itself a reversal. Record a new movement instead.");
  const mirror = reversalOf(
    original.type as TransactionType,
    original.lines.map((l) => ({
      itemId: l.itemId,
      batchId: l.batchId,
      fromLocationId: l.fromLocationId,
      toLocationId: l.toLocationId,
      quantity: toMilli(l.quantity) ?? 0,
      fromReserved: toMilli(l.fromReserved) ?? 0,
    })),
  );
  return postStockInTx(
    tx,
    {
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      type: mirror.type,
      reason,
      reference: original.number,
      recipient: original.recipientType
        ? {
            type: original.recipientType as StockRecipient["type"],
            employeeId: original.recipientEmployeeId,
            departmentId: original.recipientDepartmentId,
            locationId: original.recipientLocationId,
            assetId: original.recipientAssetId,
            text: original.recipientText,
          }
        : null,
      supplierId: original.supplierId,
      lines: mirror.lines.map((l, i) => ({
        itemId: l.itemId,
        batchId: l.batchId,
        fromLocationId: l.fromLocationId,
        toLocationId: l.toLocationId,
        enteredQuantity: toMilli(original.lines[i].enteredQuantity) ?? l.quantity,
        enteredUnitId: original.lines[i].enteredUnitId,
        unitCost: original.lines[i].unitCost?.toString() ?? null,
        fromReserved: l.fromReserved,
        reason: original.lines[i].reason,
      })),
      audit: input.audit,
    },
    { of: { id: original.id, number: original.number } },
  );
}

export type ReconcileMismatch = { itemId: string; locationId: string; batchId: string | null; balanceOnHand: string; ledgerOnHand: string; balanceReserved: string; ledgerReserved: string };

/** Balances that disagree with the ledger (should always be none). */
export async function reconcileBalances(organizationId?: string): Promise<ReconcileMismatch[]> {
  const orgFilter = organizationId ? Prisma.sql`AND t."organizationId" = ${organizationId}` : Prisma.empty;
  const balanceFilter = organizationId ? Prisma.sql`WHERE b."organizationId" = ${organizationId}` : Prisma.empty;
  return prisma.$queryRaw<ReconcileMismatch[]>`
    WITH moves AS (
      SELECT l."itemId", l."batchId", x.loc, x.on_hand, x.reserved
      FROM "inventory"."transaction_lines" l
      JOIN "inventory"."transactions" t ON t."id" = l."transactionId" AND t."status" = 'POSTED' ${orgFilter}
      CROSS JOIN LATERAL (VALUES
        (CASE WHEN t."type" IN ('RESERVE','RELEASE') THEN COALESCE(l."fromLocationId", l."toLocationId") END,
         0::numeric,
         CASE WHEN t."type" = 'RESERVE' THEN l."quantity" ELSE -l."quantity" END),
        (CASE WHEN t."type" NOT IN ('RESERVE','RELEASE') THEN l."fromLocationId" END, -l."quantity", -l."fromReserved"),
        (CASE WHEN t."type" NOT IN ('RESERVE','RELEASE') THEN l."toLocationId" END, l."quantity", l."fromReserved")
      ) AS x(loc, on_hand, reserved)
      WHERE x.loc IS NOT NULL
    ),
    ledger AS (
      SELECT "itemId", loc AS "locationId", "batchId", SUM(on_hand) AS on_hand, SUM(reserved) AS reserved
      FROM moves GROUP BY "itemId", loc, "batchId"
    ),
    balances AS (SELECT * FROM "inventory"."balances" b ${balanceFilter})
    SELECT COALESCE(b."itemId", g."itemId") AS "itemId",
           COALESCE(b."locationId", g."locationId") AS "locationId",
           COALESCE(b."batchId", g."batchId") AS "batchId",
           COALESCE(b."onHand", 0)::text AS "balanceOnHand", COALESCE(g.on_hand, 0)::text AS "ledgerOnHand",
           COALESCE(b."reserved", 0)::text AS "balanceReserved", COALESCE(g.reserved, 0)::text AS "ledgerReserved"
    FROM balances b
    FULL OUTER JOIN ledger g
      ON g."itemId" = b."itemId" AND g."locationId" = b."locationId" AND g."batchId" IS NOT DISTINCT FROM b."batchId"
    WHERE COALESCE(b."onHand", 0) <> COALESCE(g.on_hand, 0) OR COALESCE(b."reserved", 0) <> COALESCE(g.reserved, 0)`;
}

// ─── helpers ────────────────────────────────────────────────────────────────

type ResolvedLine = { ledger: LedgerLine; enteredQuantity: Milli; enteredUnitId: string; unitCost: string | null; reason: string | null; itemName: string };

async function resolveLines(tx: Tx, input: PostStockInput, isReversal: boolean): Promise<ResolvedLine[]> {
  const itemIds = [...new Set(input.lines.map((l) => l.itemId))];
  const items = await tx.inventoryItem.findMany({
    where: { organizationId: input.organizationId, id: { in: itemIds } },
    select: {
      id: true,
      name: true,
      status: true,
      tracksBatches: true,
      baseUnitId: true,
      baseUnit: { select: { allowsFraction: true } },
      units: { select: { unitId: true, factor: true } },
    },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  const locationIds = [...new Set(input.lines.flatMap((l) => [l.fromLocationId, l.toLocationId].filter((x): x is string => Boolean(x))))];
  const stockLocations = new Set(
    (
      await tx.inventoryLocationSetting.findMany({
        where: { organizationId: input.organizationId, holdsStock: true, locationId: { in: locationIds } },
        select: { locationId: true },
      })
    ).map((l) => l.locationId),
  );
  const batchIds = [...new Set(input.lines.map((l) => l.batchId).filter((x): x is string => Boolean(x)))];
  const batches = new Map(
    (await tx.inventoryBatch.findMany({ where: { id: { in: batchIds } }, select: { id: true, itemId: true } })).map((b) => [b.id, b.itemId]),
  );

  return input.lines.map((line) => {
    const item = byId.get(line.itemId);
    if (!item) throw new InventoryRefusal("An item was not found. Reload the page.");
    if (item.status !== "ACTIVE" && !isReversal && !CLEAR_OUT.includes(input.type)) {
      throw new InventoryRefusal(`${item.name} is archived. Restore it first.`);
    }
    for (const loc of [line.fromLocationId, line.toLocationId]) {
      if (loc && !stockLocations.has(loc)) throw new InventoryRefusal(`A location on the ${item.name} line doesn't hold stock. Choose a stock location.`);
    }
    if (item.tracksBatches && !line.batchId) throw new InventoryRefusal(`${item.name} is tracked by batch: choose the batch.`);
    if (line.batchId && batches.get(line.batchId) !== item.id) throw new InventoryRefusal(`That batch isn't one of ${item.name}'s.`);

    const factor = line.enteredUnitId === item.baseUnitId ? 1000 : toMilli(item.units.find((u) => u.unitId === line.enteredUnitId)?.factor ?? null);
    if (factor === null) throw new InventoryRefusal(`${item.name} isn't counted in that unit.`);
    const base = toBaseUnits(line.enteredQuantity, factor, { baseAllowsFraction: item.baseUnit.allowsFraction });
    if (!base.ok) throw new InventoryRefusal(`${item.name}: ${base.message}`);

    const ledger: LedgerLine = {
      itemId: item.id,
      batchId: line.batchId ?? null,
      fromLocationId: line.fromLocationId ?? null,
      toLocationId: line.toLocationId ?? null,
      quantity: base.base,
      fromReserved: line.fromReserved ?? 0,
    };
    if (!isReversal) {
      const shape = lineShapeError(input.type, ledger);
      if (shape) throw new InventoryRefusal(`${item.name}: ${shape}`);
      if (ledger.fromReserved > 0 && !reservedPartAllowed(input.type)) throw new InventoryRefusal("Only an issue can use a reservation.");
    }
    let unitCost: string | null = null;
    if (line.unitCost !== null && line.unitCost !== undefined && String(line.unitCost).trim() !== "") {
      const cost = Number(String(line.unitCost).replace(/[,\s]/g, ""));
      if (!Number.isFinite(cost) || cost < 0 || cost > 100_000_000) throw new InventoryRefusal(`${item.name}: the unit cost isn't a valid amount.`);
      unitCost = cost.toFixed(4);
    }
    return { ledger, enteredQuantity: line.enteredQuantity, enteredUnitId: line.enteredUnitId, unitCost, reason: line.reason?.trim() || null, itemName: item.name };
  });
}

async function findByKey(db: Tx | typeof prisma, organizationId: string, key: string) {
  const row = await db.inventoryTransaction.findFirst({ where: { organizationId, idempotencyKey: key }, select: { id: true, number: true } });
  return row ? { transactionId: row.id, number: row.number } : null;
}

async function nextNumber(tx: Tx, organizationId: string, prefix: string, at: Date): Promise<string> {
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" }).format(at));
  const [row] = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "inventory"."sequences" ("organizationId", "kind", "year", "lastValue")
    VALUES (${organizationId}, ${prefix}, ${year}, 1)
    ON CONFLICT ("organizationId", "kind", "year") DO UPDATE SET "lastValue" = "inventory"."sequences"."lastValue" + 1
    RETURNING "lastValue"`;
  return formatNumber(prefix, year, row.lastValue);
}

async function describeShortfalls(tx: Tx, shortfalls: ReturnType<typeof findShortfalls>): Promise<string> {
  const [items, locations] = await Promise.all([
    tx.inventoryItem.findMany({ where: { id: { in: shortfalls.map((s) => s.itemId) } }, select: { id: true, name: true } }),
    tx.location.findMany({ where: { id: { in: shortfalls.map((s) => s.locationId) } }, select: { id: true, name: true } }),
  ]);
  const item = new Map(items.map((i) => [i.id, i.name]));
  const loc = new Map(locations.map((l) => [l.id, l.name]));
  const parts = shortfalls.map((s) =>
    s.reason === "RESERVED"
      ? `${item.get(s.itemId) ?? "An item"} at ${loc.get(s.locationId) ?? "that location"} has only ${fromMilli(s.available)} reserved.`
      : `${item.get(s.itemId) ?? "An item"} at ${loc.get(s.locationId) ?? "that location"}: ${fromMilli(s.available)} available, ${fromMilli(s.wanted)} needed.`,
  );
  return `Not enough stock. ${parts.join(" ")}`;
}
