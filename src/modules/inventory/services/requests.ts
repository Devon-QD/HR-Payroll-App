import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { chooseWorkflow, loadPublished } from "@/src/modules/governance/services/templates";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { formatNumber } from "@/src/modules/inventory/lib/ledger-rules";
import { fromMilli, toMilli, type Milli } from "@/src/modules/inventory/lib/quantity";
import { planReservation, settledStatus, STOCK_REQUEST_TYPE, stillToHold } from "@/src/modules/inventory/lib/requests";
import { INVENTORY_REQUEST } from "@/src/modules/inventory/services/request-subject";
import { InventoryRefusal, postStockInTx, type StockLineInput } from "@/src/modules/inventory/services/stock-engine";
import { loadStockManagers } from "@/src/modules/inventory/data/stock-audience";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";

/**
 * Stock requests: ask, decide (Workflow Studio route, or whoever issues
 * stock), hold stock back, issue, withdraw or close. Every change of stock
 * is a movement through the stock engine, linked to the request.
 */

type Tx = Prisma.TransactionClient;
export type RequestActor = { organizationId: string; userId: string; audit?: AuditRequestMetadata };
export type RequestResult<T = unknown> = ({ ok: true; message: string } & T) | { ok: false; message: string };
const refuse = (message: string) => ({ ok: false as const, message });
const TX = { maxWait: 10_000, timeout: 30_000 };

async function audit(tx: Tx, actor: RequestActor, id: string, action: string, description: string, newValues?: Record<string, unknown>) {
  await recordAuditEvent(tx, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType: INVENTORY_REQUEST,
    entityId: id,
    description,
    newValues: newValues as Prisma.InputJsonValue | undefined,
    ...(actor.audit ?? {}),
  });
}

async function nextRequestNumber(tx: Tx, organizationId: string): Promise<string> {
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric" }).format(new Date()));
  const [row] = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "inventory"."sequences" ("organizationId", "kind", "year", "lastValue")
    VALUES (${organizationId}, 'REQ', ${year}, 1)
    ON CONFLICT ("organizationId", "kind", "year") DO UPDATE SET "lastValue" = "inventory"."sequences"."lastValue" + 1
    RETURNING "lastValue"`;
  return formatNumber("REQ", year, row.lastValue);
}

/** The request, locked for this transaction. */
async function lockRequest(tx: Tx, organizationId: string, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "inventory"."requests" WHERE "id" = ${id} FOR UPDATE`;
  const request = await tx.inventoryRequest.findFirst({
    where: { id, organizationId },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { reservations: true, item: { select: { id: true, name: true, baseUnitId: true, status: true } } } } },
  });
  if (!request) throw new InventoryRefusal("We couldn't find this stock request. It may have been deleted — refresh the page.");
  return request;
}
type LockedRequest = Awaited<ReturnType<typeof lockRequest>>;

const milli = (d: Prisma.Decimal | null | undefined): Milli => toMilli(d) ?? 0;
/** After an undo the same amounts go out again: a new movement, not a repeat of the undone one. */
async function undoneMark(tx: Tx, requestId: string): Promise<string> {
  const undone = await tx.inventoryTransaction.count({ where: { requestId, reversedBy: { isNot: null } } });
  return undone > 0 ? `:undone${undone}` : "";
}
const heldOn = (line: LockedRequest["lines"][number]) => line.reservations.reduce((s, r) => s + milli(r.quantity), 0);

async function linkMovement(tx: Tx, transactionId: string, requestId: string) {
  await tx.inventoryTransaction.update({ where: { id: transactionId }, data: { requestId } });
}

/** Bell and email to the given people (never fails the action). */
async function tell(organizationId: string, userIds: (string | null | undefined)[], input: { title: string; message: string; requestId: string }) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return;
  const users = await prisma.user.findMany({ where: { id: { in: ids }, organizationId, isActive: true }, select: { id: true, email: true, firstName: true, lastName: true } });
  if (users.length === 0) return;
  await createSystemNotification({
    title: input.title,
    message: input.message,
    moduleKey: "assets",
    actionUrl: `/assets/inventory/requests/${input.requestId}`,
    relatedType: INVENTORY_REQUEST,
    relatedId: input.requestId,
    recipients: users.map((u) => ({ userId: u.id, email: u.email, name: `${u.firstName} ${u.lastName}`.trim() })),
    email: { subject: input.title, textBody: input.message, actionLabel: "Open the request" },
  }).catch(() => undefined);
}

// ─── Ask ─────────────────────────────────────────────────────────────────────

export type NewRequestLine = { itemId: string; quantity: Milli; note?: string | null };

