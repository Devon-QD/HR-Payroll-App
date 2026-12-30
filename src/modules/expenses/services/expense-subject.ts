/** Expense claims on the approval engine. The engine decides; this records the outcome on the claim. */
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { recordOf } from "@/src/modules/governance/lib/rounds";
import type { WorkflowSubject } from "@/src/modules/governance/services/subjects";

export const EXPENSE_CLAIM = "ExpenseClaim";
export const EXPENSE_REQUEST_TYPE = "expense.claim";

export const expenseSubject: WorkflowSubject = {
  subjectType: EXPENSE_CLAIM,
  manageCapability: "payroll.manage",
  // Payroll pays it, so payroll hears of every approval.
  tellsManagers: true,

  async load(tx, id) {
    const c = await tx.expenseClaim.findUnique({ where: { id: recordOf(id) }, include: { category: { select: { name: true } }, employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } } } });
    if (!c) return null;
    return {
      organizationId: c.organizationId, requestType: EXPENSE_REQUEST_TYPE, subjectEmployeeId: c.employeeId, positionId: null, days: null, amount: Number(c.amount), facts: {},
      label: `Expense claim ${c.claimNumber}`,
      detail: `${c.category.name}, ${formatMoney(Number(c.amount))}, spent ${formatDisplayDate(c.incurredOn.toISOString().slice(0, 10))}`,
      employeeName: `${c.employee.firstName} ${c.employee.lastName}`, employeeUserId: c.employee.user?.id ?? null,
      actionUrl: `/expenses/${c.id}`, moduleKey: "payroll", open: c.status === "SUBMITTED",
    };
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }) {
    const claimId = recordOf(id);
    const approved = outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED";
    const status = approved ? "APPROVED" : outcome;
    const done = await tx.expenseClaim.updateMany({ where: { id: claimId, status: "SUBMITTED" }, data: { status, decidedAt: now, decidedByUserId: actorUserId, decisionNote: comment } });
    if (done.count !== 1) throw new Error("This claim is no longer waiting.");
    const c = await tx.expenseClaim.findUniqueOrThrow({ where: { id: claimId }, select: { claimNumber: true } });
    if (approved) return { title: `Expense claim approved: ${c.claimNumber}`, message: "It will be paid with an upcoming pay run.", severity: "SUCCESS" };
    if (status === "CANCELLED") return { title: `Expense claim cancelled: ${c.claimNumber}`, message: "It was withdrawn.", severity: "INFORMATION" };
    return { title: `Expense claim ${status === "RETURNED" ? "returned" : "rejected"}: ${c.claimNumber}`, message: comment ?? "", severity: "WARNING" };
  },
};
