"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { unstable_rethrow } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getLeaveCategoryPipelines } from "@/src/modules/hr/data/leave-category-pipeline-server";
import {
  cloneLeaveCategoryPipelines,
  parseLeaveCategoryPipelines,
  type LeaveCategoryPipelines,
} from "@/src/modules/hr/lib/leave-category-pipeline-api";

export type LeaveWorkflowProfileFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

/** @deprecated Prefer LeaveWorkflowProfileFormState — kept for raced UI imports. */
export type LeaveWorkflowProfileActionState = LeaveWorkflowProfileFormState;

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parsePipelinesPayload(raw: string): LeaveCategoryPipelines | null {
  if (!raw) {
    return null;
  }
  try {
    return parseLeaveCategoryPipelines(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

async function requireLeaveManageOrg() {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) {
    return { ok: false as const, message: actor.message };
  }

  try {
    const user = await requireCurrentUser();
    const organizationId =
      user.employee?.organizationId ?? user.organizationId;
    if (!organizationId) {
      return {
        ok: false as const,
        message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
      };
    }
    return {
      ok: true as const,
      actorUserId: actor.actor.userId,
      organizationId,
    };
  } catch (error) {
    return {
      ok: false as const,
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }
}

export async function createLeaveWorkflowProfile(
  _previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const gate = await requireLeaveManageOrg();
  if (!gate.ok) {
    return { status: "error", message: gate.message };
  }

  const name = textValue(formData, "name");
  const description = nullableText(formData, "description");
  const cloneFromOrg = textValue(formData, "cloneFromOrg") === "1";
  const pipelines =
    parsePipelinesPayload(textValue(formData, "categoryPipelinesJson")) ??
    (cloneFromOrg
      ? cloneLeaveCategoryPipelines(
          await getLeaveCategoryPipelines(gate.organizationId),
        )
      : null);

  const fieldErrors: Record<string, string> = {};
  if (name.length < 2) {
    fieldErrors.name = "Enter a profile name (at least 2 characters).";
  }
  if (!pipelines) {
    fieldErrors.categoryPipelinesJson =
      "Provide category pipelines or clone from organization defaults.";
  }

  if (Object.keys(fieldErrors).length > 0 || !pipelines) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const created = await prisma.leaveWorkflowProfile.create({
      data: {
        organizationId: gate.organizationId,
        name,
        description,
        categoryPipelines: pipelines as unknown as Prisma.InputJsonValue,
        isActive: true,
      },
    });

    await recordAuditEvent(prisma, {
      userId: gate.actorUserId,
      organizationId: gate.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "LeaveWorkflowProfile",
      entityId: created.id,
      description: `Created leave workflow profile “${created.name}”.`,
      newValues: {
        name: created.name,
        description: created.description,
        isActive: created.isActive,
      },
      ...metadata,
    });

    revalidatePath("/people/leave/workflow");
    revalidatePath("/people/leave/workflow/profiles");
    redirect(`/people/leave/workflow/profiles/${created.id}`);
  } catch (error: unknown) {
    unstable_rethrow(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        status: "error",
        message: "A profile with this name already exists.",
        fieldErrors: { name: "Choose a different name." },
      };
    }
    console.error("Unable to create leave workflow profile:", error);
    return {
      status: "error",
      message: "The leave workflow profile could not be created.",
    };
  }
}

/**
 * Creates a named profile by cloning org category pipelines.
 * Alias for raced UI that expected this name; forces cloneFromOrg.
 */
export async function createLeaveWorkflowProfileFromOrgDefaults(
  previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const next = new FormData();
  formData.forEach((value, key) => {
    next.append(key, value);
  });
  next.set("cloneFromOrg", "1");
  return createLeaveWorkflowProfile(previousState, next);
}

export async function updateLeaveWorkflowProfile(
  _previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const gate = await requireLeaveManageOrg();
  if (!gate.ok) {
    return { status: "error", message: gate.message };
  }

  const id = textValue(formData, "id");
  const name = textValue(formData, "name");
  const description = nullableText(formData, "description");
  const isActive = textValue(formData, "isActive") !== "0";
  const pipelines = parsePipelinesPayload(
    textValue(formData, "categoryPipelinesJson"),
  );

  const fieldErrors: Record<string, string> = {};
  if (!id) {
    fieldErrors.id = "Something went wrong opening this setting. Refresh the page and try again.";
  }
  if (name.length < 2) {
    fieldErrors.name = "Enter a profile name (at least 2 characters).";
  }
  if (!pipelines) {
    fieldErrors.categoryPipelinesJson = "Category pipelines are required.";
  }

  if (Object.keys(fieldErrors).length > 0 || !pipelines) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const current = await prisma.leaveWorkflowProfile.findFirst({
    where: { id, organizationId: gate.organizationId },
  });

  if (!current) {
    return {
      status: "error",
      message: "The leave workflow profile no longer exists.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const updated = await prisma.leaveWorkflowProfile.update({
      where: { id },
      data: {
        name,
        description,
        isActive,
        categoryPipelines: pipelines as unknown as Prisma.InputJsonValue,
      },
    });

    await recordAuditEvent(prisma, {
      userId: gate.actorUserId,
      organizationId: gate.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "LeaveWorkflowProfile",
      entityId: updated.id,
      description: `Updated leave workflow profile “${updated.name}”.`,
      oldValues: {
        name: current.name,
        description: current.description,
        isActive: current.isActive,
      },
      newValues: {
        name: updated.name,
        description: updated.description,
        isActive: updated.isActive,
      },
      ...metadata,
    });

    revalidatePath("/people/leave/workflow");
    revalidatePath("/people/leave/workflow/profiles");
    revalidatePath(`/people/leave/workflow/profiles/${id}`);
    return {
      status: "success",
      message: "Leave workflow profile saved.",
    };
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        status: "error",
        message: "A profile with this name already exists.",
        fieldErrors: { name: "Choose a different name." },
      };
    }
    console.error("Unable to update leave workflow profile:", error);
    return {
      status: "error",
      message: "The leave workflow profile could not be saved.",
    };
  }
}