export async function createRequest(
  actor: RequestActor,
  input: { employeeId: string; lines: NewRequestLine[]; locationId?: string | null; neededBy?: Date | null; reason?: string | null; now?: Date },
): Promise<RequestResult<{ requestId: string; number: string }>> {
  const now = input.now ?? new Date();
  const lines = input.lines.filter((l) => l.itemId && l.quantity > 0);
  if (lines.length === 0) return refuse("Add at least one item and how many.");
  if (lines.length > 50) return refuse("Up to 50 items in one request.");
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) return refuse("Each item once: change the quantity instead.");
  const [employee, items] = await Promise.all([
    prisma.employee.findFirst({ where: { id: input.employeeId, organizationId: actor.organizationId, deletedAt: null, isArchived: false }, select: { id: true } }),
    prisma.inventoryItem.findMany({ where: { id: { in: lines.map((l) => l.itemId) }, organizationId: actor.organizationId, status: "ACTIVE" }, select: { id: true, categoryId: true } }),
  ]);
  if (!employee) return refuse("Your employee record could not be found. Ask HR to link your login to it.");
  if (items.length !== lines.length) return refuse("One of the items is no longer in stock lists. Refresh and choose again.");
  if (input.locationId) {
    const place = await prisma.inventoryLocationSetting.findFirst({ where: { organizationId: actor.organizationId, locationId: input.locationId, holdsStock: true }, select: { locationId: true } });
    if (!place) return refuse("Choose a place that holds stock, or leave it to anywhere.");
  }

  // A Workflow Studio route when the organisation set one; otherwise whoever issues stock decides.
  let definitionId: string | null = null;
  if (await isGovernanceLive(actor.organizationId)) {
    const [org, published] = await Promise.all([loadOrgSnapshot(actor.organizationId), loadPublished(actor.organizationId)]);
    const chosen = chooseWorkflow(org, published, input.employeeId, STOCK_REQUEST_TYPE, now);
    if (chosen.status === "CONFLICT") return refuse(`${chosen.message} Ask an administrator to fix it in Workflow Studio.`);
    if (chosen.status === "FOUND") definitionId = chosen.definitionId;
  }

  let created: { id: string; number: string };
  try {
    created = await prisma.$transaction(async (tx) => {
      const number = await nextRequestNumber(tx, actor.organizationId);
      const row = await tx.inventoryRequest.create({
        data: {
          organizationId: actor.organizationId,
          number,
          employeeId: input.employeeId,
          requestedByUserId: actor.userId,
          locationId: input.locationId || null,
          neededBy: input.neededBy ?? null,
          reason: input.reason?.trim() || null,
          governed: definitionId !== null,
          createdAt: now,
          lines: { create: lines.map((l, i) => ({ lineNo: i + 1, itemId: l.itemId, quantity: new Prisma.Decimal(fromMilli(l.quantity)), note: l.note?.trim() || null })) },
        },
        select: { id: true, number: true },
      });
      await audit(tx, actor, row.id, "CREATE", `Asked for stock (${number}).`, { lines: lines.map((l) => ({ itemId: l.itemId, quantity: fromMilli(l.quantity) })) });
      if (definitionId) await startWorkflow(tx, { subjectType: INVENTORY_REQUEST, subjectId: row.id, definitionId, startedByUserId: actor.userId, now });
      return row;
    }, TX);
  } catch (error) {
    if (error instanceof WorkflowRefusal || error instanceof InventoryRefusal) return refuse(error.message);
    throw error;
  }

  if (definitionId) {
    await deliverSoon(actor.organizationId);
    // A route that approves at once (for example, notify only) holds the stock now.
    const after = await prisma.inventoryRequest.findUnique({ where: { id: created.id }, select: { status: true } });
    if (after?.status === "APPROVED") await reserveForRequest(actor, created.id);
  } else {
    const [officers, managers] = await Promise.all([resolveRecipientsByPermissions(actor.organizationId, ["inventory.issue"]), loadStockManagers(actor.organizationId)]);
    await tell(actor.organizationId, [...officers.map((o) => o.userId), ...managers(items.map((item) => item.categoryId)).map((m) => m.id)].filter((id) => id !== actor.userId), {
      title: `Stock request ${created.number}`,
      message: "Someone asked for stock. Approve it or decline it.",
      requestId: created.id,
    });
  }
  return { ok: true, message: `Sent as ${created.number}.`, requestId: created.id, number: created.number };
}

// ─── Decide (no Workflow Studio route) ───────────────────────────────────────

