"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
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
  // This form only knows the earlier modes. Switching to or from the
  // governance engine is done in Organisation & Governance.
  next.appraisalMode = previous.appraisalMode;
  if (previous.leaveMode === "GOVERNANCE") next.leaveMode = "GOVERNANCE";
  else if (next.leaveMode === "GOVERNANCE") next.leaveMode = previous.leaveMode;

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
  revalidatePath("/settings/approvals", "layout");
  return {
    status: "success",
    message:
      next.leaveMode === "GOVERNANCE"
        ? "Saved. New leave requests keep using the governance workflows."
        : next.leaveMode === "AUTHORITATIVE"
        ? "Saved. New leave requests are now routed by the workflow engine."
        : "Saved. Leave routing stays as it is; the engine runs in shadow.",
  };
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
  revalidatePath("/settings/approvals", "layout");
  return { status: "success", message: "Override ended." };
}
