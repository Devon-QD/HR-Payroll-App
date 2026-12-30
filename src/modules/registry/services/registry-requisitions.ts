import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { editableProcess, type RequisitionConfig } from "@/src/modules/approvals/lib/editable-policies";
import { permissionHolders } from "@/src/modules/approvals/data/permission-holders";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { STANDING_RECEIPTS } from "@/src/modules/inventory/lib/order-receipt-where";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { canEditRecord, canSeeRecord, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { isCancelledOrVoided } from "@/src/modules/registry/lib/registry-rules";
import {
  REQUISITION_MAX_LINES,
  capabilityOn,
  coerceRequisitionMode,
  coerceRequisitionStatus,
  type RequisitionMode,
  type RequisitionStatus,
} from "@/src/modules/registry/lib/registry-rules";
import { ceilingBreaches, ceilingPolicy } from "@/src/modules/registry/services/registry-finance";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { hasPart, latestRound, nextRound, policyFor, routeView, waitingRequests, type RouteView } from "@/src/modules/governance/services/governed-requests";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { logRequisition, REQUISITION, REQUISITION_REQUEST_TYPE } from "@/src/modules/registry/services/requisition-subject";
import { resolveEarlierRoute } from "@/src/modules/governance/services/earlier-route";

type Tx = Prisma.TransactionClient;
type Meta = Partial<AuditRequestMetadata>;
type FieldErrors = Record<string, string>;
type Raw = (key: string) => string;

export const REQUISITION_WORKFLOW_KEY = "requisition";
/** Approves any step whose route found nobody else (and requisitions with no reporting line). */
export const REQUISITION_FALLBACK_CAPABILITY = "registry.manage";
const EDITABLE_STATUSES: readonly RequisitionStatus[] = ["DRAFT", "RETURNED"];

// ---------------------------------------------------------------------------
// Header (kind details on the generate form) and lines
// ---------------------------------------------------------------------------

export type RequisitionHeader = {
  mode: RequisitionMode;
  neededBy: Date | null;
  supplier: string | null;
  budgetCode: string | null;
  currency: string;
  /** Entered by hand only for "number only" requisitions. */
  totalAmount: Prisma.Decimal | null;
};

function clean(value: string, max: number): string | null {
  const text = value.trim().slice(0, max);
  return text ? text : null;
}

/** Money or quantity from a form: plain digits with an optional decimal point (commas allowed). */
export function parseAmount(value: string, places: number): Prisma.Decimal | null {
  const text = value.trim().replaceAll(",", "");
  if (!text) return null;
  if (!new RegExp(`^\\d{1,11}(\\.\\d{1,${places}})?$`).test(text)) return null;
  return new Prisma.Decimal(text);
}

export function parseRequisitionHeader(raw: Raw): { header: RequisitionHeader; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const mode = coerceRequisitionMode(raw("requisitionMode"));
  const day = raw("neededBy").trim();
  let neededBy: Date | null = null;
  if (day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) errors.neededBy = "Enter a valid date.";
    else neededBy = new Date(`${day}T00:00:00Z`);
  }
  const currency = (raw("currency").trim().toUpperCase() || "TTD").slice(0, 3);
  if (!/^[A-Z]{3}$/.test(currency)) errors.currency = "Use a three-letter currency code, e.g. TTD.";
  let totalAmount: Prisma.Decimal | null = null;
  if (mode === "REFERENCE_ONLY" && raw("totalAmount").trim()) {
    totalAmount = parseAmount(raw("totalAmount"), 2);
    if (!totalAmount) errors.totalAmount = "Enter an amount, e.g. 1250.00.";
  }
  return {
    header: { mode, neededBy, supplier: clean(raw("supplier"), 200), budgetCode: clean(raw("budgetCode"), 60), currency, totalAmount },
    errors,
  };
}

async function employeeOfUser(tx: Tx, userId: string): Promise<string | null> {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { employeeId: true } });
  return user?.employeeId ?? null;
}

