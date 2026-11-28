import type {
  EmployeeFileChecklistItemType,
  EmploymentContractType,
  WorkforceCategory,
} from "@/generated/prisma/client";
import type { PackChecklistSlot } from "@/src/modules/hr/lib/employee-file-checklist";

export type EmployeeFilePackMatchInput = {
  workforceCategory?: WorkforceCategory | null;
  contractType?: EmploymentContractType | null;
};

export type EmployeeFilePackCandidate = {
  workforceCategory: WorkforceCategory | null;
  contractType: EmploymentContractType | null;
  isDefault: boolean;
};

/**
 * Pick the most specific active pack for workforce/contract.
 * Prefer exact match → workforce → contract → default → first.
 */
export function matchEmployeeFilePack<T extends EmployeeFilePackCandidate>(
  packs: T[],
  input: EmployeeFilePackMatchInput,
): T | null {
  if (packs.length === 0) {
    return null;
  }

  return (
    packs.find(
      (pack) =>
        pack.workforceCategory === input.workforceCategory &&
        pack.contractType === input.contractType,
    ) ??
    packs.find((pack) => pack.workforceCategory === input.workforceCategory) ??
    packs.find((pack) => pack.contractType === input.contractType) ??
    packs.find((pack) => pack.isDefault) ??
    packs[0] ??
    null
  );
}

export function packSlotsFromItems(
  items: Array<{
    itemType: EmployeeFileChecklistItemType;
    required: boolean;
    sortOrder: number;
    label?: string | null;
  }>,
): PackChecklistSlot[] {
  return [...items]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => ({
      itemType: item.itemType,
      required: item.required,
      sortOrder: item.sortOrder,
      label: item.label ?? null,
    }));
}