export async function assignEmployeeLeaveWorkflowProfile(
  _previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  let organizationId: string | null = null;
  try {
    const user = await requireCurrentUser();
    organizationId = user.employee?.organizationId ?? user.organizationId;
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const employeeId = textValue(formData, "employeeId");
  const profileIdRaw = textValue(formData, "leaveWorkflowProfileId");
  const profileId = profileIdRaw.length > 0 ? profileIdRaw : null;

  if (!employeeId) {
    return { status: "error", message: "Something went wrong opening this employee's record. Refresh the page and try again." };
  }

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      leaveWorkflowProfileId: true,
    },
  });

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (profileId) {
    const profile = await prisma.leaveWorkflowProfile.findFirst({
      where: {
        id: profileId,
        organizationId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!profile) {
      return {
        status: "error",
        message: "Select an active leave workflow profile.",
      };
    }
  }

  const metadata = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (transaction) => {
    await transaction.employee.update({
      where: { id: employeeId },
      data: { leaveWorkflowProfileId: profileId },
    });

    await recordAuditEvent(transaction, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Employee",
      entityId: employeeId,
      description: `Updated leave workflow profile for ${employee.employeeNumber} — ${employee.firstName} ${employee.lastName}.`,
      oldValues: {
        leaveWorkflowProfileId: employee.leaveWorkflowProfileId,
      },
      newValues: {
        leaveWorkflowProfileId: profileId,
      },
      ...metadata,
    });
  });

  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath(`/people/employees/${employeeId}/edit`);
  return {
    status: "success",
    message: profileId
      ? "Leave workflow profile assigned."
      : "Employee will use organization / position defaults.",
  };
}

/**
 * Set or clear a position’s default leave workflow profile.
 * Employees without a personal override inherit this (else org pipelines).
 */