export async function decideRequest(actor: RequestActor, input: { requestId: string; approve: boolean; note?: string | null; now?: Date }): Promise<RequestResult> {
  const now = input.now ?? new Date();
  const note = input.note?.trim() || null;
  if (!input.approve && !note) return refuse("Say why it is declined.");
  let number = "";
  let tellUserId: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      const r = await lockRequest(tx, actor.organizationId, input.requestId);
      if (r.governed) throw new InventoryRefusal("This request follows its Workflow Studio route: decide it from its approval steps.");
      if (r.status !== "PENDING") throw new InventoryRefusal("It is no longer waiting for a decision.");
      if (r.requestedByUserId === actor.userId) throw new InventoryRefusal("Someone else has to decide your own request.");
      const status = input.approve ? "APPROVED" : "REJECTED";
      await tx.inventoryRequest.update({
        where: { id: r.id },
        data: { status, decidedAt: now, decidedByUserId: actor.userId, decisionNote: note, ...(input.approve ? {} : { closedAt: now, closedByUserId: actor.userId }) },
      });
      await audit(tx, actor, r.id, input.approve ? "APPROVE" : "REJECT", `${input.approve ? "Approved" : "Declined"} stock request ${r.number}.`, { note });
      number = r.number;
      tellUserId = r.requestedByUserId;
    }, TX);
  } catch (error) {
    if (error instanceof InventoryRefusal) return refuse(error.message);
    throw error;
  }
  if (input.approve) {
    const held = await reserveForRequest(actor, input.requestId);
    await tell(actor.organizationId, [tellUserId], { title: "Stock request approved", message: `Your stock request ${number} is approved. You'll be told when it is ready.`, requestId: input.requestId });
    return { ok: true, message: held.ok ? `Approved. ${held.message}` : `Approved, but nothing could be held back yet: ${held.message}` };
  }
  await tell(actor.organizationId, [tellUserId], { title: "Stock request not approved", message: `Your stock request ${number} was not approved. Reason: ${note}`, requestId: input.requestId });
  return { ok: true, message: "Declined." };
}

// ─── Hold stock back ─────────────────────────────────────────────────────────

/**
 * Hold back what is available for an approved request, up to what is still
 * needed. Safe to run again: it only tops up. Refused movements (the shelf
 * emptied meanwhile) leave the request approved, waiting for stock.
 */
export async function reserveForRequest(actor: RequestActor, requestId: string): Promise<RequestResult<{ short: number }>> {
  try {
    const result = await prisma.$transaction((tx) => reserveInTx(tx, actor, requestId), TX);
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof InventoryRefusal) return refuse(error.message);
    throw error;
  }
}

async function reserveInTx(tx: Tx, actor: RequestActor, requestId: string): Promise<{ message: string; short: number }> {
  const r = await lockRequest(tx, actor.organizationId, requestId);
  if (r.status !== "APPROVED") throw new InventoryRefusal("Only an approved request holds stock.");
  const wanted = r.lines.map((line) => ({ line, need: stillToHold({ quantity: milli(line.quantity), issued: milli(line.issued), held: heldOn(line) }) })).filter((w) => w.need > 0);
  if (wanted.length === 0) return { message: "Everything still to give out is held.", short: 0 };

  const balances = await tx.inventoryBalance.findMany({
    where: { organizationId: actor.organizationId, itemId: { in: wanted.map((w) => w.line.itemId) } },
    select: { itemId: true, locationId: true, batchId: true, onHand: true, reserved: true, location: { select: { name: true } }, batch: { select: { expiresOn: true } } },
  });
  const lines: (StockLineInput & { requestLineId: string })[] = [];
  let short = 0;
  for (const { line, need } of wanted) {
    const options = balances
      .filter((b) => b.itemId === line.itemId)
      .map((b) => ({ locationId: b.locationId, batchId: b.batchId, available: milli(b.onHand) - milli(b.reserved), expiresOn: b.batch?.expiresOn?.toISOString().slice(0, 10) ?? null, locationName: b.location.name }));
    const plan = planReservation(need, options, r.locationId);
    const planned = plan.reduce((s, p) => s + p.quantity, 0);
    if (planned < need) short += 1;
    for (const p of plan) lines.push({ requestLineId: line.id, itemId: line.itemId, batchId: p.batchId, fromLocationId: p.locationId, enteredQuantity: p.quantity, enteredUnitId: line.item.baseUnitId });
  }
  if (lines.length === 0) return { message: "Nothing is available to hold back yet: it waits for stock.", short };

  const heldBefore = r.lines.reduce((s, l) => s + heldOn(l) + milli(l.issued), 0);
  const posted = await postStockInTx(tx, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    type: "RESERVE",
    lines: lines.map(({ requestLineId: _unused, ...l }) => (void _unused, l)),
    idempotencyKey: `request:${r.id}:reserve:${heldBefore}${await undoneMark(tx, r.id)}`,
    reason: `Held for stock request ${r.number}`,
    reference: r.number,
    audit: actor.audit,
  });
  if (!posted.replayed) {
    await linkMovement(tx, posted.transactionId, r.id);
    for (const l of lines) {
      const existing = await tx.inventoryReservation.findFirst({ where: { requestLineId: l.requestLineId, locationId: l.fromLocationId!, batchId: l.batchId ?? null } });
      if (existing) await tx.inventoryReservation.update({ where: { id: existing.id }, data: { quantity: { increment: new Prisma.Decimal(fromMilli(l.enteredQuantity)) } } });
      else await tx.inventoryReservation.create({ data: { requestLineId: l.requestLineId, locationId: l.fromLocationId!, batchId: l.batchId ?? null, quantity: new Prisma.Decimal(fromMilli(l.enteredQuantity)) } });
    }
    await audit(tx, actor, r.id, "UPDATE", `Held stock for ${r.number} (${posted.number}).`);
  }
  return { message: short > 0 ? `Held what is available (${posted.number}); ${short === 1 ? "one item waits" : `${short} items wait`} for more stock.` : `Stock is held (${posted.number}).`, short };
}

