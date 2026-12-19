/**
 * Stock requests on the governance engine (Workflow Studio). The engine
 * decides; this only records the outcome on the request. Holding stock back
 * happens after the decision, in its own transaction (reserveForRequest), so
 * a shelf that emptied meanwhile never undoes an approval.
 */
import { STOCK_REQUEST_TYPE } from "@/src/modules/inventory/lib/requests";
import type { Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";

export const INVENTORY_REQUEST = "InventoryRequest";

const find = (tx: Tx, id: string) =>
  tx.inventoryRequest.findUnique({
    where: { id },
    include: {
      employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } },
      lines: { select: { quantity: true, item: { select: { name: true } } }, orderBy: { lineNo: "asc" } },
    },
  });

function itemsLine(lines: { quantity: { toString(): string }; item: { name: string } }[]): string {
  const first = lines.slice(0, 2).map((l) => `${Number(l.quantity.toString()).toLocaleString("en-TT")} × ${l.item.name}`);
  return lines.length > 2 ? `${first.join(", ")} and ${lines.length - 2} more` : first.join(", ");
}

export const inventoryRequestSubject: WorkflowSubject = {
  subjectType: INVENTORY_REQUEST,
  manageCapability: "inventory.issue",

  async load(tx, id) {
    const r = await find(tx, id);
    if (!r) return null;
    return {
      organizationId: r.organizationId,
      requestType: STOCK_REQUEST_TYPE,
      subjectEmployeeId: r.employeeId,
      positionId: null,
      days: null,
      amount: null,
      facts: {},
      label: `Stock request ${r.number}`,
      detail: itemsLine(r.lines),
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
      employeeUserId: r.employee.user?.id ?? null,
      actionUrl: `/assets/inventory/requests/${r.id}`,
      moduleKey: "assets",
      open: r.status === "PENDING",
    };
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const r = await find(tx, id);
    if (!r) throw new Error("This stock request no longer exists.");
    const approved = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    const status = approved ? "APPROVED" : outcome;
    const closing = status === "REJECTED" || status === "RETURNED" || status === "CANCELLED";
    const done = await tx.inventoryRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status, decidedAt: now, decidedByUserId: actorUserId, decisionNote: comment, ...(closing ? { closedAt: now, closedByUserId: actorUserId } : {}) },
    });
    if (done.count !== 1) throw new Error("This stock request is no longer waiting.");
    await tx.auditEvent.create({
      data: { userId: actorUserId ?? r.requestedByUserId, organizationId: r.organizationId, moduleKey: "assets", action: "UPDATE", entityType: INVENTORY_REQUEST, entityId: id, description: `Stock request ${r.number} ${approved ? "approved" : status.toLowerCase()}.`, oldValues: { status: "PENDING" }, newValues: { status } },
    });
    const because = comment ? ` Reason: ${comment}` : "";
    if (approved) return { title: "Stock request approved", message: `Your stock request ${r.number} (${itemsLine(r.lines)}) is approved. You'll be told when it is ready.`, severity: "SUCCESS" };
    if (status === "CANCELLED") return { title: "Stock request withdrawn", message: `Stock request ${r.number} was withdrawn.`, severity: "INFORMATION" };
    return {
      title: status === "REJECTED" ? "Stock request not approved" : "Stock request sent back",
      message: `Your stock request ${r.number} was ${status === "REJECTED" ? "not approved" : "sent back to you. Ask again with the changes"}.${because}`,
      severity: "WARNING",
    };
  },
};
