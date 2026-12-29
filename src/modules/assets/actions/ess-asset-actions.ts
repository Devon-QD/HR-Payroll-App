"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { lockAssetCustody } from "@/src/modules/assets/lib/asset-custody";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { notifyDamageReported } from "@/src/modules/assets/services/notify-damage-reported";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import {
  ASSETS_ESS_MUTATION_CAPABILITY,
  canAcknowledgeAssetReceipt,
  canReportAssetDamage,
  isEssDamageCondition,
} from "@/src/modules/assets/lib/ess-asset-actions-policy";

export type EssAssetFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function revalidateEssAssetPaths(assetId: string, employeeId: string) {
  revalidatePath("/assets");
  revalidatePath(`/assets/${assetId}`);
  revalidatePath("/me/assets");
  revalidatePath(`/me/assets/${assetId}`);
  revalidatePath(`/people/employees/${employeeId}/assets`);
}

async function loadOwnOpenCustody(input: {
  organizationId: string;
  assetId: string;
  employeeId: string;
}) {
  const asset = await prisma.asset.findFirst({
    where: {
      id: input.assetId,
      organizationId: input.organizationId,
      archivedAt: null,
      assignedEmployeeId: input.employeeId,
    },
    select: {
      id: true,
      assetNumber: true,
      status: true,
      condition: true,
      assignedEmployeeId: true,
      locationId: true,
      category: true,
      categoryDefinitionId: true,
      responsibleDepartmentId: true,
      assignedEmployee: { select: { firstName: true, lastName: true, preferredName: true } },
    },
  });

  if (!asset) {
    return null;
  }

  const openAssignment = await prisma.assetAssignment.findFirst({
    where: {
      assetId: asset.id,
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      returnedAt: null,
    },
    select: {
      id: true,
      employeeId: true,
      receiptAcknowledgedAt: true,
    },
  });

  if (!openAssignment) {
    return null;
  }

  return { asset, openAssignment };
}

export async function acknowledgeAssetReceipt(
  _previousState: EssAssetFormState,
  formData: FormData,
): Promise<EssAssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireActor(ASSETS_ESS_MUTATION_CAPABILITY);
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  if (!actor.actor.employeeId) {
    return {
      status: "error",
      message: "Your account is not linked to an employee record.",
    };
  }

  const assetId = textValue(formData, "assetId");
  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const custody = await loadOwnOpenCustody({
    organizationId,
    assetId,
    employeeId: actor.actor.employeeId,
  });

  if (!custody) {
    return {
      status: "error",
      message: "That asset is not currently assigned to you.",
    };
  }

  const { asset, openAssignment } = custody;

  if (
    !canAcknowledgeAssetReceipt({
      hasProfileViewOwn: true,
      sessionEmployeeId: actor.actor.employeeId,
      assetAssignedEmployeeId: asset.assignedEmployeeId,
      openAssignmentEmployeeId: openAssignment.employeeId,
      receiptAcknowledgedAt: openAssignment.receiptAcknowledgedAt,
    })
  ) {
    if (openAssignment.receiptAcknowledgedAt) {
      return {
        status: "success",
        message: "Receipt already acknowledged for this assignment.",
      };
    }
    return {
      status: "error",
      message: "You cannot acknowledge receipt for this asset.",
    };
  }

  const audit = await getAuditRequestMetadata(formData);
  const acknowledgedAt = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);

      const stillOpen = await tx.assetAssignment.findFirst({
        where: {
          id: openAssignment.id,
          returnedAt: null,
          employeeId: actor.actor.employeeId,
        },
        select: { id: true, receiptAcknowledgedAt: true },
      });

      if (!stillOpen) {
        throw new Error("CUSTODY_CHANGED");
      }

      if (stillOpen.receiptAcknowledgedAt) {
        return;
      }

      await tx.assetAssignment.update({
        where: { id: stillOpen.id },
        data: {
          receiptAcknowledgedAt: acknowledgedAt,
          receiptAcknowledgedByUserId: actor.actor.userId,
        },
      });

      const report = await tx.assetEssReport.create({
        data: {
          organizationId,
          assetId: asset.id,
          assignmentId: stillOpen.id,
          employeeId: actor.actor.employeeId!,
          reportType: "RECEIPT_ACKNOWLEDGEMENT",
          notes: nullableText(formData, "notes"),
          reportedByUserId: actor.actor.userId,
        },
      });

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_RECEIPT_ACKNOWLEDGED",
          entityType: "Asset",
          entityId: asset.id,
          description: `Employee acknowledged receipt of ${asset.assetNumber}.`,
          newValues: {
            assignmentId: stillOpen.id,
            reportId: report.id,
            receiptAcknowledgedAt: acknowledgedAt.toISOString(),
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    if (error instanceof Error && error.message === "CUSTODY_CHANGED") {
      return {
        status: "error",
        message: "Someone else changed who has this asset. Refresh the page and try again.",
      };
    }
    throw error;
  }

  revalidateEssAssetPaths(asset.id, actor.actor.employeeId);
  return {
    status: "success",
    message: "Receipt acknowledged. Thank you.",
  };
}

