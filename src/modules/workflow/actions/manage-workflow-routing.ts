"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { isBoardWorkforce } from "@/src/modules/workflow/lib/route-resolver";
import {
  parseWorkflowEngineSettings,
  WORKFLOW_ENGINE_SETTING_CODE,
} from "@/src/modules/workflow/lib/workflow-engine-settings";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";
import { syncLeaveWorkflowDefinitions } from "@/src/modules/workflow/services/workflow-definitions";

export type RoutingFormState = { status: "idle" | "error" | "success"; message: string };

const ROUTING_PATH = "/people/leave/workflow/routing";

function text(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : null;
}

function dateValue(formData: FormData, key: string): Date | null {
  const value = text(formData, key);
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function audit(input: {
  userId: string;
  organizationId: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  oldValues?: Prisma.InputJsonValue;
  newValues?: Prisma.InputJsonValue;
  formData: FormData;
}) {
  const metadata = await getAuditRequestMetadata(input.formData);
  await prisma.auditEvent.create({
    data: {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "hr",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      description: input.description,
      oldValues: input.oldValues,
      newValues: input.newValues,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });
}

/** Active, non-Board user in the organisation (approver / delegate). */
async function usableUser(organizationId: string, userId: string | null) {
  if (!userId) return null;
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: { id: true, firstName: true, lastName: true, employee: { select: { id: true, workforceCategory: true } } },
  });
  if (!user || isBoardWorkforce(user.employee?.workforceCategory)) return null;
  return user;
}

/**
 * Engine switches. Making the engine authoritative changes who approves new
 * leave, so it needs leave.manage and a fresh two-step verification.
 */
export async function saveWorkflowEngineSettings(
  _previous: RoutingFormState,
  formData: FormData,
): Promise<RoutingFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const stepUp = await requireRecentMfa({ next: ROUTING_PATH });
  if (!stepUp.ok) return { status: "error", message: stepUp.message };
  const user = await requireCurrentUser();

  const next = parseWorkflowEngineSettings({
    leaveMode: text(formData, "leaveMode"),
    remindersEnabled: formData.get("remindersEnabled") === "on",
    escalationEnabled: formData.get("escalationEnabled") === "on",
    reminderAfterHours: Number(text(formData, "reminderAfterHours") ?? 48),
    escalateAfterHours: Number(text(formData, "escalateAfterHours") ?? 120),
  });
  const previous = await getWorkflowEngineSettings(user.organizationId);

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: user.organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } },
    select: { id: true, version: true },
  });
  const value = next as unknown as Prisma.InputJsonValue;
  const saved = existing
    ? await prisma.domainSetting.update({
        where: { id: existing.id },
        data: { value, version: existing.version + 1 },
        select: { id: true },
      })
    : await prisma.domainSetting.create({
        data: {
          organizationId: user.organizationId,
          settingCode: WORKFLOW_ENGINE_SETTING_CODE,
          moduleKey: "hr",
          name: "Workflow engine",
          dataType: "JSON",
          value,
        },
        select: { id: true },
      });

  if (next.leaveMode === "AUTHORITATIVE") {
    // Make sure every leave policy has its engine definition.
    await syncLeaveWorkflowDefinitions({ organizationId: user.organizationId, createdByUserId: user.id });
  }

  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "UPDATE",
    entityType: "DomainSetting",
    entityId: saved.id,
    description:
      previous.leaveMode !== next.leaveMode
        ? `Workflow engine for leave switched from ${previous.leaveMode} to ${next.leaveMode}.`
        : "Updated workflow engine reminder / escalation settings.",
    oldValues: previous as unknown as Prisma.InputJsonValue,
    newValues: next as unknown as Prisma.InputJsonValue,
    formData,
  });

  revalidatePath(ROUTING_PATH);
  return {
    status: "success",
    message:
      next.leaveMode === "AUTHORITATIVE"
        ? "Saved. New leave requests are now routed by the workflow engine."
        : "Saved. Leave routing stays as it is; the engine runs in shadow.",
  };
}

/**
 * Dated delegation or standing alternate. HR (leave.manage) may set one for
 * anyone; any approver may delegate their own approvals.
 */
export async function createWorkflowDelegation(
  _previous: RoutingFormState,
  formData: FormData,
): Promise<RoutingFormState> {
  const user = await requireCurrentUser();
  const actor = await requireActor("leave.manage");
  const isHr = actor.ok;

  const kind = text(formData, "kind") === "ALTERNATE" ? "ALTERNATE" : "DELEGATION";
  const fromUserId = isHr ? (text(formData, "fromUserId") ?? user.id) : user.id;
  const toUserId = text(formData, "toUserId");
  const startsOn = dateValue(formData, "startsOn");
  const endsOn = dateValue(formData, "endsOn");
  const reason = text(formData, "reason");

  if (!toUserId || !startsOn) return { status: "error", message: "Choose who receives the approvals and a start date." };
  if (kind === "DELEGATION" && !endsOn) return { status: "error", message: "A delegation needs an end date." };
  if (endsOn && endsOn < startsOn) return { status: "error", message: "The end date cannot be before the start date." };
  if (fromUserId === toUserId) return { status: "error", message: "Someone cannot delegate to themself." };

  const [from, to] = await Promise.all([
    usableUser(user.organizationId, fromUserId),
    usableUser(user.organizationId, toUserId),
  ]);
  if (!from || !to) {
    return { status: "error", message: "Both people must be active users. Board members cannot take part in leave approvals." };
  }

  const created = await prisma.workflowDelegation.create({
    data: {
      organizationId: user.organizationId,
      kind,
      fromUserId,
      toUserId,
      workflowKey: "leave",
      startsOn,
      endsOn,
      reason,
      createdByUserId: user.id,
    },
    select: { id: true },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "CREATE",
    entityType: "WorkflowDelegation",
    entityId: created.id,
    description: `${kind === "ALTERNATE" ? "Alternate approver" : "Delegation"}: ${from.firstName} ${from.lastName} → ${to.firstName} ${to.lastName}.`,
    newValues: { kind, fromUserId, toUserId, startsOn: startsOn.toISOString(), endsOn: endsOn?.toISOString() ?? null, reason },
    formData,
  });
  revalidatePath(ROUTING_PATH);
  revalidatePath("/people/leave/approvals");
  return { status: "success", message: kind === "ALTERNATE" ? "Alternate approver added." : "Delegation added." };
}