/** Creates the requisition with the record (the viewer is the requester), or updates its header. */
export async function writeRequisitionHeader(tx: Tx, viewer: RegistryViewer, recordId: string, header: RequisitionHeader): Promise<void> {
  const existing = await tx.registryRequisition.findUnique({ where: { recordId } });
  if (!existing) {
    await tx.registryRequisition.create({
      data: {
        recordId,
        organizationId: viewer.organizationId,
        mode: header.mode,
        requesterUserId: viewer.userId,
        requesterEmployeeId: await employeeOfUser(tx, viewer.userId),
        neededBy: header.neededBy,
        supplier: header.supplier,
        budgetCode: header.budgetCode,
        currency: header.currency,
        totalAmount: header.mode === "REFERENCE_ONLY" ? (header.totalAmount ?? new Prisma.Decimal(0)) : new Prisma.Decimal(0),
      },
    });
    return;
  }
  const status = coerceRequisitionStatus(existing.status);
  const open = EDITABLE_STATUSES.includes(status);
  if (existing.mode === "DIGITAL" && !open) throw new RegistryError("The requisition can only be changed while it is a draft or returned.");
  await tx.registryRequisition.update({
    where: { recordId },
    data: {
      // The mode is fixed once a digital requisition has gone for approval.
      mode: existing.round === 0 ? header.mode : existing.mode,
      neededBy: header.neededBy,
      supplier: header.supplier,
      budgetCode: header.budgetCode,
      currency: header.currency,
      ...(header.mode === "REFERENCE_ONLY" && existing.round === 0 ? { totalAmount: header.totalAmount ?? new Prisma.Decimal(0) } : {}),
    },
  });
}

export type LineInput = { description: string; quantity: Prisma.Decimal; unit: string | null; unitPrice: Prisma.Decimal; inventoryItemId?: string | null; isEquipment?: boolean };

/** Lines from the editor (JSON rows of strings). Errors are keyed `line-<n>`. */
export function parseLines(json: string): { lines: LineInput[]; errors: FieldErrors } {
  const errors: FieldErrors = {};
  let rows: unknown;
  try {
    rows = JSON.parse(json || "[]");
  } catch {
    return { lines: [], errors: { lines: "The lines could not be read. Reload the page and try again." } };
  }
  if (!Array.isArray(rows)) return { lines: [], errors: { lines: "The lines could not be read." } };
  const lines: LineInput[] = [];
  rows.forEach((row, index) => {
    const r = (row ?? {}) as Record<string, unknown>;
    const s = (key: string) => (typeof r[key] === "string" ? (r[key] as string) : typeof r[key] === "number" ? String(r[key]) : "");
    const description = s("description").trim().slice(0, 300);
    if (!description && !s("quantity").trim() && !s("unitPrice").trim()) return; // blank row
    const quantity = parseAmount(s("quantity"), 3);
    const unitPrice = parseAmount(s("unitPrice"), 2);
    const n = index + 1;
    if (!description) errors[`line-${n}`] = `Line ${n}: say what is needed.`;
    else if (!quantity || quantity.lte(0)) errors[`line-${n}`] = `Line ${n}: enter a quantity above 0.`;
    else if (!unitPrice) errors[`line-${n}`] = `Line ${n}: enter the unit price (0 if unknown).`;
    else {
      const inventoryItemId = clean(s("inventoryItemId"), 40);
      lines.push({ description, quantity, unit: clean(s("unit"), 30), unitPrice, inventoryItemId, isEquipment: !inventoryItemId && r.isEquipment === true });
    }
  });
  if (lines.length > REQUISITION_MAX_LINES) errors.lines = `Use at most ${REQUISITION_MAX_LINES} lines.`;
  return { lines, errors };
}

