import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { leftOf, type OnOrder } from "@/src/modules/inventory/lib/on-order";
import { STANDING_RECEIPTS } from "@/src/modules/inventory/lib/order-receipt-where";
import { isWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";

const OPEN_RECORD = { deletedAt: null, issuanceStatus: { notIn: ["CANCELLED", "VOIDED"] } } satisfies Prisma.RegistryRecordWhereInput;

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

const sum = (rows: { quantity: Prisma.Decimal }[]) => rows.reduce((n, r) => n.add(r.quantity), new Prisma.Decimal(0)).toNumber();

/** What is coming for each stock item, or one item. */
export async function loadOnOrder(organizationId: string, itemId: string | null = null): Promise<Map<string, OnOrder>> {
  const lines = await prisma.registryRequisitionLine.findMany({
    where: {
      inventoryItemId: itemId ?? { not: null },
      closedAt: null,
      requisition: { organizationId, mode: "DIGITAL", status: { in: ["APPROVED", "SUBMITTED"] }, record: OPEN_RECORD },
    },
    select: {
      inventoryItemId: true,
      quantity: true,
      recordId: true,
      requisition: { select: { status: true, neededBy: true, record: { select: { referenceNumber: true } } } },
      receipts: { where: STANDING_RECEIPTS, select: { quantity: true } },
    },
    orderBy: [{ recordId: "asc" }, { lineNo: "asc" }],
  });
  const out = new Map<string, OnOrder>();
  for (const line of lines) {
    const left = leftOf({ ordered: line.quantity.toNumber(), arrived: sum(line.receipts), closed: false });
    if (left <= 0) continue;
    const approved = line.requisition.status === "APPROVED";
    const at = out.get(line.inventoryItemId!) ?? { approved: 0, waiting: 0, orders: [] };
    at[approved ? "approved" : "waiting"] += left;
    at.orders.push({ recordId: line.recordId, reference: line.requisition.record.referenceNumber ?? "Draft", left, approved, neededBy: iso(line.requisition.neededBy) });
    out.set(line.inventoryItemId!, at);
  }
  return out;
}

export type OpenOrderLine = {
  id: string;
  itemId: string | null;
  name: string;
  unit: { name: string; plural: string | null } | null;
  isEquipment: boolean;
  ordered: number;
  arrived: number;
  /** Of what arrived, entered on the register and waiting for a second person. */
  toCheck: number;
  closed: boolean;
  unitPrice: number;
};

export type OpenOrder = {
  recordId: string;
  reference: string;
  supplier: string | null;
  neededBy: string | null;
  approvedOn: string | null;
  requestedBy: string | null;
  lines: OpenOrderLine[];
};

/**
 * Approved orders with something still to come, the soonest needed first.
 * `within` limits supplies to the stock someone looks after; `equipment` adds
 * what goes on the asset register. One order when `recordId` is given, even a finished one.
 */
export async function listOpenOrders(
  organizationId: string,
  { within, equipment, recordId }: { within: Within; equipment: boolean; recordId?: string },
): Promise<OpenOrder[]> {
  const rows = await prisma.registryRequisition.findMany({
    where: {
      organizationId,
      mode: "DIGITAL",
      status: "APPROVED",
      record: OPEN_RECORD,
      ...(recordId ? { recordId } : {}),
      lines: { some: { OR: [{ inventoryItemId: { not: null } }, { isEquipment: true }] } },
    },
    select: {
      recordId: true,
      supplier: true,
      neededBy: true,
      decidedAt: true,
      requesterUserId: true,
      record: { select: { referenceNumber: true } },
      lines: {
        where: { OR: [{ inventoryItemId: { not: null } }, { isEquipment: true }] },
        orderBy: { lineNo: "asc" },
        select: {
          id: true,
          description: true,
          quantity: true,
          unitPrice: true,
          isEquipment: true,
          closedAt: true,
          inventoryItem: { select: { id: true, name: true, categoryId: true, baseUnit: { select: { name: true, plural: true } } } },
          receipts: { where: STANDING_RECEIPTS, select: { quantity: true, draft: { select: { status: true } } } },
        },
      },
    },
  });
  const people = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.requesterUserId).filter((id): id is string => id !== null))] } },
    select: { id: true, firstName: true, lastName: true },
  });
  const nameOf = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
  return rows
    .map((row) => ({
      recordId: row.recordId,
      reference: row.record.referenceNumber ?? "Draft",
      supplier: row.supplier,
      neededBy: iso(row.neededBy),
      approvedOn: iso(row.decidedAt),
      requestedBy: row.requesterUserId ? (nameOf.get(row.requesterUserId) ?? null) : null,
      lines: row.lines
        .filter((l) => (l.inventoryItem ? isWithin(within, l.inventoryItem.categoryId) : equipment))
        .map((l) => ({
          id: l.id,
          itemId: l.inventoryItem?.id ?? null,
          name: l.inventoryItem?.name ?? l.description,
          unit: l.inventoryItem?.baseUnit ?? null,
          isEquipment: l.isEquipment,
          ordered: l.quantity.toNumber(),
          arrived: sum(l.receipts),
          toCheck: sum(l.receipts.filter((r) => r.draft && r.draft.status !== "APPROVED")),
          closed: l.closedAt !== null,
          unitPrice: l.unitPrice.toNumber(),
        })),
    }))
    .filter((order) => (recordId ? order.lines.length > 0 : order.lines.some((l) => leftOf(l) > 0)))
    .sort((a, b) => (a.neededBy ?? "9999").localeCompare(b.neededBy ?? "9999") || (a.approvedOn ?? "").localeCompare(b.approvedOn ?? ""));
}

/** One equipment line, to fill in the form that enters it. Null when it can't be received. */
export async function getEquipmentLine(organizationId: string, lineId: string | undefined) {
  if (!lineId) return null;
  const line = await prisma.registryRequisitionLine.findFirst({
    where: { id: lineId, isEquipment: true, closedAt: null, requisition: { organizationId, status: "APPROVED", record: OPEN_RECORD } },
    select: {
      id: true,
      description: true,
      quantity: true,
      unitPrice: true,
      receipts: { where: STANDING_RECEIPTS, select: { quantity: true } },
      requisition: { select: { supplier: true, currency: true, record: { select: { referenceNumber: true } } } },
    },
  });
  if (!line) return null;
  return {
    id: line.id,
    name: line.description,
    left: leftOf({ ordered: line.quantity.toNumber(), arrived: sum(line.receipts), closed: false }),
    reference: line.requisition.record.referenceNumber ?? "",
    payload: {
      purchaseReference: line.requisition.record.referenceNumber ?? "",
      supplierName: line.requisition.supplier ?? "",
      currencyCode: line.requisition.currency,
      ...(line.unitPrice.gt(0) ? { purchaseCost: line.unitPrice.toFixed(2) } : {}),
    },
  };
}
