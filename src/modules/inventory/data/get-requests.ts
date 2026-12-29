import "server-only";

import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernedRequest, listGovernedTasks, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { getStockAccess, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { TRANSACTION_LABELS, type TransactionType } from "@/src/modules/inventory/lib/ledger-rules";
import { fromMilli, toMilli } from "@/src/modules/inventory/lib/quantity";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { itemsSummary, requestPersonName, type RequestStatus } from "@/src/modules/inventory/lib/requests";
import { isWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { INVENTORY_REQUEST } from "@/src/modules/inventory/services/request-subject";

/** Who is looking at stock requests, and what they may do. */
export type RequestViewer = {
  organizationId: string;
  capabilities: UserCapabilities;
  /** Inventory access when they also see stock (the page then sits in Inventory). */
  inventory: InventoryAccess | null;
  canAsk: boolean;
  /** inventory.issue: decides requests without a route, holds, issues and closes. */
  canIssue: boolean;
  /** The kinds of stock they may do that for; null = all. A request counts when everything on it is among them. */
  issues: Within;
  /** Sees other people's requests (inventory.view or inventory.issue). */
  seesAll: boolean;
  /** The kinds of stock whose requests they see; null = all. */
  sees: Within;
};

export async function requireRequestViewer(): Promise<RequestViewer> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const [enabled, organizationId, inventory] = await Promise.all([isFeatureEnabled("assets"), getSessionOrganizationId(), getStockAccess()]);
  if (!enabled || !organizationId) notFound();
  const canAsk = capabilities.can("inventory.request") && Boolean(capabilities.employeeId);
  // From their role, for all stock; or from a register, for the stock it looks after.
  const canIssue = capabilities.can("inventory.issue") || (inventory?.can("inventory.issue") ?? false);
  const issues = capabilities.can("inventory.issue") ? null : (inventory?.within("inventory.issue") ?? []);
  const sees = issues === null ? null : (inventory?.within("inventory.view") ?? []);
  const seesAll = canIssue || inventory !== null;
  // Approvers on a Workflow Studio route need no inventory permission: they reach a request from its task.
  return { organizationId, capabilities, inventory, canAsk, canIssue, issues, seesAll, sees };
}

/** Requests with nothing on them from outside these kinds of stock. */
const onlyWithin = (within: Within) => (within === null ? {} : { lines: { some: {}, every: { item: { categoryId: { in: [...within] } } } } });
const allWithin = (within: Within, lines: readonly { item: { categoryId: string } }[]) => within === null || (lines.length > 0 && lines.every((line) => isWithin(within, line.item.categoryId)));

/** May this person decide, hold, give out and close this request? Checked again by every action. */
export async function mayHandleRequest(v: RequestViewer, id: string): Promise<boolean> {
  if (!v.canIssue) return false;
  return (await prisma.inventoryRequest.count({ where: { id, organizationId: v.organizationId, ...onlyWithin(v.issues) } })) === 1;
}

const viewerOf = (v: RequestViewer) => ({ userId: v.capabilities.userId, organizationId: v.organizationId, permissions: v.capabilities.permissions });

/** Requests waiting on this person's Workflow Studio task. */
async function waitingOnMe(v: RequestViewer): Promise<string[]> {
  return (await listGovernedTasks(viewerOf(v), "mine")).filter((t) => t.subjectType === INVENTORY_REQUEST).map((t) => t.subjectId);
}

export type RequestRow = {
  id: string;
  number: string;
  forName: string;
  items: string;
  status: RequestStatus;
  createdAt: Date;
  neededBy: Date | null;
  governed: boolean;
  mine: boolean;
  waitingOnMe: boolean;
  /** Theirs to give out once approved. */
  handles: boolean;
  employeeId: string;
};

export async function listRequests(v: RequestViewer): Promise<RequestRow[]> {
  const mineWhere = [{ requestedByUserId: v.capabilities.userId }, ...(v.capabilities.employeeId ? [{ employeeId: v.capabilities.employeeId }] : [])];
  const tasks = await waitingOnMe(v);
  const rows = await prisma.inventoryRequest.findMany({
    where: { organizationId: v.organizationId, ...(v.seesAll && v.sees === null ? {} : { OR: [...mineWhere, { id: { in: tasks } }, ...(v.seesAll ? [onlyWithin(v.sees)] : [])] }) },
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true, number: true, status: true, createdAt: true, neededBy: true, governed: true, requestedByUserId: true, employeeId: true,
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { quantity: true, item: { select: { name: true, categoryId: true } } } },
    },
  });
  const waiting = new Set(tasks);
  return rows.map((r) => ({ r, handles: v.canIssue && allWithin(v.issues, r.lines) })).map(({ r, handles }) => ({
    id: r.id,
    handles,
    number: r.number,
    forName: requestPersonName(r.employee),
    employeeId: r.employeeId,
    items: itemsSummary(r.lines),
    status: r.status as RequestStatus,
    createdAt: r.createdAt,
    neededBy: r.neededBy,
    governed: r.governed,
    mine: r.requestedByUserId === v.capabilities.userId || r.employeeId === v.capabilities.employeeId,
    waitingOnMe: waiting.has(r.id) || (!r.governed && r.status === "PENDING" && handles && r.requestedByUserId !== v.capabilities.userId),
  }));
}

export type RequestDetail = NonNullable<Awaited<ReturnType<typeof getRequestDetail>>>;