export async function assignPositionLeaveWorkflowProfile(
  _previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  let organizationId: string | null = null;
  try {
    const user = await requireCurrentUser();
    organizationId = user.employee?.organizationId ?? user.organizationId;
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const positionId = textValue(formData, "positionId");
  const profileIdRaw = textValue(formData, "leaveWorkflowProfileId");
  const profileId = profileIdRaw.length > 0 ? profileIdRaw : null;

  if (!positionId) {
    return { status: "error", message: "Something went wrong opening this position. Refresh the page and try again." };
  }

  const position = await prisma.position.findFirst({
    where: {
      id: positionId,
      department: { organizationId },
    },
    select: {
      id: true,
      title: true,
      defaultLeaveWorkflowProfileId: true,
    },
  });

  if (!position) {
    return { status: "error", message: "We couldn't find this position. It may have been deleted — refresh the page." };
  }

  if (profileId) {
    const profile = await prisma.leaveWorkflowProfile.findFirst({
      where: {
        id: profileId,
        organizationId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!profile) {
      return {
        status: "error",
        message: "Select an active leave workflow profile.",
      };
    }
  }

  const metadata = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (transaction) => {
    await transaction.position.update({
      where: { id: positionId },
      data: { defaultLeaveWorkflowProfileId: profileId },
    });

    await recordAuditEvent(transaction, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Position",
      entityId: positionId,
      description: `Updated default leave workflow profile for position “${position.title}”.`,
      oldValues: {
        defaultLeaveWorkflowProfileId: position.defaultLeaveWorkflowProfileId,
      },
      newValues: {
        defaultLeaveWorkflowProfileId: profileId,
      },
      ...metadata,
    });
  });

  revalidatePath(`/people/structure/positions/${positionId}`);
  revalidatePath(`/people/structure/positions/${positionId}/edit`);
  revalidatePath("/people/structure/chart");
  revalidatePath("/people/leave/workflow/profiles");

  return {
    status: "success",
    message: profileId
      ? "Position leave workflow default saved."
      : "Position will use organization leave workflow defaults.",
  };
}

/**
 * Hard-deletes a leave workflow profile.
 *
 * If employees or positions still reference it, their FKs are cleared first
 * (`Employee.leaveWorkflowProfileId` / `Position.defaultLeaveWorkflowProfileId`)
 * so they fall back to org / remaining position defaults. Prefer deactivating
 * (`isActive`) when the profile should stay in history.
 */
export async function deleteLeaveWorkflowProfile(
  _previousState: LeaveWorkflowProfileFormState,
  formData: FormData,
): Promise<LeaveWorkflowProfileFormState> {
  const gate = await requireLeaveManageOrg();
  if (!gate.ok) {
    return { status: "error", message: gate.message };
  }

  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };

  const id = textValue(formData, "id");
  if (!id) {
    return { status: "error", message: "Something went wrong opening this setting. Refresh the page and try again." };
  }

  const profile = await prisma.leaveWorkflowProfile.findFirst({
    where: { id, organizationId: gate.organizationId },
    select: {
      id: true,
      name: true,
      description: true,
      isActive: true,
      _count: {
        select: {
          employees: true,
          defaultForPositions: true,
        },
      },
    },
  });

  if (!profile) {
    return {
      status: "error",
      message: "The leave workflow profile no longer exists.",
    };
  }

  const employeeCount = profile._count.employees;
  const positionCount = profile._count.defaultForPositions;
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      if (employeeCount > 0) {
        await transaction.employee.updateMany({
          where: {
            organizationId: gate.organizationId,
            leaveWorkflowProfileId: id,
          },
          data: { leaveWorkflowProfileId: null },
        });
      }

      if (positionCount > 0) {
        // Profile ids are globally unique; FK clear is scoped by that id.
        await transaction.position.updateMany({
          where: { defaultLeaveWorkflowProfileId: id },
          data: { defaultLeaveWorkflowProfileId: null },
        });
      }

      await transaction.leaveWorkflowProfile.delete({
        where: { id },
      });

      await recordAuditEvent(transaction, {
        userId: gate.actorUserId,
        organizationId: gate.organizationId,
        moduleKey: "hr",
        action: "DELETE",
        entityType: "LeaveWorkflowProfile",
        entityId: profile.id,
        description: `Deleted leave workflow profile “${profile.name}”.`,
        oldValues: {
          name: profile.name,
          description: profile.description,
          isActive: profile.isActive,
          clearedEmployeeAssignments: employeeCount,
          clearedPositionDefaults: positionCount,
        },
        ...metadata,
      });
    });

    revalidatePath("/people/leave/workflow");
    revalidatePath("/people/leave/workflow/profiles");
    revalidatePath(`/people/leave/workflow/profiles/${id}`);

    return {
      status: "success",
      message:
        employeeCount > 0 || positionCount > 0
          ? `Deleted “${profile.name}”. Cleared ${employeeCount} employee assignment${employeeCount === 1 ? "" : "s"} and ${positionCount} position default${positionCount === 1 ? "" : "s"}.`
          : `Deleted leave workflow profile “${profile.name}”.`,
    };
  } catch (error: unknown) {
    console.error("Unable to delete leave workflow profile:", error);
    return {
      status: "error",
      message: "The leave workflow profile could not be deleted.",
    };
  }
}

/** @deprecated Prefer assignEmployeeLeaveWorkflowProfile — kept for raced UI imports. */
export const assignLeaveWorkflowProfileToEmployee =
  assignEmployeeLeaveWorkflowProfile;
