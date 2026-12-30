"use server";

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { preparedPayRunMark } from "@/src/modules/payroll/lib/pay-run-moves";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canDecideClaim, EXPENSE_ADMIN_PERMISSIONS } from "@/src/modules/expenses/data/expense-access";
import {
  canAddToPayRun,
  canDeleteClaim,
  canEmployeeEdit,
  EXPENSE_LINE_NOTES_PREFIX,
  EXPENSE_PAYSLIP_LABEL,
  formatClaimNumber,
  nextClaimSequence,
  validateClaim,
  type ExpenseStatus,
} from "@/src/modules/expenses/lib/expense-claims";
import { deleteReceiptFile, storeReceiptFile } from "@/src/modules/expenses/lib/store-receipt";
import { isPayRunEditable } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { rebuildDraftPayslipFromLineItems } from "@/src/modules/payroll/services/recalculate-draft-pay-run";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { latestRound, nextRound, policyFor } from "@/src/modules/governance/services/governed-requests";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { EXPENSE_CLAIM, EXPENSE_REQUEST_TYPE } from "@/src/modules/expenses/services/expense-subject";
import { onPolicy } from "@/src/modules/expenses/data/claim-route";
import { resolveEarlierRoute } from "@/src/modules/governance/services/earlier-route";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";
import { editableProcess, type ExpenseConfig } from "@/src/modules/approvals/lib/editable-policies";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";

const CLAIM_CHANGED_ELSEWHERE =
  "Someone else changed this claim while you were working. Refresh the page and try again.";

export type ExpenseFormState = { status: "idle" | "error" | "success"; message: string; errors?: string[] };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function money(value: string): number {
  return Number(value.replace(/,/g, ""));
}

function refresh() {
  revalidatePath("/me/expenses");
  revalidatePath("/payroll/expenses");
  revalidatePath("/payroll/runs");
}

async function session(...permissions: string[]) {
  const actor = await requireActor(...permissions);
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const admin = EXPENSE_ADMIN_PERMISSIONS.some((code) => actor.actor.permissions.includes(code));
  return { ok: true as const, actor: actor.actor, organizationId, admin };
}

/** Who approves this employee's claims while they have no policy of their own (Settings → Approvals): their supervisor. */
async function resolveApprover(organizationId: string, employeeId: string) {
  const config = (await readLiveConfig(organizationId, editableProcess("expense:claim")!)) as ExpenseConfig;
  const [step] = await resolveEarlierRoute(organizationId, { employeeId, requestType: "expense.claim", steps: [config.approver], pool: "payroll.manage" });
  if (!step?.userId) return { approverUserId: null, note: "No approver found: sent to HR and payroll." };
  return { approverUserId: step.userId, note: step.note };
}

/** Stops a route that is still waiting. */
async function stopRoute(tx: Prisma.TransactionClient, claimId: string, actorUserId: string, comment: string | null) {
  const open = await latestRound(tx, EXPENSE_CLAIM, claimId);
  if (open && !open.completedAt) await cancelWorkflow(tx, { subjectType: EXPENSE_CLAIM, subjectId: open.subjectId, actorUserId, comment });
}

