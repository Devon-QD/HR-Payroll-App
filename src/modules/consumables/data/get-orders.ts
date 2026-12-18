import "server-only";

import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { didSteps } from "@/src/lib/who-did-what";
import { listSuppliers } from "@/src/modules/consumables/data/get-consumables";
import { loadItemFacts } from "@/src/modules/consumables/data/stock-facts";
import { OPEN_ORDER_STATUSES, orderTotal, type OrderStatus } from "@/src/modules/consumables/lib/order-rules";

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export type ReorderLine = {
  key: string;
  itemId: string;
  itemName: string;
  colour: string | null;
  unit: string;
  partNumber: string | null;
  locationId: string;
  storeName: string;
  onHand: number;
  onOrder: number;
  low: number;
  reorderPoint: number;
  max: number;
  suggestedQty: number;
  unitsPerPurchase: number;
  purchaseUnit: string | null;
  supplierId: string | null;
  unitPrice: number | null;
  coverDays: number | null;
  status: string;
};

/** Everything at or below its reorder point (open orders counted), with a suggested amount. */
export async function getReorderList(organizationId: string) {
  const [{ items, stores }, suppliers, links] = await Promise.all([
    loadItemFacts(organizationId),
    listSuppliers(organizationId),
    prisma.consumableItemSupplier.findMany({
      where: { item: { organizationId }, supplier: { isActive: true } },
      select: { itemId: true, supplierId: true, price: true, isPreferred: true },
    }),
  ]);
  const lines: ReorderLine[] = [];
  for (const item of items) {
    if (item.vendorSupplied) continue;
    for (const s of item.stores) {
      if (!s.reorder || !s.levels) continue;
      lines.push({
        key: `${item.id}:${s.locationId}`,
        itemId: item.id,
        itemName: item.name,
        colour: item.colour,
        unit: item.unit,
        partNumber: item.partNumber,
        locationId: s.locationId,
        storeName: s.storeName,
        onHand: s.onHand,
        onOrder: s.onOrder,
        low: s.levels.lowLevel,
        reorderPoint: s.levels.reorderPoint,
        max: s.levels.maxLevel,
        suggestedQty: s.suggestedQty,
        unitsPerPurchase: item.unitsPerPurchase,
        purchaseUnit: item.purchaseUnit,
        supplierId: item.preferredSupplierId,
        unitPrice: item.preferredPrice ?? item.unitCost,
        coverDays: item.coverDays,
        status: s.status,
      });
    }
  }
  // Out first, then low, then the rest; soonest to run out first.
  const rank: Record<string, number> = { out: 0, low: 1, reorder: 2 };
  lines.sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || (a.coverDays ?? 9999) - (b.coverDays ?? 9999));
  const prices: Record<string, Record<string, number | null>> = {};
  for (const link of links) {
    prices[link.itemId] ??= {};
    prices[link.itemId][link.supplierId] = link.price === null ? null : Number(link.price);
  }
  return {
    lines,
    stores,
    suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, leadTimeDays: s.leadTimeDays })),
    /** itemId → supplierId → price, so changing the supplier changes the price. */
    prices,
    /** Other items, to add a line by hand. */
    others: items
      .filter((i) => !i.vendorSupplied)
      .map((i) => ({
        id: i.id,
        name: i.name,
        colour: i.colour,
        unit: i.unit,
        supplierId: i.preferredSupplierId,
        unitPrice: i.preferredPrice ?? i.unitCost,
        onHand: Object.fromEntries(i.stores.map((s) => [s.locationId, s.onHand])),
      })),
  };
}

export type ReorderData = Awaited<ReturnType<typeof getReorderList>>;

const ORDER_LIST_SELECT = {
  id: true,
  number: true,
  status: true,
  expectedOn: true,
  submittedAt: true,
  createdAt: true,
  requestedByUserId: true,
  supplier: { select: { id: true, name: true } },
  location: { select: { id: true, name: true } },
  lines: { select: { quantity: true, unitPrice: true } },
} as const;

export type OrderListRow = {
  id: string;
  number: string;
  status: OrderStatus;
  supplierName: string;
  storeName: string;
  lineCount: number;
  units: number;
  total: number;
  expectedOn: string | null;
  submittedAt: string | null;
  requestedBy: string | null;
  mine: boolean;
};

