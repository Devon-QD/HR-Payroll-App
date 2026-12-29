import "server-only";

import type { AssetGroupRow } from "@/src/modules/assets/components/asset-register-groups";
import { getAssetRegisterGroupRows, type AssetRegisterFilters } from "@/src/modules/assets/data/get-assets";
import { loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { loadLocationCatalogue } from "@/src/modules/assets/data/get-locations";
import { groupAssets, type AssetGroup, type AssetGroupBy } from "@/src/modules/assets/lib/register-groups";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { locationPathLabel } from "@/src/modules/assets/lib/location-tree";

/** The register's own filters and access, shown by place, person or department. */
export async function getRegisterGroups(organizationId: string, filters: AssetRegisterFilters, by: AssetGroupBy): Promise<AssetGroup<AssetGroupRow>[]> {
  const [rows, locations, departments] = await Promise.all([getAssetRegisterGroupRows(filters), loadLocationCatalogue(organizationId), loadDepartmentNodes(organizationId)]);
  const facts = rows.map((row) => {
    const place = row.locationId ? { key: row.locationId, label: locationPathLabel(row.locationId, locations.nodes) } : null;
    const person = row.assignedEmployee ? { key: row.assignedEmployee.id, label: employeeDisplayName(row.assignedEmployee) } : null;
    const department = row.responsibleDepartmentId ? { key: row.responsibleDepartmentId, label: locationPathLabel(row.responsibleDepartmentId, departments) } : null;
    return {
      place,
      person,
      department,
      row: {
        id: row.id,
        assetNumber: row.assetNumber,
        assetType: row.assetType,
        label: [row.manufacturer, row.modelName].filter(Boolean).join(" ") || row.assetNumber,
        status: row.status,
        detail: [by === "person" ? null : person?.label, by === "place" ? null : place?.label].filter(Boolean).join(" · "),
      },
    };
  });
  return groupAssets(facts, by, (fact) => fact[by]).map((group) => ({ ...group, rows: group.rows.map((fact) => fact.row) }));
}