/** Submit a new claim, or resubmit one that was returned (with `claimId`). */
export async function submitExpenseClaim(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session();
  if (!who.ok) return { status: "error", message: who.message };
  if (!who.actor.employeeId) return { status: "error", message: "Only employees can claim expenses." };

  const employee = await prisma.employee.findFirst({
    where: { id: who.actor.employeeId, organizationId: who.organizationId, isArchived: false },
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, workforceCategory: true },
  });
  if (!employee || isBoardWorkforce(employee.workforceCategory)) {
    return { status: "error", message: "Expense claims are for staff (Board members are paid through payroll only)." };
  }

  const claimId = text(formData, "claimId") || null;
  const existing = claimId
    ? await prisma.expenseClaim.findFirst({ where: { id: claimId, organizationId: who.organizationId, employeeId: employee.id } })
    : null;
  if (claimId && (!existing || !canEmployeeEdit(existing.status as ExpenseStatus))) {
    return { status: "error", message: "This claim can no longer be changed." };
  }

  const category = await prisma.expenseCategory.findFirst({
    where: { id: text(formData, "categoryId"), organizationId: who.organizationId },
  });
  const amount = money(text(formData, "amount"));
  const incurredOn = text(formData, "incurredOn");
  const description = text(formData, "description");
  const file = formData.get("receipt");
  const newReceipt = file instanceof File && file.size > 0 ? file : null;
  const problems = validateClaim({
    amount,
    incurredOn,
    today: todayIsoDate(),
    description,
    category: category
      ? {
          name: category.name,
          limitAmount: category.limitAmount === null ? null : Number(category.limitAmount),
          receiptRequiredAbove: category.receiptRequiredAbove === null ? null : Number(category.receiptRequiredAbove),
          isActive: category.isActive,
        }
      : null,
    hasReceipt: Boolean(newReceipt || existing?.receiptStorageKey),
  });
  if (problems.length) return { status: "error", message: problems[0]!, errors: problems };

  const claimKey = existing?.claimNumber ?? `new-${Date.now()}`;
  let receipt: Awaited<ReturnType<typeof storeReceiptFile>> | null = null;
  if (newReceipt) {
    try {
      receipt = await storeReceiptFile({ employee, claimKey, file: newReceipt });
    } catch (error) {
      return { status: "error", message: error instanceof Error ? error.message : "The receipt could not be saved." };
    }
  }

  const policy = await policyFor(who.organizationId, employee.id, EXPENSE_REQUEST_TYPE);
  if (!policy.ok) return { status: "error", message: policy.message };
  const { definitionId } = policy;
  // On a policy, the engine holds who has it now.
  const approver = definitionId ? { approverUserId: null, note: null } : await resolveApprover(who.organizationId, employee.id);
  const metadata = await getAuditRequestMetadata(formData);
  const data = {
    categoryId: category!.id,
    amount: new Prisma.Decimal(amount.toFixed(2)),
    incurredOn: new Date(`${incurredOn}T00:00:00.000Z`),
    description,
    status: "SUBMITTED" as const,
    approverUserId: approver.approverUserId,
    routeNote: approver.note,
    submittedAt: new Date(),
    decidedAt: null,
    decidedByUserId: null,
    ...(receipt
      ? {
          receiptStorageKey: receipt.storageKey,
          receiptFileName: receipt.fileName,
          receiptMimeType: receipt.mimeType,
          receiptSize: receipt.fileSize,
        }
      : {}),
  };

  const send = () => prisma.$transaction(async (tx) => {
    let row;
    if (existing) {
      // Still waiting on an earlier route: that one stops, and this one starts.
      await stopRoute(tx, existing.id, who.actor.userId, "Sent again with changes.");
      row = await tx.expenseClaim.update({ where: { id: existing.id }, data: { ...data, ...(definitionId ? { decisionNote: null } : {}) } });
    } else {
      const numbers = await tx.expenseClaim.findMany({
        where: { organizationId: who.organizationId },
        select: { claimNumber: true },
      });
      row = await tx.expenseClaim.create({
        data: {
          ...data,
          organizationId: who.organizationId,
          employeeId: employee.id,
          claimNumber: formatClaimNumber(nextClaimSequence(numbers.map((n) => n.claimNumber))),
          createdByUserId: who.actor.userId,
        },
      });
    }
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "payroll",
      action: existing ? "UPDATE" : "CREATE",
      entityType: "ExpenseClaim",
      entityId: row.id,
      description: `${existing ? "Resubmitted" : "Submitted"} expense claim ${row.claimNumber} (${amount.toFixed(2)}).`,
      ...metadata,
    });
    if (definitionId) await startWorkflow(tx, { subjectType: EXPENSE_CLAIM, ...(await nextRound(tx, EXPENSE_CLAIM, row.id)), definitionId, startedByUserId: who.actor.userId });
    return row;
  }, { maxWait: 10_000, timeout: 30_000 });
  let saved;
  try {
    saved = await send();
  } catch (error) {
    if (error instanceof WorkflowRefusal) return { status: "error", message: error.message };
    throw error;
  }
  if (definitionId) await deliverSoon(who.organizationId);
  if (receipt && existing?.receiptStorageKey) await deleteReceiptFile(existing.receiptStorageKey);

  if (approver.approverUserId) {
    const { createSystemNotification } = await import("@/src/modules/notifications/services/create-system-notification");
    await createSystemNotification({
      title: `Expense claim to approve: ${employee.firstName} ${employee.lastName}`,
      message: `${saved.claimNumber} · ${amount.toFixed(2)} · ${description}`,
      moduleKey: "payroll",
      actionUrl: `/expenses/${saved.id}`,
      relatedType: "ExpenseClaim",
      relatedId: saved.id,
      recipients: [{ userId: approver.approverUserId, sendEmail: false }],
    }).catch((error) => console.error("[expenses] notify approver failed:", error));
  }

  refresh();
  return { status: "success", message: `${saved.claimNumber} sent for approval.` };
}

