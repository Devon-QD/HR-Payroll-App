"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { canChangeProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import {
  createStoredFileRecord,
  sha256Hex,
} from "@/src/modules/hr/lib/create-stored-file-record";
import {
  PROFILE_PHOTO_MAX_BYTES,
  PROFILE_PHOTO_MIME_TYPES,
  storeProfilePhotoFile,
} from "@/src/modules/hr/lib/profile-photo";

export type ProfilePhotoActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function revalidatePhotoPaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}`, "layout");
  revalidatePath("/me", "layout");
  revalidatePath("/people");
}

async function loadTarget(employeeId: string) {
  return prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      workforceCategory: true,
      profilePhoto: { select: { id: true, storedFileId: true } },
    },
  });
}

/** Upload or replace a photo. The browser has already cropped it square. */
export async function uploadProfilePhoto(
  _previous: ProfilePhotoActionState,
  formData: FormData,
): Promise<ProfilePhotoActionState> {
  const session = await requireActor();
  if (!session.ok) {
    return { status: "error", message: session.message };
  }
  const capabilities = session.actor;
  const employeeId = String(formData.get("employeeId") ?? "").trim();
  const file = formData.get("photo");

  if (!employeeId) {
    return { status: "error", message: "Employee is required." };
  }
  if (!(file instanceof File) || file.size <= 0) {
    return { status: "error", message: "Choose a photo to upload." };
  }
  if (!PROFILE_PHOTO_MIME_TYPES.has(file.type)) {
    return { status: "error", message: "Photos must be JPEG, PNG or WebP images." };
  }
  if (file.size > PROFILE_PHOTO_MAX_BYTES) {
    return { status: "error", message: "The cropped photo must be 2 MB or smaller." };
  }

  const employee = await loadTarget(employeeId);
  if (!employee) {
    return { status: "error", message: "Employee not found." };
  }

  const allowed = await canChangeProfilePhoto({
    capabilities,
    employeeId,
    organizationId: employee.organizationId,
    isBoardMember: employee.workforceCategory === "BOARD",
  });
  if (!allowed) {
    return { status: "error", message: "You can't change this photo." };
  }

  const audit = await getAuditRequestMetadata(formData);

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const stored = await storeProfilePhotoFile({
      organizationId: employee.organizationId,
      employeeId,
      file: new File([bytes], file.name || "photo", { type: file.type }),
    });
    const previousFileId = employee.profilePhoto?.storedFileId ?? null;

    await prisma.$transaction(async (tx) => {
      const storedFileId = await createStoredFileRecord(
        {
          organizationId: employee.organizationId,
          meta: stored,
          uploadedByUserId: capabilities.userId,
          checksumSha256: sha256Hex(bytes),
          replacesFileId: previousFileId,
        },
        tx,
      );

      await tx.employeeProfilePhoto.upsert({
        where: { employeeId },
        create: {
          organizationId: employee.organizationId,
          employeeId,
          storedFileId,
          uploadedByUserId: capabilities.userId,
        },
        update: { storedFileId, uploadedByUserId: capabilities.userId },
      });

      await tx.auditEvent.create({
        data: {
          userId: capabilities.userId,
          organizationId: employee.organizationId,
          moduleKey: "hr",
          action: previousFileId
            ? "EMPLOYEE_PHOTO_REPLACED"
            : "EMPLOYEE_PHOTO_UPLOADED",
          entityType: "Employee",
          entityId: employeeId,
          description: `${previousFileId ? "Replaced" : "Uploaded"} the profile photo for ${employee.employeeNumber}.`,
          oldValues: previousFileId ? { storedFileId: previousFileId } : undefined,
          newValues: { storedFileId, fileSize: stored.fileSize },
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
        },
      });
    });
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "Unable to save the photo.",
    };
  }

  revalidatePhotoPaths(employeeId);
  return { status: "success", message: "Photo saved." };
}

/**
 * Remove the current photo. Only the photo link row is deleted; the stored
 * image stays in the file store as history.
 */
export async function removeProfilePhoto(
  _previous: ProfilePhotoActionState,
  formData: FormData,
): Promise<ProfilePhotoActionState> {
  const session = await requireActor();
  if (!session.ok) {
    return { status: "error", message: session.message };
  }
  const capabilities = session.actor;
  const employeeId = String(formData.get("employeeId") ?? "").trim();
  const employee = employeeId ? await loadTarget(employeeId) : null;

  if (!employee) {
    return { status: "error", message: "Employee not found." };
  }
  if (!employee.profilePhoto) {
    return { status: "success", message: "There is no photo to remove." };
  }

  const allowed = await canChangeProfilePhoto({
    capabilities,
    employeeId,
    organizationId: employee.organizationId,
    isBoardMember: employee.workforceCategory === "BOARD",
  });
  if (!allowed) {
    return { status: "error", message: "You can't change this photo." };
  }

  const audit = await getAuditRequestMetadata(formData);
  const photo = employee.profilePhoto;

  await prisma.$transaction([
    prisma.employeeProfilePhoto.delete({ where: { id: photo.id } }),
    prisma.auditEvent.create({
      data: {
        userId: capabilities.userId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "EMPLOYEE_PHOTO_REMOVED",
        entityType: "Employee",
        entityId: employeeId,
        description: `Removed the profile photo for ${employee.employeeNumber}.`,
        oldValues: { storedFileId: photo.storedFileId },
        ipAddress: audit.ipAddress,
        userAgent: audit.userAgent,
      },
    }),
  ]);

  revalidatePhotoPaths(employeeId);
  return { status: "success", message: "Photo removed." };
}
