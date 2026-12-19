"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { deleteStoredFile, formatStoredFileMaxBytesLabel } from "@/src/lib/stored-file";
import { assertCleanUpload } from "@/src/lib/virus-scan";
import {
  isRateLimited,
  recordRateLimitHit,
  type RateLimitRule,
} from "@/src/modules/auth/services/auth-rate-limit";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { canChangeProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import {
  createStoredFileRecord,
  sha256Hex,
} from "@/src/modules/hr/lib/create-stored-file-record";
import {
  profilePhotoMaxUploadBytes,
  pruneProfilePhotoVariants,
  resolveProfilePhotoAbsolutePath,
  storeProfilePhotoFile,
} from "@/src/modules/hr/lib/profile-photo";
import {
  ProfilePhotoRejectedError,
  sanitizeProfilePhoto,
} from "@/src/modules/hr/lib/profile-photo-image";

/** Photo saves / removals per signed-in user (each save decodes an image). */
const PROFILE_PHOTO_CHANGE_RULE: RateLimitRule = {
  limit: 20,
  windowSeconds: 15 * 60,
};

export type ProfilePhotoActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function revalidatePhotoPaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}`, "layout");
  revalidatePath("/me", "layout");
  revalidatePath("/people");
}

/** Background the person chose in the cropper (recorded in the audit). */
function backgroundChoice(formData: FormData): string {
  const value = String(formData.get("background") ?? "original");
  return /^[a-z-]{1,20}$/.test(value) ? value : "original";
}

/**
 * The employee, only when they belong to the actor's organisation (a
 * guessed id from another organisation reads as "not found").
 */
async function loadTarget(employeeId: string, actorUserId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { organizationId: true },
  });
  if (!actor) return null;
  return prisma.employee.findFirst({
    where: { id: employeeId, organizationId: actor.organizationId },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      workforceCategory: true,
      profilePhoto: { select: { id: true, storedFileId: true } },
    },
  });
}

async function overPhotoLimit(userId: string): Promise<boolean> {
  const key = `profile-photo:user:${userId}`;
  if (await isRateLimited([{ key, rule: PROFILE_PHOTO_CHANGE_RULE }])) {
    return true;
  }
  await recordRateLimitHit(key, PROFILE_PHOTO_CHANGE_RULE);
  return false;
}

const TOO_MANY = "Too many photo changes in a short time. Try again in a few minutes.";

/**
 * Upload or replace a photo. The browser has already cropped it; the server
 * still treats the bytes as untrusted: signature check, size and pixel
 * limits, virus scan, full decode and re-encode without metadata. The new
 * file is written under its own key and only linked once everything has
 * passed, so a failed upload never touches the current photo.
 */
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
    return { status: "error", message: "Something went wrong opening this employee's record. Refresh the page and try again." };
  }
  if (!(file instanceof File) || file.size <= 0) {
    return { status: "error", message: "Choose a photo to upload." };
  }
  const maxBytes = profilePhotoMaxUploadBytes();
  if (file.size > maxBytes) {
    return {
      status: "error",
      message: `Photos must be ${formatStoredFileMaxBytesLabel(maxBytes)} or smaller.`,
    };
  }

  const employee = await loadTarget(employeeId, capabilities.userId);
  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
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
  if (await overPhotoLimit(capabilities.userId)) {
    return { status: "error", message: TOO_MANY };
  }

  const audit = await getAuditRequestMetadata(formData);
  const previousFileId = employee.profilePhoto?.storedFileId ?? null;
  let storedKey: string | null = null;

  try {
    const original = Buffer.from(await file.arrayBuffer());
    if (original.byteLength > maxBytes) {
      return { status: "error", message: "That photo is too large." };
    }
    await assertCleanUpload(original);
    const clean = await sanitizeProfilePhoto(original);
    const bytes = clean.data;
    const stored = await storeProfilePhotoFile({
      organizationId: employee.organizationId,
      employeeId,
      file: new File([new Uint8Array(bytes)], "photo.jpg", { type: clean.mimeType }),
    });
    storedKey = stored.storageKey;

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
          newValues: {
            storedFileId,
            fileSize: stored.fileSize,
            width: clean.width,
            height: clean.height,
            background: backgroundChoice(formData),
          },
          ipAddress: audit.ipAddress,
          userAgent: audit.userAgent,
        },
      });
    });
  } catch (error) {
    // Nothing was linked: drop the new file so it doesn't linger.
    if (storedKey) {
      await deleteStoredFile(storedKey, resolveProfilePhotoAbsolutePath).catch(
        () => undefined,
      );
    }
    if (error instanceof ProfilePhotoRejectedError) {
      return { status: "error", message: error.message };
    }
    if (error instanceof Error && /virus scanner|blocked/i.test(error.message)) {
      return { status: "error", message: error.message };
    }
    console.error("Profile photo upload failed:", error);
    return { status: "error", message: "The photo couldn't be saved. Please try again." };
  }

  // Resized copies of the old photo are no longer needed (the old file
  // itself stays as history in the file store).
  await pruneProfilePhotoVariants({
    organizationId: employee.organizationId,
    employeeId,
    keepStoredFileId: null,
  });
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
  const employee = employeeId
    ? await loadTarget(employeeId, capabilities.userId)
    : null;

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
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
  if (await overPhotoLimit(capabilities.userId)) {
    return { status: "error", message: TOO_MANY };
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

  await pruneProfilePhotoVariants({
    organizationId: employee.organizationId,
    employeeId,
    keepStoredFileId: null,
  });
  revalidatePhotoPaths(employeeId);
  return { status: "success", message: "Photo removed." };
}
