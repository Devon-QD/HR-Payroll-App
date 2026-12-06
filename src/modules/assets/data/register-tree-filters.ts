import "server-only";

import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { loadLocationCatalogue } from "@/src/modules/assets/data/get-locations";
import type { AssetRegisterFilters } from "@/src/modules/assets/data/get-assets";
import { locationPathLabel, locationSubtree, type TreeNode } from "@/src/modules/assets/lib/location-tree";

export type RegisterTreeParams = { categoryId?: string; location?: string; department?: string };
export type TreeFilterOption = { value: string; label: string };

type TreeFilter = { ids: string[] | null; notSet: boolean; valid: boolean };

/** A picked node filters to it and everything below; "none" to assets without one. */
function treeFilter(value: string | undefined, nodes: readonly TreeNode[]): TreeFilter {
  if (!value) return { ids: null, notSet: false, valid: false };
  if (value === "none") return { ids: null, notSet: true, valid: true };
  if (!nodes.some((n) => n.id === value)) return { ids: null, notSet: false, valid: false };
  return { ids: [...locationSubtree(value, nodes)], notSet: false, valid: true };
}

function treeOptions(
  nodes: readonly (TreeNode & { isActive?: boolean; status?: string })[],
  noneLabel: string,
): TreeFilterOption[] {
  return [
    ...nodes
      .filter((n) => n.isActive !== false && (n.status === undefined || n.status === "ACTIVE"))
      .map((n) => ({ value: n.id, label: locationPathLabel(n.id, nodes) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    { value: "none", label: noneLabel },
  ];
}

/**
 * The register's category, location and department filters: the query
 * filters for the picked values (an unknown id is ignored), which values
 * took effect, and the options to pick from. Shared by the page and the
 * Excel export so both list the same assets.
 */
export async function resolveRegisterTreeFilters(organizationId: string, params: RegisterTreeParams) {
  const [catalogue, locations, departments] = await Promise.all([
    loadCategoryCatalogue(organizationId),
    loadLocationCatalogue(organizationId),
    loadDepartmentNodes(organizationId),
  ]);
  const category = treeFilter(params.categoryId, catalogue.nodes);
  const location = treeFilter(params.location, locations.nodes);
  const department = treeFilter(params.department, departments);

  const filters: Pick<
    AssetRegisterFilters,
    "categoryDefinitionIds" | "categoryNotSet" | "locationIds" | "locationNotSet" | "departmentIds" | "departmentNotSet"
  > = {
    categoryDefinitionIds: category.ids,
    categoryNotSet: category.notSet,
    locationIds: location.ids,
    locationNotSet: location.notSet,
    departmentIds: department.ids,
    departmentNotSet: department.notSet,
  };

  return {
    filters,
    applied: {
      categoryId: category.valid ? params.categoryId : undefined,
      location: location.valid ? params.location : undefined,
      department: department.valid ? params.department : undefined,
    },
    options: {
      // Before categories are set up, the built-in categories filter instead.
      categories: catalogue.nodes.some((n) => n.isActive) ? treeOptions(catalogue.nodes, "No category yet") : null,
      locations: treeOptions(locations.nodes, "No location"),
      departments: treeOptions(departments, "No department yet"),
    },
  };
}