export async function getRequestDetail(v: RequestViewer, id: string) {
  const r = await prisma.inventoryRequest.findFirst({
    where: { id, organizationId: v.organizationId },
    include: {
      employee: { select: { id: true, firstName: true, lastName: true, preferredName: true } },
      location: { select: { name: true } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          item: { select: { id: true, name: true, sku: true, categoryId: true, baseUnit: { select: { name: true, plural: true } } } },
          reservations: { include: { location: { select: { name: true } } } },
        },
      },
      transactions: { orderBy: { createdAt: "asc" }, select: { id: true, number: true, type: true, occurredAt: true } },
    },
  });
  if (!r) return null;
  const mine = r.requestedByUserId === v.capabilities.userId || r.employeeId === v.capabilities.employeeId;
  const tasks = await waitingOnMe(v);
  const sees = v.seesAll && allWithin(v.sees, r.lines);
  const handles = v.canIssue && allWithin(v.issues, r.lines);
  const hadTask = r.governed && !mine && !sees
    ? (await prisma.workflowDecision.count({ where: { actorUserId: v.capabilities.userId, instance: { organizationId: v.organizationId, subjectType: INVENTORY_REQUEST, subjectId: id } } })) > 0
    : false;
  if (!mine && !sees && !tasks.includes(id) && !hadTask) return null;

  const itemIds = r.lines.map((l) => l.itemId);
  const [balances, requester, decider, workflow] = await Promise.all([
    prisma.inventoryBalance.groupBy({ by: ["itemId"], where: { organizationId: v.organizationId, itemId: { in: itemIds } }, _sum: { onHand: true, reserved: true } }),
    prisma.user.findUnique({ where: { id: r.requestedByUserId }, select: { firstName: true, lastName: true } }),
    r.decidedByUserId ? prisma.user.findUnique({ where: { id: r.decidedByUserId }, select: { firstName: true, lastName: true } }) : Promise.resolve(null),
    r.governed ? getGovernedRequest(viewerOf(v), INVENTORY_REQUEST, id, handles && !mine) : Promise.resolve<GovernedRequest | null>(null),
  ]);
  const available = new Map(balances.map((b) => [b.itemId, (toMilli(b._sum.onHand) ?? 0) - (toMilli(b._sum.reserved) ?? 0)]));
  const lines = r.lines.map((l) => {
    const unit = { name: l.item.baseUnit.name, plural: l.item.baseUnit.plural };
    const asked = toMilli(l.quantity) ?? 0;
    const issued = toMilli(l.issued) ?? 0;
    const held = l.reservations.reduce((s, h) => s + (toMilli(h.quantity) ?? 0), 0);
    return {
      id: l.id,
      itemId: l.itemId,
      name: l.item.name,
      sku: l.item.sku,
      asked: quantityLabel(asked / 1000, unit),
      issued: issued > 0 ? quantityLabel(issued / 1000, unit) : null,
      held: held > 0 ? quantityLabel(held / 1000, unit) : null,
      heldAt: l.reservations.filter((h) => (toMilli(h.quantity) ?? 0) > 0).map((h) => h.location.name),
      waiting: Math.max(0, asked - issued - held),
      waitingLabel: quantityLabel(Math.max(0, asked - issued - held) / 1000, unit),
      availableNow: quantityLabel(Math.max(0, available.get(l.itemId) ?? 0) / 1000, unit),
      note: l.note,
    };
  });
  const status = r.status as RequestStatus;
  const open = status === "PENDING" || status === "APPROVED";
  const anyIssued = r.lines.some((l) => (toMilli(l.issued) ?? 0) > 0);
  return {
    id: r.id,
    number: r.number,
    status,
    governed: r.governed,
    forName: requestPersonName(r.employee),
    employeeId: r.employee.id,
    requestedBy: requester ? `${requester.firstName} ${requester.lastName}` : null,
    decidedBy: decider ? `${decider.firstName} ${decider.lastName}` : null,
    decidedAt: r.decidedAt,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt,
    neededBy: r.neededBy,
    reason: r.reason,
    from: r.location?.name ?? null,
    lines,
    movements: r.transactions.map((t) => ({ id: t.id, number: t.number, label: TRANSACTION_LABELS[t.type as TransactionType] ?? t.type, at: t.occurredAt })),
    workflow,
    may: {
      decide: !r.governed && status === "PENDING" && handles && r.requestedByUserId !== v.capabilities.userId,
      issue: status === "APPROVED" && handles,
      hold: status === "APPROVED" && handles && lines.some((l) => l.waiting > 0),
      withdraw: open && mine && !anyIssued,
      close: status === "APPROVED" && handles,
    },
  };
}

/** Active items someone may ask for, with what is available now (for the ask form). */
export async function listRequestableItems(organizationId: string) {
  const [items, balances, places] = await Promise.all([
    prisma.inventoryItem.findMany({ where: { organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, sku: true, baseUnit: { select: { name: true, plural: true } } } }),
    prisma.inventoryBalance.groupBy({ by: ["itemId"], where: { organizationId }, _sum: { onHand: true, reserved: true } }),
    prisma.inventoryLocationSetting.findMany({ where: { organizationId, holdsStock: true }, select: { locationId: true, location: { select: { name: true } } }, orderBy: { location: { name: "asc" } } }),
  ]);
  const available = new Map(balances.map((b) => [b.itemId, (toMilli(b._sum.onHand) ?? 0) - (toMilli(b._sum.reserved) ?? 0)]));
  return {
    items: items.map((i) => ({ id: i.id, label: `${i.name} (${i.sku})`, unit: i.baseUnit.plural ?? i.baseUnit.name, available: fromMilli(Math.max(0, available.get(i.id) ?? 0)) })),
    places: places.map((p) => ({ id: p.locationId, label: p.location.name })),
  };
}