export async function listOrders(organizationId: string, viewerId: string, { open }: { open: boolean }) {
  const rows = await prisma.consumableOrder.findMany({
    where: { organizationId, status: open ? { in: [...OPEN_ORDER_STATUSES] } : { notIn: [...OPEN_ORDER_STATUSES] } },
    orderBy: open ? [{ expectedOn: "asc" }, { createdAt: "asc" }] : { createdAt: "desc" },
    take: open ? 200 : 100,
    select: ORDER_LIST_SELECT,
  });
  const names = await userNames(rows.map((r) => r.requestedByUserId));
  return rows.map(
    (r): OrderListRow => ({
      id: r.id,
      number: r.number,
      status: r.status as OrderStatus,
      supplierName: r.supplier.name,
      storeName: r.location.name,
      lineCount: r.lines.length,
      units: r.lines.reduce((n, l) => n + l.quantity, 0),
      total: orderTotal(r.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice === null ? null : Number(l.unitPrice) }))),
      expectedOn: dateOnly(r.expectedOn),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      requestedBy: names.get(r.requestedByUserId) ?? null,
      mine: r.requestedByUserId === viewerId,
    }),
  );
}

/** One order with its lines, what has arrived, and who did each step. */
export async function getOrder(organizationId: string, orderId: string) {
  const order = await prisma.consumableOrder.findFirst({
    where: { id: orderId, organizationId },
    include: {
      supplier: { select: { id: true, name: true, contactName: true, phone: true, email: true, leadTimeDays: true } },
      location: { select: { id: true, name: true } },
      lines: {
        orderBy: { createdAt: "asc" },
        include: {
          item: { select: { id: true, name: true, colour: true, unit: true, partNumber: true, tracksExpiry: true, suppliers: { select: { supplierId: true, supplierPartNumber: true } } } },
          movements: { where: { kind: "RECEIVE" }, select: { quantity: true, occurredAt: true, createdByUserId: true, reference: true } },
        },
      },
    },
  });
  if (!order) return null;
  const receipts = order.lines.flatMap((l) => l.movements);
  const names = await userNames([
    order.requestedByUserId,
    order.decidedByUserId,
    order.orderedByUserId,
    ...receipts.map((r) => r.createdByUserId),
  ]);
  const lastReceipt = receipts.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0] ?? null;
  const lines = order.lines.map((l) => {
    const received = l.movements.reduce((n, m) => n + m.quantity, 0);
    return {
      id: l.id,
      itemId: l.item.id,
      itemName: l.item.name,
      colour: l.item.colour,
      unit: l.item.unit,
      partNumber: l.item.suppliers.find((s) => s.supplierId === order.supplierId)?.supplierPartNumber ?? l.item.partNumber,
      tracksExpiry: l.item.tracksExpiry,
      quantity: l.quantity,
      unitPrice: l.unitPrice === null ? null : Number(l.unitPrice),
      received,
      outstanding: Math.max(0, l.quantity - received),
    };
  });
  const status = order.status as OrderStatus;
  return {
    id: order.id,
    number: order.number,
    status,
    note: order.note,
    decisionNote: order.decisionNote,
    expectedOn: dateOnly(order.expectedOn),
    requestedByUserId: order.requestedByUserId,
    supplier: order.supplier,
    store: order.location,
    lines,
    total: orderTotal(lines),
    steps: didSteps(names, [
      { action: "Asked for", userId: order.requestedByUserId, at: order.submittedAt ?? order.createdAt },
      {
        action: status === "REJECTED" ? "Not approved" : order.decidedByUserId ? "Approved" : "Approved automatically",
        userId: order.decidedByUserId,
        at: order.decidedAt,
      },
      { action: "Sent to supplier", userId: order.orderedByUserId, at: order.orderedAt },
      ...(lastReceipt ? [{ action: status === "RECEIVED" ? "Received" : "Part received", userId: lastReceipt.createdByUserId, at: lastReceipt.occurredAt }] : []),
    ]),
  };
}

export type OrderDetail = NonNullable<Awaited<ReturnType<typeof getOrder>>>;