export async function revokeWorkflowDelegation(
  _previous: RoutingFormState,
  formData: FormData,
): Promise<RoutingFormState> {
  const user = await requireCurrentUser();
  const isHr = (await requireActor("leave.manage")).ok;
  const id = text(formData, "id");
  const row = id
    ? await prisma.workflowDelegation.findFirst({ where: { id, organizationId: user.organizationId, revokedAt: null } })
    : null;
  if (!row) return { status: "error", message: "That delegation was not found or is already ended." };
  if (!isHr && row.fromUserId !== user.id) return { status: "error", message: "You can only end your own delegations." };

  await prisma.workflowDelegation.update({
    where: { id: row.id },
    data: { revokedAt: new Date(), revokedByUserId: user.id },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "REVOKE",
    entityType: "WorkflowDelegation",
    entityId: row.id,
    description: "Ended a leave approval delegation.",
    oldValues: { fromUserId: row.fromUserId, toUserId: row.toUserId, kind: row.kind },
    formData,
  });
  revalidatePath(ROUTING_PATH);
  revalidatePath("/people/leave/approvals");
  return { status: "success", message: "Delegation ended." };
}

/** Person-level approver for one employee (first in the routing order). */
export async function createApproverOverride(
  _previous: RoutingFormState,
  formData: FormData,
): Promise<RoutingFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();

  const subjectEmployeeId = text(formData, "subjectEmployeeId");
  const approverUserId = text(formData, "approverUserId");
  const effectiveFrom = dateValue(formData, "effectiveFrom");
  const effectiveTo = dateValue(formData, "effectiveTo");
  const reason = text(formData, "reason");

  if (!subjectEmployeeId || !approverUserId || !effectiveFrom) {
    return { status: "error", message: "Choose the employee, their approver and a start date." };
  }
  if (!reason || reason.length < 10) {
    return { status: "error", message: "Give a reason of at least 10 characters. It is recorded in the audit log." };
  }
  if (effectiveTo && effectiveTo < effectiveFrom) {
    return { status: "error", message: "The end date cannot be before the start date." };
  }

  const [subject, approver] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: subjectEmployeeId, organizationId: user.organizationId, isArchived: false },
      select: { id: true, employeeNumber: true, workforceCategory: true, user: { select: { id: true } } },
    }),
    usableUser(user.organizationId, approverUserId),
  ]);
  if (!subject || isBoardWorkforce(subject.workforceCategory)) {
    return { status: "error", message: "Choose an HR-managed employee (Board members are payroll-only)." };
  }
  if (!approver) {
    return { status: "error", message: "The approver must be an active user who is not a Board member." };
  }
  if (approver.id === subject.user?.id || approver.employee?.id === subject.id) {
    return { status: "error", message: "An employee cannot approve their own leave." };
  }

  const created = await prisma.workflowApproverOverride.create({
    data: {
      organizationId: user.organizationId,
      subjectEmployeeId,
      approverUserId,
      workflowKey: "leave",
      effectiveFrom,
      effectiveTo,
      reason,
      createdByUserId: user.id,
    },
    select: { id: true },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "CREATE",
    entityType: "WorkflowApproverOverride",
    entityId: created.id,
    description: `Leave approver override for ${subject.employeeNumber}: ${approver.firstName} ${approver.lastName}.`,
    newValues: {
      subjectEmployeeId,
      approverUserId,
      effectiveFrom: effectiveFrom.toISOString(),
      effectiveTo: effectiveTo?.toISOString() ?? null,
      reason,
    },
    formData,
  });
  revalidatePath(ROUTING_PATH);
  return { status: "success", message: "Approver override added." };
}

export async function revokeApproverOverride(
  _previous: RoutingFormState,
  formData: FormData,
): Promise<RoutingFormState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const user = await requireCurrentUser();
  const id = text(formData, "id");
  const row = id
    ? await prisma.workflowApproverOverride.findFirst({
        where: { id, organizationId: user.organizationId, revokedAt: null },
      })
    : null;
  if (!row) return { status: "error", message: "That override was not found or is already ended." };

  await prisma.workflowApproverOverride.update({
    where: { id: row.id },
    data: { revokedAt: new Date(), revokedByUserId: user.id },
  });
  await audit({
    userId: user.id,
    organizationId: user.organizationId,
    action: "REVOKE",
    entityType: "WorkflowApproverOverride",
    entityId: row.id,
    description: "Ended a leave approver override.",
    oldValues: { subjectEmployeeId: row.subjectEmployeeId, approverUserId: row.approverUserId },
    formData,
  });
  revalidatePath(ROUTING_PATH);
  return { status: "success", message: "Override ended." };
}
