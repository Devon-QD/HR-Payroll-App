"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  DEFAULT_LEAVE_WORKFLOW_SETTINGS,
  isLeaveWorkflowMode,
  LEAVE_WORKFLOW_SETTING_CODE,
  leaveWorkflowRequiresFinalApprover,
  parseLeaveWorkflowSettings,
  toLeaveWorkflowSettingValue,
  type LeaveWorkflowSettings,
} from "@/src/modules/hr/lib/leave-workflow-settings";

export type LeaveWorkflowFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function saveLeaveWorkflowSettings(
  _previousState: LeaveWorkflowFormState,
  formData: FormData,
): Promise<LeaveWorkflowFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return {
      status: "error",
      message: actor.message,
    };
  }

  let user;

  try {
    user = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  const organizationId =
    user.employee?.organizationId ?? user.organizationId;

  const modeRaw = textValue(formData, "mode");
  const finalApproverPositionId = textValue(formData, "finalApproverPositionId");
  const ackOrderRaw = textValue(formData, "ackOrder");
  const requireAllAcksBeforeFinal =
    formData.get("requireAllAcksBeforeFinal") === "on" ||
    formData.get("requireAllAcksBeforeFinal") === "true";

  if (!isLeaveWorkflowMode(modeRaw)) {
    return {
      status: "error",
      message: "Select a valid leave approval mode.",
    };
  }

  if (
    leaveWorkflowRequiresFinalApprover(modeRaw) &&
    !finalApproverPositionId
  ) {
    return {
      status: "error",
      message:
        "Select the final approver position (for example, General Manager).",
    };
  }

  if (finalApproverPositionId) {
    const position = await prisma.position.findFirst({
      where: {
        id: finalApproverPositionId,
        isActive: true,
        department: {
          organizationId,
        },
      },
      select: { id: true },
    });

    if (!position) {
      return {
        status: "error",
        message: "We couldn't find the final approver position you chose. It may have been removed — refresh the page and choose again.",
      };
    }
  }

  const existing = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: LEAVE_WORKFLOW_SETTING_CODE,
      },
    },
    select: {
      id: true,
      value: true,
      version: true,
    },
  });

  const current = existing
    ? parseLeaveWorkflowSettings(existing.value)
    : { ...DEFAULT_LEAVE_WORKFLOW_SETTINGS };

  const nextSettings: LeaveWorkflowSettings = {
    mode: modeRaw,
    finalApproverPositionId: finalApproverPositionId || null,
    requireAllAcksBeforeFinal,
    ackOrder: ackOrderRaw === "SEQUENTIAL" ? "SEQUENTIAL" : "ANY",
    // Preserve per-category pipelines (or keep migrate/default from parse).
    categoryPipelines: current.categoryPipelines,
    categoryPipelinesSource: "stored",
  };
  const nextValue = toLeaveWorkflowSettingValue(nextSettings);

  const metadata = await getAuditRequestMetadata(formData);

  try {
    if (existing) {
      await prisma.domainSetting.update({
        where: { id: existing.id },
        data: {
          value: nextValue,
          version: existing.version + 1,
          status: ConfigurationStatus.ACTIVE,
          name: "Leave approval workflow",
          description:
            "Controls leave acknowledgement and approval. Includes per-category pipelines plus legacy mode fields. Final approver is a Position when required by legacy mode.",
          dataType: SettingDataType.JSON,
          moduleKey: "leave",
        },
      });
    } else {
      await prisma.domainSetting.create({
        data: {
          organizationId,
          settingCode: LEAVE_WORKFLOW_SETTING_CODE,
          moduleKey: "leave",
          name: "Leave approval workflow",
          description:
            "Controls leave acknowledgement and approval. Includes per-category pipelines plus legacy mode fields. Final approver is a Position when required by legacy mode.",
          dataType: SettingDataType.JSON,
          value: nextValue,
          status: ConfigurationStatus.ACTIVE,
        },
      });
    }

    await prisma.auditEvent.create({
      data: {
        userId: user.id,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "DomainSetting",
        entityId: LEAVE_WORKFLOW_SETTING_CODE,
        description: "Updated the earlier leave approval mode.",
        oldValues: {
          workflow: existing
            ? parseLeaveWorkflowSettings(existing.value)
            : DEFAULT_LEAVE_WORKFLOW_SETTINGS,
        },
        newValues: {
          workflow: nextSettings,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidatePath("/people/leave/workflow");
    revalidatePath("/administration/settings");
    revalidatePath("/people/leave");

    return {
      status: "success",
      message: "Leave workflow settings saved.",
    };
  } catch (error) {
    console.error("Unable to save leave workflow settings:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Leave workflow settings could not be saved.",
    };
  }
}
