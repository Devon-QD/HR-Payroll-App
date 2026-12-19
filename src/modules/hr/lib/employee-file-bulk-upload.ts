/**
 * Pure helpers for bulk HR employee-file uploads mapped to checklist slots.
 */

import {
  EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES,
  STANDARD_CHECKLIST_ITEM_TYPES,
  type EmployeeFileChecklistItemType,
  type PackChecklistSlot,
  checklistItemLabel,
  supportsCredentialUpload,
  supportsDirectAttachment,
} from "@/src/modules/hr/lib/employee-file-checklist";

export type BulkUploadSlotDraft = {
  itemType: EmployeeFileChecklistItemType;
  label: string;
  required: boolean;
  /** Form field name for the file input. */
  fieldName: string;
};

export function bulkUploadFieldName(
  itemType: EmployeeFileChecklistItemType,
): string {
  return `file:${itemType}`;
}

export function buildBulkUploadSlots(
  packSlots: PackChecklistSlot[],
): BulkUploadSlotDraft[] {
  const slots =
    packSlots.length > 0
      ? [...packSlots].sort((a, b) => a.sortOrder - b.sortOrder)
      : STANDARD_CHECKLIST_ITEM_TYPES.map((itemType, index) => ({
          itemType,
          required: itemType !== "MARRIAGE_CERTIFICATE",
          sortOrder: (index + 1) * 10,
          label: null as string | null,
        }));

  return slots
    .filter(
      (slot) =>
        supportsCredentialUpload(slot.itemType) ||
        slot.itemType === "ACADEMIC_CERTIFICATES" ||
        supportsDirectAttachment(slot.itemType),
    )
    .map((slot) => ({
      itemType: slot.itemType,
      label:
        slot.label && slot.label.trim().length > 0
          ? slot.label.trim()
          : checklistItemLabel(slot.itemType),
      required: slot.required,
      fieldName: bulkUploadFieldName(slot.itemType),
    }));
}

export function parseBulkUploadItemType(
  fieldName: string,
): EmployeeFileChecklistItemType | null {
  if (!fieldName.startsWith("file:")) {
    return null;
  }

  const itemType = fieldName.slice("file:".length);
  return EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES.includes(
    itemType as EmployeeFileChecklistItemType,
  )
    ? (itemType as EmployeeFileChecklistItemType)
    : null;
}

export type BulkUploadPlanEntry = {
  itemType: EmployeeFileChecklistItemType;
  fileName: string;
};

/**
 * Map FormData file fields onto checklist slots. Skips empty files.
 */
export function planBulkUploadFromFormData(
  formData: FormData,
  allowedItemTypes: ReadonlyArray<EmployeeFileChecklistItemType>,
): BulkUploadPlanEntry[] {
  const allowed = new Set(allowedItemTypes);
  const plan: BulkUploadPlanEntry[] = [];

  for (const [key, value] of formData.entries()) {
    const itemType = parseBulkUploadItemType(key);
    if (!itemType || !allowed.has(itemType)) {
      continue;
    }

    if (!(value instanceof File) || value.size <= 0) {
      continue;
    }

    plan.push({
      itemType,
      fileName: value.name || "attachment",
    });
  }

  return plan;
}
