/**
 * Which documents the standard employee file asks for, as chosen in
 * Settings → Employment setup. Pure: reads the choice from a form and works
 * out the pack rows to add, change and remove.
 */

import {
  CHOOSABLE_CHECKLIST_ITEM_TYPES,
  checklistItemShortLabel,
  type EmployeeFileChecklistItemType,
} from "@/src/modules/hr/lib/employee-file-checklist";

export type PackChoice = "off" | "optional" | "required";

/** Where each slot sits on the list when it is switched on. */
export const PACK_SORT_ORDER: Record<EmployeeFileChecklistItemType, number> = {
  ACADEMIC_CERTIFICATES: 10,
  COPY_OF_ID: 20,
  WORK_PERMIT: 25,
  BIRTH_CERTIFICATE: 30,
  POLICE_CERTIFICATE: 35,
  MARRIAGE_CERTIFICATE: 40,
  RESUME: 45,
  ASSUMPTION_OF_DUTY: 50,
};

export type PackItemRow = {
  itemType: EmployeeFileChecklistItemType;
  required: boolean;
};

export function packChoiceFor(
  itemType: EmployeeFileChecklistItemType,
  items: PackItemRow[],
): PackChoice {
  const row = items.find((item) => item.itemType === itemType);
  if (!row) return "off";
  return row.required ? "required" : "optional";
}

export function readPackChoices(
  formData: FormData,
): Map<EmployeeFileChecklistItemType, PackChoice> {
  const choices = new Map<EmployeeFileChecklistItemType, PackChoice>();
  for (const itemType of CHOOSABLE_CHECKLIST_ITEM_TYPES) {
    const raw = formData.get(`slot:${itemType}`);
    if (raw === "off" || raw === "optional" || raw === "required") {
      choices.set(itemType, raw);
    }
  }
  return choices;
}

export type PackPlan = {
  add: Array<{ itemType: EmployeeFileChecklistItemType; required: boolean; sortOrder: number }>;
  change: Array<{ itemType: EmployeeFileChecklistItemType; required: boolean }>;
  remove: EmployeeFileChecklistItemType[];
  /** "Police certificate of character: off → optional" */
  summary: string[];
};

/** Only the slots whose choice changed; slots not in the form are left alone. */
export function planPackChanges(
  current: PackItemRow[],
  choices: Map<EmployeeFileChecklistItemType, PackChoice>,
): PackPlan {
  const plan: PackPlan = { add: [], change: [], remove: [], summary: [] };
  for (const [itemType, next] of choices) {
    const before = packChoiceFor(itemType, current);
    if (before === next) continue;
    plan.summary.push(`${checklistItemShortLabel(itemType)}: ${before} → ${next}`);
    if (next === "off") plan.remove.push(itemType);
    else if (before === "off")
      plan.add.push({ itemType, required: next === "required", sortOrder: PACK_SORT_ORDER[itemType] });
    else plan.change.push({ itemType, required: next === "required" });
  }
  return plan;
}
