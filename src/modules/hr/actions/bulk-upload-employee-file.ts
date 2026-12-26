"use server";

import { refresh, revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  type EmployeeFileChecklistItemType,
  checklistCredentialDefaultName,
  checklistItemLabel,
  supportsCredentialUpload,
  supportsDirectAttachment,
  type CredentialChecklistItemType,
} from "@/src/modules/hr/lib/employee-file-checklist";
import {
  bulkUploadFieldName,
  parseBulkUploadItemType,
} from "@/src/modules/hr/lib/employee-file-bulk-upload";
import {
  deleteEmployeeFileAttachment,
  storeEmployeeFileAttachment,
} from "@/src/modules/hr/lib/store-employee-file-attachment";
import {
  packSlotsFromItems,
  resolveEmployeeFilePack,
} from "@/src/modules/hr/services/employee-file-packs";

export type BulkUploadActionState = {
  status: "idle" | "error" | "success";
  message: string;
  uploadedCount: number;
  errors: Array<{ itemType: string; message: string }>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateChecklistPaths(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}/documents`);
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/me/documents");
  revalidatePath("/me");
  refresh();
}

type ManagedEmployee = {
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  employeeNumber: string;
};

async function requireManageEmployee(employeeId: string) {
  const actor = await requireActor("people.manage");

  if (!actor.ok) {
    return { ok: false as const, message: actor.message };
  }

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      firstName: true,
      lastName: true,
      employeeNumber: true,
      fileFrozenAt: true,
      workforceCategory: true,
      contracts: {
        where: { isCurrent: true },
        select: { contractType: true },
        take: 1,
        orderBy: { startDate: "desc" },
      },
    },
  });

  if (!employee) {
    return { ok: false as const, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (employee.fileFrozenAt) {
    return {
      ok: false as const,
      message: "This employee file is frozen and cannot accept uploads.",
    };
  }

  return {
    ok: true as const,
    userId: actor.actor.userId,
    employee,
  };
}

async function uploadCredentialSlot(input: {
  employee: ManagedEmployee;
  itemType: CredentialChecklistItemType;
  file: File;
}) {
  const credentialName = checklistCredentialDefaultName(input.itemType);
  let previousCredentialStorageKey: string | null = null;

  await prisma.$transaction(async (transaction) => {
    const existingChecklist =
      await transaction.employeeFileChecklistItem.findUnique({
        where: {
          employeeId_itemType: {
            employeeId: input.employee.id,
            itemType: input.itemType,
          },
        },
        select: { credentialId: true },
      });

    let credentialId = existingChecklist?.credentialId ?? null;

    if (credentialId) {
      const existing = await transaction.employeeCredential.findFirst({
        where: { id: credentialId, employeeId: input.employee.id },
        select: { id: true, storageKey: true },
      });
      if (!existing) {
        credentialId = null;
      } else {
        previousCredentialStorageKey = existing.storageKey;
      }
    }

    if (!credentialId) {
      const namedMatch = await transaction.employeeCredential.findFirst({
        where: {
          employeeId: input.employee.id,
          name: credentialName,
          renewedById: null,
        },
        select: { id: true, storageKey: true },
      });
      credentialId = namedMatch?.id ?? null;
      previousCredentialStorageKey =
        namedMatch?.storageKey ?? previousCredentialStorageKey;
    }

    if (!credentialId) {
      const created = await transaction.employeeCredential.create({
        data: {
          organizationId: input.employee.organizationId,
          employeeId: input.employee.id,
          name: credentialName,
          employeeVisible: true,
        },
        select: { id: true },
      });
      credentialId = created.id;
    }

    const stored = await storeEmployeeFileAttachment({
      employee: input.employee,
      recordType: "credentials",
      recordId: credentialId,
      file: input.file,
    });

    await transaction.employeeCredential.update({
      where: { id: credentialId },
      data: {
        fileName: stored.fileName,
        storageKey: stored.storageKey,
        mimeType: stored.mimeType,
        fileSize: stored.fileSize,
      },
    });

    await transaction.employeeFileChecklistItem.upsert({
      where: {
        employeeId_itemType: {
          employeeId: input.employee.id,
          itemType: input.itemType,
        },
      },
      create: {
        organizationId: input.employee.organizationId,
        employeeId: input.employee.id,
        itemType: input.itemType,
        credentialId,
        notApplicable: false,
        employeeVisible: true,
      },
      update: {
        credentialId,
        notApplicable: false,
      },
    });
  });

  if (previousCredentialStorageKey) {
    await deleteEmployeeFileAttachment(previousCredentialStorageKey);
  }
}

async function uploadAcademicSlot(input: {
  employee: ManagedEmployee;
  file: File;
}) {
  const titleFromFile = input.file.name.replace(/\.[^.]+$/, "").trim();
  const title =
    titleFromFile.length >= 2 ? titleFromFile : "Academic certificate";

  const created = await prisma.employeeQualificationDocument.create({
    data: {
      organizationId: input.employee.organizationId,
      employeeId: input.employee.id,
      title,
      documentType: "OTHER",
      customTypeLabel: "Bulk upload",
      employeeVisible: true,
      notes: "Uploaded via bulk employee-file session.",
    },
    select: { id: true },
  });

  const stored = await storeEmployeeFileAttachment({
    employee: input.employee,
    recordType: "qualifications",
    recordId: created.id,
    file: input.file,
  });

  await prisma.employeeQualificationDocument.update({
    where: { id: created.id },
    data: {
      fileName: stored.fileName,
      storageKey: stored.storageKey,
      mimeType: stored.mimeType,
      fileSize: stored.fileSize,
    },
  });

  await prisma.employeeFileChecklistItem.upsert({
    where: {
      employeeId_itemType: {
        employeeId: input.employee.id,
        itemType: "ACADEMIC_CERTIFICATES",
      },
    },
    create: {
      organizationId: input.employee.organizationId,
      employeeId: input.employee.id,
      itemType: "ACADEMIC_CERTIFICATES",
      qualificationDocumentId: created.id,
      notApplicable: false,
      employeeVisible: true,
    },
    update: {
      qualificationDocumentId: created.id,
      notApplicable: false,
    },
  });
}

async function uploadDirectSlot(input: {
  employee: ManagedEmployee;
  userId: string;
  itemType: "ASSUMPTION_OF_DUTY" | "RESUME";
  file: File;
}) {
  const row = await prisma.employeeFileChecklistItem.upsert({
    where: {
      employeeId_itemType: {
        employeeId: input.employee.id,
        itemType: input.itemType,
      },
    },
    create: {
      organizationId: input.employee.organizationId,
      employeeId: input.employee.id,
      itemType: input.itemType,
      notApplicable: false,
      employeeVisible: true,
    },
    update: {
      notApplicable: false,
    },
    select: { id: true, storageKey: true },
  });

  const previousStorageKey = row.storageKey;
  const stored = await storeEmployeeFileAttachment({
    employee: input.employee,
    recordType: "checklist",
    recordId: row.id,
    file: input.file,
  });

  await prisma.employeeFileChecklistItem.update({
    where: { id: row.id },
    data: {
      fileName: stored.fileName,
      storageKey: stored.storageKey,
      mimeType: stored.mimeType,
      fileSize: stored.fileSize,
      ...(input.itemType === "ASSUMPTION_OF_DUTY"
        ? {
            assumptionOfDutySignedAt: new Date(),
            assumptionOfDutyConfirmedByUserId: input.userId,
          }
        : {}),
    },
  });

  if (previousStorageKey) {
    await deleteEmployeeFileAttachment(previousStorageKey);
  }
}

/**
 * Upload multiple checklist-slot files in one HR session.
 * Form fields: employeeId + `file:<ITEM_TYPE>` for each chosen file.
 */
export async function bulkUploadEmployeeFileChecklist(
  _previousState: BulkUploadActionState,
  formData: FormData,
): Promise<BulkUploadActionState> {
  const employeeId = textValue(formData, "employeeId");

  if (!employeeId) {
    return {
      status: "error",
      message: "Something went wrong opening this employee's record. Refresh the page and try again.",
      uploadedCount: 0,
      errors: [],
    };
  }

  const access = await requireManageEmployee(employeeId);
  if (!access.ok) {
    return {
      status: "error",
      message: access.message,
      uploadedCount: 0,
      errors: [],
    };
  }

  await getAuditRequestMetadata(formData);

  const pack = await resolveEmployeeFilePack({
    organizationId: access.employee.organizationId,
    workforceCategory: access.employee.workforceCategory,
    contractType: access.employee.contracts[0]?.contractType ?? null,
  });

  const allowedItemTypes = new Set(
    (pack ? packSlotsFromItems(pack.items) : []).map((slot) => slot.itemType),
  );
  const identity = await prisma.employee.findUnique({
    where: { id: access.employee.id },
    select: { idType: true },
  });
  if (identity?.idType === "NON_NATIONAL") {
    allowedItemTypes.add("WORK_PERMIT");
  }

  // If pack somehow empty, allow all known uploadable slots.
  if (allowedItemTypes.size === 0) {
    for (const itemType of [
      "ACADEMIC_CERTIFICATES",
      "COPY_OF_ID",
      "BIRTH_CERTIFICATE",
      "MARRIAGE_CERTIFICATE",
      "ASSUMPTION_OF_DUTY",
    ] as const) {
      allowedItemTypes.add(itemType);
    }
  }

  const entries: Array<{
    itemType: EmployeeFileChecklistItemType;
    file: File;
  }> = [];

  for (const [key, value] of formData.entries()) {
    const itemType = parseBulkUploadItemType(key);
    if (!itemType || !allowedItemTypes.has(itemType)) {
      continue;
    }
    if (!(value instanceof File) || value.size <= 0) {
      continue;
    }
    entries.push({ itemType, file: value });
  }

  if (entries.length === 0) {
    return {
      status: "error",
      message: "Choose at least one file to upload.",
      uploadedCount: 0,
      errors: [],
    };
  }

  let uploadedCount = 0;
  const errors: Array<{ itemType: string; message: string }> = [];

  for (const entry of entries) {
    try {
      if (supportsCredentialUpload(entry.itemType)) {
        await uploadCredentialSlot({
          employee: access.employee,
          itemType: entry.itemType,
          file: entry.file,
        });
      } else if (entry.itemType === "ACADEMIC_CERTIFICATES") {
        await uploadAcademicSlot({
          employee: access.employee,
          file: entry.file,
        });
      } else if (supportsDirectAttachment(entry.itemType)) {
        await uploadDirectSlot({
          employee: access.employee,
          userId: access.userId,
          itemType: entry.itemType,
          file: entry.file,
        });
      } else {
        errors.push({
          itemType: entry.itemType,
          message: "This slot does not support bulk upload.",
        });
        continue;
      }

      uploadedCount += 1;
    } catch (error) {
      errors.push({
        itemType: entry.itemType,
        message:
          error instanceof Error ? error.message : "The document couldn't be uploaded. Please try again.",
      });
    }
  }

  if (uploadedCount > 0) {
    revalidateChecklistPaths(employeeId);
  }

  if (uploadedCount === 0) {
    return {
      status: "error",
      message: errors[0]?.message ?? "The documents couldn't be uploaded. Please try again.",
      uploadedCount: 0,
      errors,
    };
  }

  const failedLabels = errors
    .map((row) => checklistItemLabel(row.itemType as EmployeeFileChecklistItemType))
    .filter(Boolean);

  return {
    status: errors.length > 0 ? "success" : "success",
    message:
      errors.length > 0
        ? `Uploaded ${uploadedCount} file${uploadedCount === 1 ? "" : "s"}; failed: ${failedLabels.join(", ")}.`
        : `Uploaded ${uploadedCount} file${uploadedCount === 1 ? "" : "s"}.`,
    uploadedCount,
    errors,
  };
}

export { bulkUploadFieldName };
