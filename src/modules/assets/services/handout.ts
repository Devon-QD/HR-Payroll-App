import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import type { AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { assignAssetCustody, scopedAssetWhere } from "@/src/modules/assets/services/assign-asset";
import { executeAssetReturn, leaverEquipmentNeedsCheck } from "@/src/modules/assets/services/return-asset";
import { issueRequestInTx, type IssuedRequest } from "@/src/modules/inventory/services/requests";
import { InventoryRefusal, reverseStockInTx, type PostStockResult } from "@/src/modules/inventory/services/stock-engine";

/**
 * The counter: equipment and supplies on one ticket. Each part follows the
 * app's own rules (assigning, taking back, issuing); this only makes them
 * save together, or not at all, and undo together.
 */
type Tx = Prisma.TransactionClient;
export type StockWrite = (tx: Tx) => Promise<PostStockResult>;
export type HandoutActor = { organizationId: string; userId: string; audit: AuditRequestMetadata; assets: AssetAccess | null };

const TX = { timeout: 30_000, maxWait: 10_000 };
const NO_ASSETS = "Your asset access does not cover giving out equipment. Nothing was recorded.";

type Before = { assetId: string; status: string; setAsideForEmployeeId: string | null; setAsideAt: string | null; setAsideByUserId: string | null };

export type GiveOutInput = {
  formKey: string;
  assetIds: readonly string[];
  /** Who takes the equipment. */
  employeeId: string | null;
  at: Date;
  /** A loan when a day back is given. */
  dueBack: Date | null;
  notes: string | null;
  stock: StockWrite | null;
  requestId: string | null;
};

export type GiveOutResult = { handoutId: string; assetNumbers: string[]; movements: { id: string; number: string }[]; request: IssuedRequest | null; replayed: boolean };

export async function giveOut(by: HandoutActor, input: GiveOutInput): Promise<GiveOutResult> {
  if (input.assetIds.length === 0 && !input.stock && !input.requestId) throw new InventoryRefusal("Add something to give out first.");
  if (input.assetIds.length > 50) throw new InventoryRefusal("Up to 50 pieces of equipment at a time.");
  if (input.assetIds.length > 0 && !by.assets) throw new InventoryRefusal(NO_ASSETS);
  if (input.assetIds.length > 0 && !input.employeeId) throw new InventoryRefusal("Choose the person who is taking the equipment.");

  try {
    return await prisma.$transaction(async (tx) => {
      const same = await replay(tx, by.organizationId, input.formKey);
      if (same) return same;
      const before = await standing(tx, by.organizationId, input.assetIds);
      const handout = await tx.assetHandout.create({
        data: { organizationId: by.organizationId, formKey: input.formKey, createdByUserId: by.userId, before },
        select: { id: true },
      });

      const assetNumbers: string[] = [];
      // One fixed order, so two tickets with the same equipment never wait on each other.
      for (const assetId of [...new Set(input.assetIds)].sort()) {
        const asset = await tx.asset.findFirst({ where: scopedAssetWhere(by.assets!, "assign", assetId, by.organizationId), select: { assetNumber: true, status: true } });
        if (!asset) throw new InventoryRefusal(NO_ASSETS);
        // The counter gives out what is on the shelf; moving it from one person to another stays on its page.
        if (asset.status !== "AVAILABLE") throw new InventoryRefusal(`${asset.assetNumber} is not available to give out. Take it back first.`);
        const given = await assignAssetCustody(
          {
            organizationId: by.organizationId,
            access: by.assets!,
            actorUserId: by.userId,
            assetId,
            assigneeKind: "employee",
            employeeId: input.employeeId,
            locationId: null,
            notes: input.notes,
            assignedAt: input.at,
            originalAssignedOn: null,
            originalAssignedPrecision: null,
            expectedReturnAt: input.dueBack,
            previousReturnedAt: null,
            assignmentType: input.dueBack ? "LOAN" : "ISSUE",
            handoutId: handout.id,
            audit: by.audit,
          },
          tx,
        );
        if (!given.ok) throw new InventoryRefusal(`${asset.assetNumber}: ${given.message}`);
        assetNumbers.push(given.assetNumber);
      }

      const movements: { id: string; number: string }[] = [];
      const request = input.requestId ? await issueRequestInTx(tx, { organizationId: by.organizationId, userId: by.userId, audit: by.audit }, { requestId: input.requestId }) : null;
      if (request) movements.push({ id: request.transactionId, number: request.number });
      if (input.stock) {
        const posted = await input.stock(tx);
        movements.push({ id: posted.transactionId, number: posted.number });
      }
      await tx.inventoryTransaction.updateMany({ where: { id: { in: movements.map((m) => m.id) } }, data: { handoutId: handout.id } });
      return { handoutId: handout.id, assetNumbers, movements, request, replayed: false };
    }, TX);
  } catch (error) {
    // Two sends of one ticket raced: the second reads what the first saved.
    if (isUniqueConstraintError(error)) {
      const same = await replay(prisma, by.organizationId, input.formKey);
      if (same) return same;
    }
    throw error;
  }
}

async function replay(db: Tx, organizationId: string, formKey: string): Promise<GiveOutResult | null> {
  const found = await db.assetHandout.findUnique({
    where: { organizationId_formKey: { organizationId, formKey } },
    select: { id: true, assignments: { select: { asset: { select: { assetNumber: true } } } }, transactions: { select: { id: true, number: true } } },
  });
  return found && { handoutId: found.id, assetNumbers: found.assignments.map((a) => a.asset.assetNumber), movements: found.transactions, request: null, replayed: true };
}

/** How the equipment, and what is paired with it, stands before it goes out. */
async function standing(tx: Tx, organizationId: string, assetIds: readonly string[]): Promise<Before[]> {
  if (assetIds.length === 0) return [];
  const rows = await tx.asset.findMany({
    where: { organizationId, OR: [{ id: { in: [...assetIds] } }, { parentAssetId: { in: [...assetIds] } }] },
    select: { id: true, status: true, setAsideForEmployeeId: true, setAsideAt: true, setAsideByUserId: true },
  });
  return rows.map((row) => ({
    assetId: row.id,
    status: row.status,
    setAsideForEmployeeId: row.setAsideForEmployeeId,
    setAsideAt: row.setAsideAt?.toISOString() ?? null,
    setAsideByUserId: row.setAsideByUserId,
  }));
}

export type UndoResult = { assets: { id: string; employeeId: string | null }[] };

/** Put a whole ticket back: the equipment on the shelf, the supplies in the store, the request open again. Who may is checked by the caller. */
export async function undoHandout(by: HandoutActor, handoutId: string): Promise<UndoResult> {
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "asset-handout", handoutId);
    const handout = await tx.assetHandout.findFirst({
      where: { id: handoutId, organizationId: by.organizationId },
      include: {
        assignments: { orderBy: { assetId: "asc" }, include: { asset: { select: { assetNumber: true, assignedEmployeeId: true, status: true, parentAssetId: true } } } },
        transactions: { select: { id: true, requestId: true, reversedBy: { select: { id: true } }, lines: { select: { itemId: true, quantity: true } } } },
      },
    });
    if (!handout) throw new InventoryRefusal("We couldn't find this ticket. Refresh the page.");
    if (handout.undoneAt) throw new InventoryRefusal("It was already undone.");
    if (handout.assignments.length > 0 && !by.assets) throw new InventoryRefusal("Your asset access does not cover this equipment. Nothing was undone.");

    const now = new Date();
    const before = new Map((handout.before as unknown as Before[]).map((row) => [row.assetId, row]));
    if (handout.assignments.length > 0) await noteAssetMove(tx, by.userId, "CUSTODY");
    for (const row of handout.assignments) await lockAdvisoryXact(tx, "asset-custody", row.assetId);
    for (const row of handout.assignments) {
      const [asset, open] = await Promise.all([
        tx.asset.findFirst({ where: scopedAssetWhere(by.assets!, "assign", row.assetId, by.organizationId), select: { status: true, assignedEmployeeId: true } }),
        tx.assetAssignment.findUnique({ where: { id: row.id }, select: { returnedAt: true } }),
      ]);
      if (!asset) throw new InventoryRefusal("Your asset access does not cover this equipment. Nothing was undone.");
      if (open?.returnedAt || asset.status !== "ASSIGNED" || asset.assignedEmployeeId !== row.employeeId) {
        throw new InventoryRefusal(`${row.asset.assetNumber} has been taken back or changed since. Nothing was undone.`);
      }
      const was = before.get(row.assetId);
      await tx.assetAssignment.update({
        where: { id: row.id },
        data: { returnedAt: now > row.assignedAt ? now : row.assignedAt, returnNotes: "Undone at the counter", returnedByUserId: by.userId },
      });
      await tx.asset.update({
        where: { id: row.assetId },
        data: {
          assignedEmployeeId: null,
          status: (was?.status ?? "AVAILABLE") as "AVAILABLE",
          setAsideForEmployeeId: was?.setAsideForEmployeeId ?? null,
          setAsideAt: was?.setAsideAt ? new Date(was.setAsideAt) : null,
          setAsideByUserId: was?.setAsideByUserId ?? null,
        },
      });
      await tx.auditEvent.create({
        data: {
          userId: by.userId,
          organizationId: by.organizationId,
          moduleKey: "assets",
          action: "ASSET_RETURNED",
          entityType: "Asset",
          entityId: row.assetId,
          description: `Undid giving out ${row.asset.assetNumber}.`,
          newValues: { handoutId, nextStatus: was?.status ?? "AVAILABLE" },
          ...by.audit,
        },
      });
    }

    for (const movement of handout.transactions) {
      if (movement.reversedBy) continue;
      await reverseStockInTx(tx, { organizationId: by.organizationId, actorUserId: by.userId, transactionId: movement.id, reason: "Undone at the counter", audit: by.audit });
      if (movement.requestId) await reopenRequest(tx, movement.requestId, movement.lines);
    }
    await tx.assetHandout.update({ where: { id: handout.id }, data: { undoneAt: now, undoneByUserId: by.userId } });
    return { assets: handout.assignments.map((row) => ({ id: row.assetId, employeeId: row.employeeId })) };
  }, TX);
}