export async function cancelExpenseClaim(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session();
  if (!who.ok) return { status: "error", message: who.message };
  const claim = await prisma.expenseClaim.findFirst({
    where: { id: text(formData, "id"), organizationId: who.organizationId, employeeId: who.actor.employeeId ?? "-" },
  });
  if (!claim || !canEmployeeEdit(claim.status as ExpenseStatus)) {
    return { status: "error", message: "This claim can no longer be cancelled." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await stopRoute(tx, claim.id, who.actor.userId, null);
    await tx.expenseClaim.update({ where: { id: claim.id }, data: { status: "CANCELLED", decidedAt: new Date() } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "ExpenseClaim",
      entityId: claim.id,
      description: `Cancelled expense claim ${claim.claimNumber}.`,
      ...metadata,
    });
  });
  refresh();
  return { status: "success", message: `${claim.claimNumber} cancelled.` };
}

/** Approve, return for changes, or reject (a note is needed to return or reject). */
export async function decideExpenseClaim(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session();
  if (!who.ok) return { status: "error", message: who.message };
  const decision = text(formData, "decision");
  const note = text(formData, "note") || null;
  if (!["approve", "return", "reject"].includes(decision)) return { status: "error", message: "Choose a decision." };
  if (decision !== "approve" && (!note || note.length < 3)) {
    return { status: "error", message: "Say why, so the employee knows what to change." };
  }
  const claim = await prisma.expenseClaim.findFirst({
    where: { id: text(formData, "id"), organizationId: who.organizationId },
    include: { employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } } },
  });
  if (!claim || claim.status !== "SUBMITTED") return { status: "error", message: "This claim is not waiting for approval." };
  if (await onPolicy(claim)) return { status: "error", message: "This claim follows its approval policy. Decide it from its approval steps." };
  if (!canDecideClaim(claim, { userId: who.actor.userId, employeeId: who.actor.employeeId, admin: who.admin })) {
    return { status: "error", message: "This claim is waiting for someone else to approve it, not you." };
  }
  const status = decision === "approve" ? "APPROVED" : decision === "return" ? "RETURNED" : "REJECTED";
  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.expenseClaim.updateMany({
        where: { id: claim.id, status: "SUBMITTED" },
        data: { status, decidedAt: new Date(), decidedByUserId: who.actor.userId, decisionNote: note },
      });
      if (updated.count !== 1) throw new Error(CLAIM_CHANGED_ELSEWHERE);
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "ExpenseClaim",
        entityId: claim.id,
        description: `${status === "APPROVED" ? "Approved" : status === "RETURNED" ? "Returned" : "Rejected"} expense claim ${claim.claimNumber}.`,
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CLAIM_CHANGED_ELSEWHERE) {
      return { status: "error", message: CLAIM_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  if (claim.employee.user?.id) {
    const { createSystemNotification } = await import("@/src/modules/notifications/services/create-system-notification");
    await createSystemNotification({
      title:
        status === "APPROVED"
          ? `Expense claim approved: ${claim.claimNumber}`
          : status === "RETURNED"
            ? `Expense claim returned: ${claim.claimNumber}`
            : `Expense claim rejected: ${claim.claimNumber}`,
      message:
        status === "APPROVED" ? "It will be paid with an upcoming pay run." : (note ?? ""),
      moduleKey: "payroll",
      actionUrl: "/me/expenses",
      relatedType: "ExpenseClaim",
      relatedId: claim.id,
      recipients: [{ userId: claim.employee.user.id, sendEmail: false }],
    }).catch((error) => console.error("[expenses] notify employee failed:", error));
  }
  refresh();
  return {
    status: "success",
    message: status === "APPROVED" ? `${claim.claimNumber} approved.` : status === "RETURNED" ? `${claim.claimNumber} returned.` : `${claim.claimNumber} rejected.`,
  };
}

/**
 * Payroll: put every approved claim for people on this draft pay run onto
 * their payslip as a non-taxable earning (no PAYE, NIS or Health Surcharge).
 */
export async function addApprovedExpensesToPayRun(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session("payroll.manage");
  if (!who.ok) return { status: "error", message: who.message };
  const payRun = await prisma.payRun.findFirst({
    where: { id: text(formData, "payRunId"), organizationId: who.organizationId },
    include: {
      payrollPeriod: { select: { periodStart: true, periodEnd: true } },
      payslips: {
        select: {
          id: true,
          status: true,
          employeeId: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
        },
      },
    },
  });
  if (!payRun || !isPayRunEditable(payRun.status) || payRun.runKind === "CORRECTION") {
    return { status: "error", message: "Add expenses to a draft regular or off-cycle pay run." };
  }
  const draftByEmployee = new Map(payRun.payslips.filter((p) => p.status === "DRAFT").map((p) => [p.employeeId, p]));
  const claims = await prisma.expenseClaim.findMany({
    where: { organizationId: who.organizationId, status: "APPROVED", employeeId: { in: [...draftByEmployee.keys()] } },
    orderBy: { submittedAt: "asc" },
  });
  const ready = claims.filter((claim) => canAddToPayRun(claim.status as ExpenseStatus));
  if (!ready.length) return { status: "success", message: "No approved expense claims for people on this pay run." };

  const metadata = await getAuditRequestMetadata(formData);
  const touched = new Set<string>();
  for (const claim of ready) {
    const payslip = draftByEmployee.get(claim.employeeId)!;
    await prisma.$transaction(async (tx) => {
      const line = await tx.payrollLineItem.create({
        data: {
          organizationId: who.organizationId,
          payRunId: payRun.id,
          payslipId: payslip.id,
          employeeId: claim.employeeId,
          lineType: "EARNING",
          code: "OTHER_EARNING",
          label: `${EXPENSE_PAYSLIP_LABEL} · ${claim.claimNumber}`,
          amount: claim.amount,
          isTaxable: false,
          notes: `${EXPENSE_LINE_NOTES_PREFIX}${claim.id}`,
          createdById: who.actor.userId,
        },
      });
      const moved = await tx.expenseClaim.updateMany({
        where: { id: claim.id, status: "APPROVED" },
        data: { status: "IN_PAY_RUN", payRunId: payRun.id, payrollLineItemId: line.id },
      });
      if (moved.count !== 1) throw new Error("Someone else changed one of these claims at the same time. Refresh the page and add the rest again.");
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "ExpenseClaim",
        entityId: claim.id,
        description: `Added expense claim ${claim.claimNumber} to pay run ${payRun.runNumber}.`,
        // Adding lines to a run makes this person one of its preparers.
        newValues: { ...preparedPayRunMark(payRun.id), payrollLineItemId: line.id },
        ...metadata,
      });
    });
    touched.add(payslip.id);
  }

  // Recalculate each changed payslip from its lines.
  for (const payslipId of touched) {
    const fresh = await prisma.payslip.findUnique({
      where: { id: payslipId },
      select: {
        id: true,
        status: true,
        employeeId: true,
        lineItems: { select: { lineType: true, code: true, label: true, amount: true, isTaxable: true, notes: true } },
      },
    });
    if (!fresh) continue;
    const rebuilt = await rebuildDraftPayslipFromLineItems({
      payRun: {
        id: payRun.id,
        organizationId: payRun.organizationId,
        status: payRun.status,
        runKind: payRun.runKind,
        payrollPeriod: payRun.payrollPeriod,
      },
      payslip: fresh,
      siblingPayslips: payRun.payslips,
    });
    if (!rebuilt.ok) {
      return { status: "error", message: `Claims were added, but a payslip could not be recalculated: ${rebuilt.message} Recalculate the pay run.` };
    }
  }

  refresh();
  revalidatePath(`/payroll/runs/${payRun.id}`);
  return {
    status: "success",
    message: `${ready.length} expense ${ready.length === 1 ? "claim" : "claims"} added to ${payRun.runNumber}.`,
  };
}

