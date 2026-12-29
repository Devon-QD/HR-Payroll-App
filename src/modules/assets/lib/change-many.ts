/** Changing the place, department or condition of many assets at once. Pure and client-safe. */
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

export const MAX_CHANGE = 200;

export type ChangeAsset = {
  id: string;
  label: string;
  updatedAt: string;
  locationId: string | null;
  place: string | null;
  departmentId: string | null;
  department: string | null;
  condition: string;
  /** Who or where has it now; it keeps its place while they do. */
  heldBy: string | null;
};
export type ChangeOptions = {
  assets: ChangeAsset[];
  /** Picked assets this person may not change, or no longer in use; left out. */
  skipped: number;
  places: { id: string; label: string }[];
  departments: { id: string; label: string }[];
  conditions: { id: string; label: string }[];
};
/** Blank means leave as it is. */
export type ChangeChoice = { locationId: string; departmentId: string; condition: string };
export type PlannedChange = { id: string; label: string; changes: { what: string; from: string; to: string }[]; keepsPlace: string | null; data: Partial<Record<"locationId" | "responsibleDepartmentId" | "condition", string>> };

export function planChanges(assets: readonly ChangeAsset[], choice: ChangeChoice, names: Pick<ChangeOptions, "places" | "departments">): PlannedChange[] {
  const place = names.places.find((p) => p.id === choice.locationId);
  const department = names.departments.find((d) => d.id === choice.departmentId);
  return assets.map((asset) => {
    const plan: PlannedChange = { id: asset.id, label: asset.label, changes: [], keepsPlace: null, data: {} };
    if (place && place.id !== asset.locationId) {
      if (asset.heldBy) plan.keepsPlace = asset.heldBy;
      else {
        plan.changes.push({ what: "Place", from: asset.place ?? "Not recorded", to: place.label });
        plan.data.locationId = place.id;
      }
    }
    if (department && department.id !== asset.departmentId) {
      plan.changes.push({ what: "Department", from: asset.department ?? "Not recorded", to: department.label });
      plan.data.responsibleDepartmentId = department.id;
    }
    if (choice.condition && choice.condition !== asset.condition) {
      plan.changes.push({ what: "Condition", from: labelAssetEnum(asset.condition), to: labelAssetEnum(choice.condition) });
      plan.data.condition = choice.condition;
    }
    return plan;
  });
}