export function lineAmount(line: Pick<LineInput, "quantity" | "unitPrice">): Prisma.Decimal {
  return line.quantity.mul(line.unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

// ---------------------------------------------------------------------------
// Loading and permissions
// ---------------------------------------------------------------------------

async function loadForChange(tx: Tx, viewer: RegistryViewer, recordId: string) {
  const record = await tx.registryRecord.findFirst({
    where: { id: recordId, organizationId: viewer.organizationId, deletedAt: null },
    include: { requisition: true },
  });
  if (!record || !record.requisition || !canSeeRecord(viewer, record)) throw new RegistryError("We couldn't find this requisition. It may have been deleted — refresh the page.");
  const requester = record.requisition.requesterUserId === viewer.userId;
  if (!requester && !canEditRecord(viewer, record)) throw new RegistryError("Only the requester or someone who can edit the reference can change it.");
  if (record.legalHold) throw new RegistryError("This reference is on legal hold, so it can't be changed. Ask a Registry manager to lift the hold first.");
  if (isCancelledOrVoided(record.issuanceStatus)) throw new RegistryError("This reference has been cancelled or voided, so its requisition can't be changed.");
  return { record, requisition: record.requisition };
}

/** Replaces the lines of a draft or returned requisition and recomputes its total. */
export async function saveRequisitionLines(viewer: RegistryViewer, recordId: string, lines: LineInput[], meta: Meta): Promise<Prisma.Decimal> {
  return prisma.$transaction(async (tx) => {
    const { record, requisition } = await loadForChange(tx, viewer, recordId);
    if (requisition.mode !== "DIGITAL") throw new RegistryError("A number-only requisition has no lines.");
    if (!EDITABLE_STATUSES.includes(coerceRequisitionStatus(requisition.status))) {
      throw new RegistryError("The lines can only be changed while it is a draft or returned.");
    }
    if (lines.length > REQUISITION_MAX_LINES) throw new RegistryError(`Use at most ${REQUISITION_MAX_LINES} lines.`);
    // A stock item is counted in its own unit, so what arrives can be set against it.
    const itemIds = [...new Set(lines.map((l) => l.inventoryItemId).filter((id): id is string => Boolean(id)))];
    const items = itemIds.length
      ? await tx.inventoryItem.findMany({ where: { id: { in: itemIds }, organizationId: viewer.organizationId }, select: { id: true, baseUnit: { select: { name: true } } } })
      : [];
    const unitOf = new Map(items.map((item) => [item.id, item.baseUnit.name]));
    if (itemIds.some((id) => !unitOf.has(id))) throw new RegistryError("One of the stock items was not found. Refresh the page and choose it again.");
    await tx.registryRequisitionLine.deleteMany({ where: { recordId } });
    let total = new Prisma.Decimal(0);
    for (const [index, line] of lines.entries()) {
      const amount = lineAmount(line);
      total = total.add(amount);
      await tx.registryRequisitionLine.create({
        data: { recordId, lineNo: index + 1, description: line.description, quantity: line.quantity, unit: line.inventoryItemId ? unitOf.get(line.inventoryItemId)! : line.unit, unitPrice: line.unitPrice, amount, inventoryItemId: line.inventoryItemId ?? null, isEquipment: line.isEquipment ?? false },
      });
    }
    await tx.registryRequisition.update({ where: { recordId }, data: { totalAmount: total } });
    await logRequisition(tx,
      viewer.organizationId,
      viewer.userId,
      meta,
      recordId,
      "REQUISITION_SAVED",
      "UPDATE_REQUISITION",
      `${record.referenceNumber ?? "Draft"}: ${lines.length} line${lines.length === 1 ? "" : "s"}, total ${requisition.currency} ${total.toFixed(2)}`,
    );
    return total;
  });
}

// ---------------------------------------------------------------------------
// Route and decisions
// ---------------------------------------------------------------------------

export type PlannedStep = { label: string; assigneeUserId: string | null; capabilityCode: string | null; routeSource: string | null; note: string | null };

/**
 * Resolves the approval route for a requester from Settings → Approval
 * policies, on the reporting line like leave and expenses. Steps nobody can
 * take, and steps that would land on the requester, go to Registry managers.
 */
export async function planRoute(organizationId: string, requesterUserId: string | null, requesterEmployeeId: string | null): Promise<PlannedStep[]> {
  const config = (await readLiveConfig(organizationId, editableProcess("registry:requisition")!)) as RequisitionConfig;
  const steps = config.steps.length ? config.steps : [{ assigneeKind: "IMMEDIATE_SUPERVISOR" as const, label: "Supervisor" }];
  const pool = (label: string, note: string): PlannedStep => ({
    label,
    assigneeUserId: null,
    capabilityCode: REQUISITION_FALLBACK_CAPABILITY,
    routeSource: "FALLBACK",
    note,
  });
  if (!requesterEmployeeId) {
    return steps.map((step, index) =>
      step.assigneeKind === "CAPABILITY" && step.capabilityCode
        ? { label: step.label || `Step ${index + 1}`, assigneeUserId: null, capabilityCode: step.capabilityCode, routeSource: "CAPABILITY_POOL", note: null }
        : pool(step.label || `Step ${index + 1}`, "No reporting line for the requester: any Registry manager can approve."),
    );
  }
  const route = await resolveEarlierRoute(organizationId, { employeeId: requesterEmployeeId, requestType: "registry.requisition", steps, pool: REQUISITION_FALLBACK_CAPABILITY });
  return route.map((step) => {
    if (step.userId === requesterUserId && step.userId) return pool(step.label, "The route led back to the requester: any Registry manager can approve.");
    if (step.source === "FALLBACK") return pool(step.label, step.note ?? "Nobody above the requester: any Registry manager can approve.");
    return { label: step.label, assigneeUserId: step.userId, capabilityCode: step.capabilityCode, routeSource: step.source === "POOL" ? "CAPABILITY_POOL" : "REPORTING_LINE", note: step.note };
  });
}

async function notifyStep(organizationId: string, step: { assigneeUserId: string | null; capabilityCode: string | null }, requesterUserId: string | null, record: { id: string; referenceNumber: string | null; subject: string }, total: string) {
  try {
    let recipients: string[] = [];
    if (step.assigneeUserId) recipients = [step.assigneeUserId];
    else if (step.capabilityCode) {
      const holders = await permissionHolders(organizationId);
      recipients = holders.filter((h) => h.codes.has(step.capabilityCode!) && h.id !== requesterUserId).map((h) => h.id).slice(0, 25);
    }
    if (recipients.length === 0) return;
    await createSystemNotification({
      title: `Requisition to approve: ${record.referenceNumber ?? "Draft"}`,
      message: `"${record.subject}" (${total}) is waiting for your approval.`,
      moduleKey: REGISTRY_MODULE_KEY,
      actionUrl: `/registry/approvals/${record.id}`,
      relatedType: "RegistryRequisition",
      relatedId: record.id,
      recipients: recipients.map((userId) => ({ userId })),
    });
  } catch (error) {
    console.error("Requisition notice failed", error instanceof Error ? error.name : "unknown");
  }
}

async function notifyRequester(requesterUserId: string | null, record: { id: string; referenceNumber: string | null; subject: string }, title: string, message: string) {
  if (!requesterUserId) return;
  try {
    const active = await prisma.user.findFirst({ where: { id: requesterUserId, isActive: true }, select: { id: true } });
    if (!active) return;
    await createSystemNotification({
      title,
      message,
      moduleKey: REGISTRY_MODULE_KEY,
      actionUrl: `/registry/approvals/${record.id}`,
      relatedType: "RegistryRequisition",
      relatedId: record.id,
      recipients: [{ userId: requesterUserId }],
    });
  } catch (error) {
    console.error("Requisition notice failed", error instanceof Error ? error.name : "unknown");
  }
}

/** Sends a draft or returned digital requisition to its first approver. */
export async function submitRequisition(viewer: RegistryViewer, recordId: string, meta: Meta): Promise<void> {
  if (!capabilityOn(viewer.settings, "requisitions")) throw new RegistryError("Requisitions are switched off in Settings → Registry.");
  const head = await prisma.registryRequisition.findFirst({
    where: { recordId, organizationId: viewer.organizationId },
    select: { requesterUserId: true, requesterEmployeeId: true },
  });
  if (!head) throw new RegistryError("We couldn't find this requisition. It may have been deleted — refresh the page.");
  // Resolved outside the transaction (it reads the organisation's directory).
  const policy = head.requesterEmployeeId ? await policyFor(viewer.organizationId, head.requesterEmployeeId, REQUISITION_REQUEST_TYPE) : null;
  if (policy && !policy.ok) throw new RegistryError(policy.message);
  const definitionId = policy?.definitionId ?? null;
  const plan = definitionId ? [] : await planRoute(viewer.organizationId, head.requesterUserId, head.requesterEmployeeId);
  const result = await prisma.$transaction(async (tx) => {
    const { record, requisition } = await loadForChange(tx, viewer, recordId);
    if (requisition.mode !== "DIGITAL") throw new RegistryError("A number-only requisition is approved on paper.");
    if (!EDITABLE_STATUSES.includes(coerceRequisitionStatus(requisition.status))) throw new RegistryError("It has already been submitted.");
    const lines = await tx.registryRequisitionLine.count({ where: { recordId } });
    if (lines === 0) throw new RegistryError("Add at least one line before submitting.");
    if (!definitionId && plan.length === 0) throw new RegistryError("The approval route has no steps. Ask a Registry manager to set it in Settings → Approvals.");
    const round = requisition.round + 1;
    const now = new Date();
    for (const [index, step] of plan.entries()) {
      await tx.registryApprovalStep.create({
        data: {
          organizationId: viewer.organizationId,
          recordId,
          round,
          sequence: index + 1,
          label: step.label.slice(0, 80),
          assigneeUserId: step.assigneeUserId,
          capabilityCode: step.capabilityCode,
          routeSource: step.routeSource,
          note: step.note?.slice(0, 500) ?? null,
          status: index === 0 ? "PENDING" : "WAITING",
          activatedAt: index === 0 ? now : null,
        },
      });
    }
    await tx.registryRequisition.update({ where: { recordId }, data: { status: "SUBMITTED", round, submittedAt: now, decidedAt: null } });
    await logRequisition(tx,
      viewer.organizationId,
      viewer.userId,
      meta,
      recordId,
      "REQUISITION_SUBMITTED",
      "SUBMIT_REQUISITION",
      `${record.referenceNumber ?? "Draft"} submitted for approval${plan.length ? ` (${plan.map((s) => s.label).join(" → ")})` : ""}`,
    );
    if (definitionId) await startWorkflow(tx, { subjectType: REQUISITION, ...(await nextRound(tx, REQUISITION, recordId)), definitionId, startedByUserId: viewer.userId, now });
    return { record, requisition };
  }, { maxWait: 10_000, timeout: 30_000 }).catch((error) => {
    throw error instanceof WorkflowRefusal ? new RegistryError(error.message) : error;
  });
  if (definitionId) await deliverSoon(viewer.organizationId);
  else await notifyStep(viewer.organizationId, plan[0]!, head.requesterUserId, result.record, `${result.requisition.currency} ${result.requisition.totalAmount.toFixed(2)}`);
}

/** Who may act on a step: its person, or (for a pool) a holder of its permission; never the requester. */
export async function mayActOnStep(
  organizationId: string,
  userId: string,
  step: { assigneeUserId: string | null; capabilityCode: string | null },
  requesterUserId: string | null,
): Promise<boolean> {
  if (userId === requesterUserId) return false;
  if (step.assigneeUserId) return step.assigneeUserId === userId;
  if (!step.capabilityCode) return false;
  const holders = await permissionHolders(organizationId);
  return holders.some((h) => h.id === userId && h.codes.has(step.capabilityCode!));
}

export type ApprovalDecision = "APPROVE" | "REJECT" | "RETURN";

/**
 * The current approver decides. Approve moves to the next step (or approves
 * the requisition); reject ends it; return sends it back for changes.
 * Reject and return need a comment.
 */
export async function decideRequisition(
  actor: { userId: string; organizationId: string },
  recordId: string,
  decision: ApprovalDecision,
  comment: string,
  meta: Meta,
): Promise<RequisitionStatus> {
  const why = comment.trim().slice(0, 2000);
  if (decision !== "APPROVE" && why.length < 3) throw new RegistryError(decision === "REJECT" ? "Say why it is rejected." : "Say what needs changing.");
  const pending = await prisma.registryApprovalStep.findFirst({
    where: { recordId, organizationId: actor.organizationId, status: "PENDING" },
    include: { record: { select: { id: true, referenceNumber: true, subject: true, requisition: { select: { requesterUserId: true, currency: true, totalAmount: true } } } } },
  });
  if (!pending || !pending.record.requisition) throw new RegistryError("Nothing is waiting for approval on this requisition.");
  const requesterUserId = pending.record.requisition.requesterUserId;
  if (!(await mayActOnStep(actor.organizationId, actor.userId, pending, requesterUserId))) {
    throw new RegistryError(actor.userId === requesterUserId ? "You cannot approve your own requisition." : "This step is not yours to decide.");
  }
  const outcome = await prisma.$transaction(async (tx) => {
    // Claim the step: only one decision wins if two approvers act at once.
    const claimed = await tx.registryApprovalStep.updateMany({
      where: { id: pending.id, status: "PENDING" },
      data: {
        status: decision === "APPROVE" ? "APPROVED" : decision === "REJECT" ? "REJECTED" : "RETURNED",
        decidedAt: new Date(),
        decidedByUserId: actor.userId,
        comment: why || null,
      },
    });
    if (claimed.count !== 1) throw new RegistryError("Someone else has just decided this step.");
    const ref = pending.record.referenceNumber ?? "Draft";
    if (decision === "APPROVE") {
      const next = await tx.registryApprovalStep.findFirst({
        where: { recordId, round: pending.round, status: "WAITING" },
        orderBy: { sequence: "asc" },
      });
      if (next) {
        await tx.registryApprovalStep.update({ where: { id: next.id }, data: { status: "PENDING", activatedAt: new Date() } });
      } else {
        // Final approval: check the approved amounts that cover this requisition (R4c).
        const breaches = await ceilingBreaches(tx, actor.organizationId, recordId);
        if (breaches.length > 0 && (await ceilingPolicy(tx, actor.organizationId)) === "BLOCK") {
          throw new RegistryError(`It cannot be approved: ${breaches.join(" ")}`);
        }
        await tx.registryRequisition.update({ where: { recordId }, data: { status: "APPROVED", decidedAt: new Date() } });
      }
      await logRequisition(tx, actor.organizationId, actor.userId, meta, recordId, "REQUISITION_APPROVED", "APPROVE_REQUISITION", `${ref}: ${pending.label} approved${next ? "" : " (fully approved)"}`, why || null);
      return { status: (next ? "SUBMITTED" : "APPROVED") as RequisitionStatus, next };
    }
    await tx.registryApprovalStep.updateMany({ where: { recordId, round: pending.round, status: "WAITING" }, data: { status: "CANCELLED" } });
    const status: RequisitionStatus = decision === "REJECT" ? "REJECTED" : "RETURNED";
    await tx.registryRequisition.update({ where: { recordId }, data: { status, decidedAt: decision === "REJECT" ? new Date() : null } });
    await logRequisition(tx,
      actor.organizationId,
      actor.userId,
      meta,
      recordId,
      decision === "REJECT" ? "REQUISITION_REJECTED" : "REQUISITION_RETURNED",
      decision === "REJECT" ? "REJECT_REQUISITION" : "RETURN_REQUISITION",
      `${ref}: ${decision === "REJECT" ? "rejected" : "returned for changes"} at ${pending.label}`,
      why,
    );
    return { status, next: null };
  });
  const req = pending.record.requisition;
  const total = `${req.currency} ${req.totalAmount.toFixed(2)}`;
  if (outcome.next) await notifyStep(actor.organizationId, outcome.next, requesterUserId, pending.record, total);
  else if (outcome.status === "APPROVED") {
    await notifyRequester(requesterUserId, pending.record, `Requisition approved: ${pending.record.referenceNumber ?? "Draft"}`, `"${pending.record.subject}" (${total}) has been fully approved.`);
  } else {
    await notifyRequester(
      requesterUserId,
      pending.record,
      outcome.status === "REJECTED" ? `Requisition rejected: ${pending.record.referenceNumber ?? "Draft"}` : `Requisition returned: ${pending.record.referenceNumber ?? "Draft"}`,
      `${pending.label}: ${why}`,
    );
  }
  return outcome.status;
}

/** Withdraws a requisition that is not yet decided. */
export async function cancelRequisition(viewer: RegistryViewer, recordId: string, reason: string, meta: Meta): Promise<void> {
  const why = reason.trim();
  if (why.length < 5) throw new RegistryError("Give the reason for cancelling.");
  await prisma.$transaction(async (tx) => {
    const { record, requisition } = await loadForChange(tx, viewer, recordId);
    const status = coerceRequisitionStatus(requisition.status);
    if (status === "APPROVED" || status === "REJECTED" || status === "CANCELLED") throw new RegistryError("It is already decided.");
    const open = await latestRound(tx, REQUISITION, recordId);
    if (open && !open.completedAt) await cancelWorkflow(tx, { subjectType: REQUISITION, subjectId: open.subjectId, actorUserId: viewer.userId, comment: why });
    await tx.registryApprovalStep.updateMany({ where: { recordId, status: { in: ["PENDING", "WAITING"] } }, data: { status: "CANCELLED" } });
    await tx.registryRequisition.update({ where: { recordId }, data: { status: "CANCELLED", decidedAt: new Date() } });
    await logRequisition(tx, viewer.organizationId, viewer.userId, meta, recordId, "REQUISITION_CANCELLED", "CANCEL_REQUISITION", `${record.referenceNumber ?? "Draft"}: requisition cancelled`, why.slice(0, 1000));
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type RequisitionLineView = {
  lineNo: number;
  description: string;
  quantity: string;
  unit: string | null;
  unitPrice: string;
  amount: string;
  /** The stock item ordered, or equipment for the asset register; neither for anything else. */
  inventoryItemId: string | null;
  isEquipment: boolean;
  arrived: string;
  /** The rest is not coming. */
  closed: boolean;
};

export type RequisitionDetail = {
  recordId: string;
  reference: string;
  subject: string;
  description: string | null;
  mode: RequisitionMode;
  status: RequisitionStatus;
  requesterUserId: string | null;
  requesterName: string;
  neededBy: Date | null;
  supplier: string | null;
  budgetCode: string | null;
  currency: string;
  total: string;
  round: number;
  submittedAt: Date | null;
  lines: RequisitionLineView[];
  steps: {
    id: string;
    round: number;
    sequence: number;
    label: string;
    who: string;
    status: string;
    note: string | null;
    decidedBy: string | null;
    decidedAt: Date | null;
    comment: string | null;
  }[];
  /** Its approval steps, when it follows a policy. */
  route: RouteView | null;
  /** Money it would go over, for whoever is deciding. */
  over: string[];
  /** The viewer may decide the pending step now. */
  canDecide: boolean;
  /** The viewer is the requester or can edit the reference. */
  canChange: boolean;
};

async function names(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(rows.map((row) => [row.id, `${row.firstName} ${row.lastName}`.trim()]));
}

const POOL_LABEL: Record<string, string> = {
  "registry.manage": "Registry managers",
  "leave.manage": "HR",
  "people.manage": "HR",
};

/**
 * A requisition for its page. `viewer` (Registry access) sees it under the
 * usual record rules; anyone on its approval route may also see it.
 */
export async function getRequisition(
  actor: { userId: string; organizationId: string },
  recordId: string,
  viewer: RegistryViewer | null,
): Promise<RequisitionDetail | null> {
  const record = await prisma.registryRecord.findFirst({
    where: { id: recordId, organizationId: actor.organizationId, deletedAt: null },
    include: {
      requisition: { include: { lines: { orderBy: { lineNo: "asc" }, include: { receipts: { where: STANDING_RECEIPTS, select: { quantity: true } } } } } },
      approvalSteps: { orderBy: [{ round: "asc" }, { sequence: "asc" }] },
    },
  });
  if (!record?.requisition) return null;
  const req = record.requisition;
  const onRoute = record.approvalSteps.some(
    (step) => step.assigneeUserId === actor.userId || step.decidedByUserId === actor.userId,
  );
  const pending = record.approvalSteps.find((step) => step.status === "PENDING") ?? null;
  const canDecide = pending ? await mayActOnStep(actor.organizationId, actor.userId, pending, req.requesterUserId) : false;
  const permissions = [...((await permissionHolders(actor.organizationId)).find((h) => h.id === actor.userId)?.codes ?? [])], asViewer = { ...actor, permissions };
  const seesRecord = viewer ? canSeeRecord(viewer, record) : false;
  const isRequester = req.requesterUserId === actor.userId;
  if (!seesRecord && !onRoute && !canDecide && !isRequester && !(await hasPart(asViewer, REQUISITION, recordId))) return null;
  const latest = pending ? null : await latestRound(prisma, REQUISITION, recordId);
  // Sent the earlier way since: that time through has unsigned steps or its own source.
  const earlier = record.approvalSteps.some((s) => s.round === req.round && s.routeSource !== "POLICY");
  const route = latest && !earlier ? await routeView(asViewer, REQUISITION, latest.subjectId, !isRequester && permissions.includes(REQUISITION_FALLBACK_CAPABILITY)) : null;
  const who = await names([req.requesterUserId, ...record.approvalSteps.flatMap((s) => [s.assigneeUserId, s.decidedByUserId])]);
  return {
    recordId: record.id,
    reference: record.referenceNumber ?? "Draft",
    subject: record.subject,
    description: record.description,
    mode: coerceRequisitionMode(req.mode),
    status: coerceRequisitionStatus(req.status),
    requesterUserId: req.requesterUserId,
    requesterName: req.requesterUserId ? (who.get(req.requesterUserId) ?? "Former user") : "—",
    neededBy: req.neededBy,
    supplier: req.supplier,
    budgetCode: req.budgetCode,
    currency: req.currency,
    total: req.totalAmount.toFixed(2),
    round: req.round,
    submittedAt: req.submittedAt,
    lines: req.lines.map((line) => ({
      lineNo: line.lineNo,
      description: line.description,
      quantity: line.quantity.toString(),
      unit: line.unit,
      unitPrice: line.unitPrice.toFixed(2),
      amount: line.amount.toFixed(2),
      inventoryItemId: line.inventoryItemId,
      isEquipment: line.isEquipment,
      arrived: line.receipts.reduce((n, r) => n.add(r.quantity), new Prisma.Decimal(0)).toString(),
      closed: line.closedAt !== null,
    })),
    steps: record.approvalSteps.map((step) => ({
      id: step.id,
      round: step.round,
      sequence: step.sequence,
      label: step.label,
      who: step.assigneeUserId ? (who.get(step.assigneeUserId) ?? "Former user") : `Any of: ${POOL_LABEL[step.capabilityCode ?? ""] ?? step.capabilityCode ?? "—"}`,
      status: step.status,
      note: step.note,
      decidedBy: step.decidedByUserId ? (who.get(step.decidedByUserId) ?? "Former user") : null,
      decidedAt: step.decidedAt,
      comment: step.comment,
    })),
    route,
    over: route?.workflow.act ? await ceilingBreaches(prisma, actor.organizationId, recordId) : [],
    canDecide,
    canChange: !record.legalHold && (isRequester || (viewer ? canEditRecord(viewer, record) : false)),
  };
}

export type ApprovalQueueRow = {
  recordId: string;
  reference: string;
  subject: string;
  requesterName: string;
  total: string;
  stepLabel: string;
  waitingSince: Date | null;
};

/** Requisition steps waiting for this person (named, or through a permission they hold). */
export async function listApprovalsFor(actor: { userId: string; organizationId: string }): Promise<ApprovalQueueRow[]> {
  const holders = await permissionHolders(actor.organizationId);
  const codes = [...(holders.find((h) => h.id === actor.userId)?.codes ?? new Set<string>())];
  const steps = await prisma.registryApprovalStep.findMany({
    where: {
      organizationId: actor.organizationId,
      status: "PENDING",
      record: { deletedAt: null, requisition: { requesterUserId: { not: actor.userId } } },
      OR: [{ assigneeUserId: actor.userId }, ...(codes.length ? [{ assigneeUserId: null, capabilityCode: { in: codes } }] : [])],
    },
    include: { record: { select: { id: true, referenceNumber: true, subject: true, requisition: { select: { requesterUserId: true, currency: true, totalAmount: true } } } } },
    orderBy: { activatedAt: "asc" },
    take: 200,
  });
  const waiting = await waitingRequests({ ...actor, permissions: codes }, REQUISITION, "mine");
  const records = waiting.length
    ? await prisma.registryRecord.findMany({ where: { id: { in: waiting.map((w) => w.recordId) }, organizationId: actor.organizationId, deletedAt: null }, select: { id: true, referenceNumber: true, subject: true, requisition: { select: { requesterUserId: true, currency: true, totalAmount: true } } } })
    : [];
  const all = [
    ...waiting.flatMap((w) => { const record = records.find((r) => r.id === w.recordId); return record ? [{ record, label: w.stageName, activatedAt: w.since as Date | null }] : []; }),
    ...steps,
  ].sort((a, b) => (a.activatedAt?.getTime() ?? 0) - (b.activatedAt?.getTime() ?? 0));
  const who = await names(all.map((s) => s.record.requisition?.requesterUserId ?? null));
  return all.map((step) => ({
    recordId: step.record.id,
    reference: step.record.referenceNumber ?? "Draft",
    subject: step.record.subject,
    requesterName: who.get(step.record.requisition?.requesterUserId ?? "") ?? "—",
    total: step.record.requisition ? `${step.record.requisition.currency} ${step.record.requisition.totalAmount.toFixed(2)}` : "—",
    stepLabel: step.label,
    waitingSince: step.activatedAt,
  }));
}

/** The viewer's own requisitions (most recent first). */
export async function listMyRequisitions(actor: { userId: string; organizationId: string }) {
  const rows = await prisma.registryRequisition.findMany({
    where: { organizationId: actor.organizationId, requesterUserId: actor.userId, record: { deletedAt: null } },
    include: { record: { select: { id: true, referenceNumber: true, subject: true, createdAt: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((row) => ({
    recordId: row.recordId,
    reference: row.record.referenceNumber ?? "Draft",
    subject: row.record.subject,
    mode: coerceRequisitionMode(row.mode),
    status: coerceRequisitionStatus(row.status),
    total: `${row.currency} ${row.totalAmount.toFixed(2)}`,
    createdAt: row.record.createdAt,
  }));
}