// ── Categories (HR / payroll) ────────────────────────────────────────────

export async function saveExpenseCategory(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session(...EXPENSE_ADMIN_PERMISSIONS);
  if (!who.ok) return { status: "error", message: who.message };
  const id = text(formData, "id") || null;
  const name = text(formData, "name");
  if (name.length < 2) return { status: "error", message: "Give the category a name." };
  const limitRaw = text(formData, "limitAmount");
  const receiptRaw = text(formData, "receiptRequiredAbove");
  const limit = limitRaw ? money(limitRaw) : null;
  const receipt = receiptRaw === "never" ? null : receiptRaw ? money(receiptRaw) : 0;
  if ((limit !== null && (!Number.isFinite(limit) || limit <= 0)) || (receipt !== null && (!Number.isFinite(receipt) || receipt < 0))) {
    return { status: "error", message: "Amounts must be numbers above zero." };
  }
  const data = {
    name,
    limitAmount: limit === null ? null : new Prisma.Decimal(limit.toFixed(2)),
    receiptRequiredAbove: receipt === null ? null : new Prisma.Decimal(receipt.toFixed(2)),
    isActive: formData.getAll("isActive").includes("on"),
  };
  try {
    if (id) {
      const updated = await prisma.expenseCategory.updateMany({ where: { id, organizationId: who.organizationId }, data });
      if (updated.count !== 1) return { status: "error", message: "We couldn't find this category. It may have been deleted — refresh the page." };
    } else {
      await prisma.expenseCategory.create({ data: { ...data, organizationId: who.organizationId } });
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { status: "error", message: "A category with that name already exists." };
    }
    throw error;
  }
  revalidatePath("/payroll/settings/expense-categories");
  revalidatePath("/me/expenses");
  return { status: "success", message: id ? `${name} updated.` : `${name} added.` };
}