/** What came back was not given out after all: the request waits for it again. */
async function reopenRequest(tx: Tx, requestId: string, lines: { itemId: string; quantity: Prisma.Decimal }[]) {
  await tx.$queryRaw`SELECT "id" FROM "inventory"."requests" WHERE "id" = ${requestId} FOR UPDATE`;
  const request = await tx.inventoryRequest.findUnique({ where: { id: requestId }, select: { status: true } });
  for (const line of lines) await tx.inventoryRequestLine.updateMany({ where: { requestId, itemId: line.itemId }, data: { issued: { decrement: line.quantity } } });
  // Closed by hand since: it stays closed.
  if (request?.status === "ISSUED") await tx.inventoryRequest.update({ where: { id: requestId }, data: { status: "APPROVED", closedAt: null, closedByUserId: null } });
}

export const TAKE_BACK_STATUSES = ["AVAILABLE", "AWAITING_CHECK", "IN_REPAIR"] as const;
export type TakeBackStatus = (typeof TAKE_BACK_STATUSES)[number];

export type TakeBackInput = { assets: readonly { id: string; status: TakeBackStatus }[]; at: Date; notes: string | null; /** Where the equipment goes; left out, it stays recorded where it was. */ toLocationId?: string | null; stock: StockWrite | null };
export type TakeBackResult = { assets: { id: string; assetNumber: string; employeeId: string | null; toCheck: boolean }[]; movement: PostStockResult | null };