export async function reportAssetDamage(
  _previousState: EssAssetFormState,
  formData: FormData,
): Promise<EssAssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireActor(ASSETS_ESS_MUTATION_CAPABILITY);
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  if (!actor.actor.employeeId) {
    return {
      status: "error",
      message: "Your account is not linked to an employee record.",
    };
  }

  const assetId = textValue(formData, "assetId");
  const notes = nullableText(formData, "notes");
  const conditionRaw = textValue(formData, "condition");
  const markInRepair = textValue(formData, "markInRepair") === "on";

  const fieldErrors: Record<string, string> = {};
  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }
  if (!isEssDamageCondition(conditionRaw)) {
    fieldErrors.condition = "Select the current condition.";
  }
  if (!notes || notes.length < 8) {
    fieldErrors.notes = "Describe the damage (at least 8 characters).";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const custody = await loadOwnOpenCustody({
    organizationId,
    assetId,
    employeeId: actor.actor.employeeId,
  });

  if (!custody) {
    return {
      status: "error",
      message: "That asset is not currently assigned to you.",
    };
  }

  const { asset, openAssignment } = custody;

  if (
    !canReportAssetDamage({
      hasProfileViewOwn: true,
      sessionEmployeeId: actor.actor.employeeId,
      assetAssignedEmployeeId: asset.assignedEmployeeId,
      openAssignmentEmployeeId: openAssignment.employeeId,
      assetStatus: asset.status,
    })
  ) {
    return {
      status: "error",
      message: "You cannot report damage for this asset.",
    };
  }

  const condition = conditionRaw as "GOOD" | "FAIR" | "POOR";
  const audit = await getAuditRequestMetadata(formData);
  const previousCondition = asset.condition;
  const previousStatus = asset.status;
  const nextStatus = markInRepair ? ("IN_REPAIR" as const) : asset.status;
  let reportId: string;

  try {
    reportId = await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);

      const stillOpen = await tx.assetAssignment.findFirst({
        where: {
          id: openAssignment.id,
          returnedAt: null,
          employeeId: actor.actor.employeeId,
        },
        select: { id: true },
      });

      if (!stillOpen) {
        throw new Error("CUSTODY_CHANGED");
      }

      await tx.asset.update({
        where: { id: asset.id },
        data: {
          condition,
          status: nextStatus,
        },
      });

      const report = await tx.assetEssReport.create({
        data: {
          organizationId,
          assetId: asset.id,
          assignmentId: stillOpen.id,
          employeeId: actor.actor.employeeId!,
          reportType: "DAMAGE",
          conditionReported: condition,
          markedInRepair: markInRepair,
          notes,
          reportedByUserId: actor.actor.userId,
        },
      });

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_DAMAGE_REPORTED",
          entityType: "Asset",
          entityId: asset.id,
          description: `Employee reported damage on ${asset.assetNumber} (${previousCondition} → ${condition}${
            markInRepair ? "; marked in repair" : ""
          }).`,
          oldValues: {
            condition: previousCondition,
            status: previousStatus,
          },
          newValues: {
            condition,
            status: nextStatus,
            assignmentId: stillOpen.id,
            reportId: report.id,
            markedInRepair: markInRepair,
            notes,
          },
          ...audit,
        },
      });
      return report.id;
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    if (error instanceof Error && error.message === "CUSTODY_CHANGED") {
      return {
        status: "error",
        message: "Someone else changed who has this asset. Refresh the page and try again.",
      };
    }
    throw error;
  }

  const told = await notifyDamageReported({
    organizationId,
    reportId,
    reporterUserId: actor.actor.userId,
    reporterName: asset.assignedEmployee ? employeeDisplayName(asset.assignedEmployee) : "The person who has it",
    asset,
    needsRepair: markInRepair,
    condition: labelAssetEnum(condition),
    notes: notes!,
  });

  revalidateEssAssetPaths(asset.id, actor.actor.employeeId);
  return {
    status: "success",
    message: `${markInRepair ? "Damage reported and marked for repair." : "Damage reported."} ${
      told > 0 ? "The people who look after it have been told." : "It is saved, but nobody is set to be told about it. Please tell your asset officer."
    }`,
  };
}