// ─── Issue ───────────────────────────────────────────────────────────────────

export type IssuedRequest = { number: string; transactionId: string; status: string; requestNumber: string; tellUserId: string };

/** Give out what is held for the request inside a caller's transaction. Tell the person afterwards with `tellIssued`. */
export async function issueRequestInTx(tx: Tx, actor: RequestActor, input: { requestId: string; now?: Date }): Promise<IssuedRequest> {
  const before = await lockRequest(tx, actor.organizationId, input.requestId);
  if (before.status !== "APPROVED") throw new InventoryRefusal(before.status === "PENDING" ? "It is still waiting for approval." : "It is no longer open.");
  await reserveInTx(tx, actor, input.requestId);
  const r = await lockRequest(tx, actor.organizationId, input.requestId);
  const pieces = r.lines.flatMap((line) => line.reservations.filter((h) => milli(h.quantity) > 0).map((h) => ({ line, h, quantity: milli(h.quantity) })));
  if (pieces.length === 0) throw new InventoryRefusal("Nothing is in stock for it yet. Receive stock first, or close what is left.");
  // The person's department goes on the issue, as Issue stock records it (v0.233.0).
  const person = await tx.employee.findUnique({ where: { id: r.employeeId }, select: { departmentId: true } });
  const posted = await postStockInTx(tx, {
    organizationId: actor.organizationId,
    actorUserId: actor.userId,
    type: "ISSUE",
    occurredAt: input.now,
    lines: pieces.map(({ line, h, quantity }) => ({ itemId: line.itemId, batchId: h.batchId, fromLocationId: h.locationId, enteredQuantity: quantity, enteredUnitId: line.item.baseUnitId, fromReserved: quantity })),
    recipient: { type: "EMPLOYEE", employeeId: r.employeeId, departmentId: person?.departmentId ?? null },
    idempotencyKey: `request:${r.id}:issue:${r.lines.reduce((s, l) => s + milli(l.issued), 0)}${await undoneMark(tx, r.id)}`,
    reason: `Stock request ${r.number}`,
    reference: r.number,
    audit: actor.audit,
  });
  await linkMovement(tx, posted.transactionId, r.id);
  for (const { h } of pieces) await tx.inventoryReservation.update({ where: { id: h.id }, data: { quantity: new Prisma.Decimal(0) } });
  const issuedNow = new Map<string, Milli>();
  for (const p of pieces) issuedNow.set(p.line.id, (issuedNow.get(p.line.id) ?? 0) + p.quantity);
  const after = r.lines.map((l) => ({ id: l.id, quantity: milli(l.quantity), issued: milli(l.issued) + (issuedNow.get(l.id) ?? 0) }));
  for (const l of after) if (issuedNow.has(l.id)) await tx.inventoryRequestLine.update({ where: { id: l.id }, data: { issued: new Prisma.Decimal(fromMilli(l.issued)) } });
  const status = settledStatus(after);
  await tx.inventoryRequest.update({ where: { id: r.id }, data: { status, ...(status === "ISSUED" ? { closedAt: new Date(), closedByUserId: actor.userId } : {}) } });
  await audit(tx, actor, r.id, "UPDATE", `Issued stock for ${r.number} (${posted.number}).`);
  return { number: posted.number, transactionId: posted.transactionId, status, requestNumber: r.number, tellUserId: r.requestedByUserId };
}