/**
 * Delete a claim made in error (a reason is required). The row, receipt and
 * number are kept for the audit trail; the claim disappears from every list.
 * Claims on a pay run or paid can't be deleted (take them off the run first).
 */
export async function deleteExpenseClaim(_previous: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  const who = await session();
  if (!who.ok) return { status: "error", message: who.message };
  if (!(await isRecordDeletionAllowed(who.organizationId))) return { status: "error", message: RECORD_DELETION_OFF_MESSAGE };
  const reason = text(formData, "reason");
  if (reason.length < 3) return { status: "error", message: "Say why the claim is being deleted." };
  const claim = await prisma.expenseClaim.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId } });
  if (!claim) return { status: "error", message: "We couldn't find this claim. It may have been deleted — refresh the page." };
  const own = claim.employeeId === who.actor.employeeId;
  if (!canDeleteClaim(claim.status as ExpenseStatus, { own, admin: who.admin })) {
    return {
      status: "error",
      message:
        claim.status === "IN_PAY_RUN" || claim.status === "PAID"
          ? "This claim is on a pay run. Remove its line from the draft pay run first; paid claims can't be deleted."
          : "You can't delete this claim.",
    };
  }
  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      await stopRoute(tx, claim.id, who.actor.userId, reason);
      const updated = await tx.expenseClaim.updateMany({
        where: { id: claim.id, status: claim.status },
        data: { status: "DELETED", deletedAt: new Date(), deletedByUserId: who.actor.userId, deleteReason: reason },
      });
      if (updated.count !== 1) throw new Error(CLAIM_CHANGED_ELSEWHERE);
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "payroll",
        action: "DELETE",
        entityType: "ExpenseClaim",
        entityId: claim.id,
        description: `Deleted expense claim ${claim.claimNumber} (${Number(claim.amount).toFixed(2)}): ${reason}`,
        oldValues: { status: claim.status },
        newValues: { status: "DELETED" },
        ...metadata,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === CLAIM_CHANGED_ELSEWHERE) {
      return { status: "error", message: CLAIM_CHANGED_ELSEWHERE };
    }
    throw error;
  }
  refresh();
  return { status: "success", message: `${claim.claimNumber} deleted.` };
}