/** Equipment and unused supplies back over the counter, together or not at all. */
export async function takeBack(by: HandoutActor, input: TakeBackInput): Promise<TakeBackResult> {
  if (input.assets.length === 0 && !input.stock) throw new InventoryRefusal("Add something to take back first.");
  if (input.assets.length > 50) throw new InventoryRefusal("Up to 50 pieces of equipment at a time.");
  if (input.assets.length > 0 && !by.assets) throw new InventoryRefusal("Your asset access does not cover taking back equipment. Nothing was recorded.");
  return prisma.$transaction(async (tx) => {
    const assets: TakeBackResult["assets"] = [];
    for (const row of [...input.assets].sort((a, b) => a.id.localeCompare(b.id))) {
      const toCheck = row.status === "AVAILABLE" && (await leaverEquipmentNeedsCheck(by.organizationId, row.id, tx));
      const back = await executeAssetReturn(
        { organizationId: by.organizationId, access: by.assets!, actorUserId: by.userId, assetId: row.id, returnedAt: input.at, nextStatus: toCheck ? "AWAITING_CHECK" : row.status, notes: input.notes, toLocationId: input.toLocationId, audit: by.audit },
        tx,
      );
      if (!back.ok) {
        const named = await tx.asset.findFirst({ where: scopedAssetWhere(by.assets!, "assign", row.id, by.organizationId), select: { assetNumber: true } });
        throw new InventoryRefusal(named ? `${named.assetNumber}: ${back.message}` : back.message);
      }
      assets.push({ id: row.id, assetNumber: back.assetNumber, employeeId: back.previousEmployeeId, toCheck });
    }
    return { assets, movement: input.stock ? await input.stock(tx) : null };
  }, TX);
}