export async function tellIssued(actor: RequestActor, requestId: string, out: IssuedRequest): Promise<void> {
  await tell(actor.organizationId, [out.tellUserId], {
    title: out.status === "ISSUED" ? "Your stock is ready" : "Part of your stock is ready",
    message: `Stock request ${out.requestNumber}: ${out.status === "ISSUED" ? "everything was" : "what was in stock was"} given out (${out.number}).`,
    requestId,
  });
}

/** Give out everything held for the request (topping up first), to the person it is for. */
export async function issueRequest(actor: RequestActor, input: { requestId: string; now?: Date }): Promise<RequestResult<{ number: string }>> {
  let out: IssuedRequest;
  try {
    out = await prisma.$transaction((tx) => issueRequestInTx(tx, actor, input), TX);
  } catch (error) {
    if (error instanceof InventoryRefusal) return refuse(error.message);
    throw error;
  }
  await tellIssued(actor, input.requestId, out);
  return { ok: true, message: out.status === "ISSUED" ? `Issued (${out.number}).` : `Issued what was in stock (${out.number}); the rest waits.`, number: out.number };
}

// ─── Withdraw or close ───────────────────────────────────────────────────────

/**
 * The person who asked withdraws it (nothing given out yet), or whoever issues
 * stock closes what is left. Stock still held goes back on the shelf.
 */
export async function closeRequest(actor: RequestActor, input: { requestId: string; mode: "withdraw" | "close"; note?: string | null; now?: Date }): Promise<RequestResult> {
  const now = input.now ?? new Date();
  const note = input.note?.trim() || null;
  if (input.mode === "close" && !note) return refuse("Say why the rest is closed.");
  let tellUserId: string | null = null;
  let number = "";
  try {
    await prisma.$transaction(async (tx) => {
      const r = await lockRequest(tx, actor.organizationId, input.requestId);
      if (r.status !== "PENDING" && r.status !== "APPROVED") throw new InventoryRefusal("It is no longer open.");
      const issuedAny = r.lines.some((l) => milli(l.issued) > 0);
      if (input.mode === "withdraw" && issuedAny) throw new InventoryRefusal("Part of it was given out already. Ask the stock officer to close the rest.");
      if (r.governed && r.status === "PENDING") {
        await cancelWorkflow(tx, { subjectType: INVENTORY_REQUEST, subjectId: r.id, actorUserId: actor.userId, comment: note, now });
      }
      const held = r.lines.flatMap((line) => line.reservations.filter((h) => milli(h.quantity) > 0).map((h) => ({ line, h })));
      if (held.length > 0) {
        const posted = await postStockInTx(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          type: "RELEASE",
          lines: held.map(({ line, h }) => ({ itemId: line.itemId, batchId: h.batchId, fromLocationId: h.locationId, enteredQuantity: milli(h.quantity), enteredUnitId: line.item.baseUnitId })),
          idempotencyKey: `request:${r.id}:release`,
          reason: `Released from stock request ${r.number}`,
          reference: r.number,
          audit: actor.audit,
        });
        await linkMovement(tx, posted.transactionId, r.id);
        for (const { h } of held) await tx.inventoryReservation.update({ where: { id: h.id }, data: { quantity: new Prisma.Decimal(0) } });
      }
      const status = input.mode === "withdraw" ? "CANCELLED" : "CLOSED";
      const changed = await tx.inventoryRequest.updateMany({ where: { id: r.id, status: { in: ["PENDING", "APPROVED"] } }, data: { status, closedAt: now, closedByUserId: actor.userId, ...(note ? { decisionNote: note } : {}) } });
      if (changed.count !== 1) throw new InventoryRefusal("It changed meanwhile. Refresh and try again.");
      await audit(tx, actor, r.id, "CANCEL", `${input.mode === "withdraw" ? "Withdrew" : "Closed"} stock request ${r.number}.`, { note });
      tellUserId = r.requestedByUserId === actor.userId ? null : r.requestedByUserId;
      number = r.number;
    }, TX);
  } catch (error) {
    if (error instanceof InventoryRefusal || error instanceof WorkflowRefusal) return refuse(error.message);
    throw error;
  }
  await deliverSoon(actor.organizationId);
  if (tellUserId) await tell(actor.organizationId, [tellUserId], { title: "Stock request closed", message: `Stock request ${number} was closed.${note ? ` Reason: ${note}` : ""}`, requestId: input.requestId });
  return { ok: true, message: input.mode === "withdraw" ? "Withdrawn." : "Closed. Anything held is back on the shelf." };
}
