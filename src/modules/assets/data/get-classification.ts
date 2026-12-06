import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { loadLocationCatalogue } from "@/src/modules/assets/data/get-locations";
import {
  compatibleCategories,
  proposeCategory,
  proposeDepartment,
  proposeLocationKind,
  type ProposalConfidence,
} from "@/src/modules/assets/lib/asset-classification";
import { effectiveFields } from "@/src/modules/assets/lib/asset-fields";
import { departmentPathLabel } from "@/src/modules/assets/lib/department-tree";
import { locationPathLabel, type LocationKind } from "@/src/modules/assets/lib/location-tree";

/** At most this many records per section on one page; the rest follow once these are done. */
export const CLASSIFY_PAGE_SIZE = 300;

export type ClassifyAssetRow = {
  id: string;
  assetNumber: string;
  label: string;
  category: string;
  holder: string | null;
};

export type CategorySection = {
  /** Proposed category (null = no proposal: an officer decides). */
  proposal: { id: string; label: string; confidence: ProposalConfidence; requiredFields: number } | null;
  /** Categories that may be chosen instead without changing the built-in category. */
  choices: Array<{ id: string; label: string }>;
  builtIn: string;
  assets: ClassifyAssetRow[];
};

export type DepartmentSection = {
  proposal: { id: string; label: string } | null;
  assets: ClassifyAssetRow[];
};

export type ClassifyLocationRow = {
  id: string;
  code: string;
  name: string;
  locationType: string;
  kind: string | null;
  parentId: string | null;
  proposedKind: LocationKind | null;
};

export type ClassificationOverview = {
  categoriesSetUp: boolean;
  category: { remaining: number; sections: CategorySection[] };
  department: { remaining: number; sections: DepartmentSection[]; options: Array<{ id: string; label: string }> };
  location: {
    remaining: number;
    rows: ClassifyLocationRow[];
    parents: Array<{ id: string; label: string }>;
  } | null;
};

const assetSelect = {
  id: true,
  assetNumber: true,
  category: true,
  assetType: true,
  manufacturer: true,
  modelName: true,
  assignedEmployee: { select: { firstName: true, lastName: true, departmentId: true } },
} as const;

/**
 * What is left to classify, with proposals, limited to the assets the
 * officer may edit. Locations are listed only for organisation-wide
 * `manage_locations`.
 */
export async function getClassificationOverview(access: AssetAccess): Promise<ClassificationOverview> {
  const organizationId = access.organizationId;
  const inScope = access.where("edit");
  const base = { organizationId, archivedAt: null };
  const showLocations = access.canEverywhere("manage_locations");

  const [catalogue, departments, noCategory, noCategoryCount, noDepartment, noDepartmentCount, locations] =
    await Promise.all([
      loadCategoryCatalogue(organizationId),
      loadDepartmentNodes(organizationId),
      prisma.asset.findMany({
        where: { AND: [{ ...base, categoryDefinitionId: null }, inScope] },
        orderBy: { assetNumber: "asc" },
        take: CLASSIFY_PAGE_SIZE,
        select: assetSelect,
      }),
      prisma.asset.count({ where: { AND: [{ ...base, categoryDefinitionId: null }, inScope] } }),
      prisma.asset.findMany({
        where: { AND: [{ ...base, responsibleDepartmentId: null }, inScope] },
        orderBy: { assetNumber: "asc" },
        take: CLASSIFY_PAGE_SIZE,
        select: assetSelect,
      }),
      prisma.asset.count({ where: { AND: [{ ...base, responsibleDepartmentId: null }, inScope] } }),
      showLocations ? loadLocationCatalogue(organizationId) : Promise.resolve(null),
    ]);

  const nodes = catalogue.nodes;
  const categoryLabel = (id: string) => {
    const chain: string[] = [];
    let current = nodes.find((n) => n.id === id);
    const seen = new Set<string>();
    while (current && !seen.has(current.id)) {
      chain.unshift(current.name);
      seen.add(current.id);
      current = current.parentId ? nodes.find((n) => n.id === current!.parentId) : undefined;
    }
    return chain.join(" › ");
  };
  const row = (asset: (typeof noCategory)[number]): ClassifyAssetRow => ({
    id: asset.id,
    assetNumber: asset.assetNumber,
    label: [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") || asset.assetType,
    category: asset.category,
    holder: asset.assignedEmployee
      ? `${asset.assignedEmployee.firstName} ${asset.assignedEmployee.lastName}`.trim()
      : null,
  });

  // Categories: one section per (built-in category, proposal).
  const categorySections = new Map<string, CategorySection>();
  for (const asset of noCategory) {
    const proposal = proposeCategory(asset, nodes);
    const key = `${asset.category}|${proposal?.categoryId ?? ""}`;
    let section = categorySections.get(key);
    if (!section) {
      section = {
        builtIn: asset.category,
        proposal: proposal
          ? {
              id: proposal.categoryId,
              label: categoryLabel(proposal.categoryId),
              confidence: proposal.confidence,
              requiredFields: effectiveFields(proposal.categoryId, nodes, catalogue.fields).filter((f) => f.isActive && f.required)
                .length,
            }
          : null,
        choices: compatibleCategories(asset.category, nodes)
          .map((n) => ({ id: n.id, label: categoryLabel(n.id) }))
          .sort((a, b) => a.label.localeCompare(b.label)),
        assets: [],
      };
      categorySections.set(key, section);
    }
    section.assets.push(row(asset));
  }

  // Departments: one section per proposed department (none last).
  const departmentSections = new Map<string, DepartmentSection>();
  const activeDepartments = new Set(departments.filter((d) => d.isActive).map((d) => d.id));
  for (const asset of noDepartment) {
    const proposed = proposeDepartment(asset.assignedEmployee);
    const usable = proposed && activeDepartments.has(proposed) ? proposed : null;
    const key = usable ?? "";
    let section = departmentSections.get(key);
    if (!section) {
      section = { proposal: usable ? { id: usable, label: departmentPathLabel(usable, departments) } : null, assets: [] };
      departmentSections.set(key, section);
    }
    section.assets.push(row(asset));
  }
  const bySize = <T extends { proposal: unknown; assets: unknown[] }>(list: T[]) =>
    list.sort((a, b) => (a.proposal ? 0 : 1) - (b.proposal ? 0 : 1) || b.assets.length - a.assets.length);

  let location: ClassificationOverview["location"] = null;
  if (locations) {
    const active = locations.nodes.filter((n) => n.status === "ACTIVE");
    const rows = await prisma.location.findMany({
      where: { organizationId, status: "ACTIVE", OR: [{ kind: null }, { parentId: null }] },
      orderBy: { name: "asc" },
      take: CLASSIFY_PAGE_SIZE,
      select: { id: true, code: true, name: true, locationType: true, kind: true, parentId: true },
    });
    // A top-level site or building is placed already; only its kind may be missing.
    const pending = rows.filter((r) => r.kind === null || !["SITE", "BUILDING"].includes(r.kind));
    location = {
      remaining: pending.length,
      rows: pending.map((r) => ({ ...r, proposedKind: r.kind ? null : proposeLocationKind(r.locationType) })),
      parents: active.map((n) => ({ id: n.id, label: locationPathLabel(n.id, locations.nodes) })).sort((a, b) =>
        a.label.localeCompare(b.label),
      ),
    };
  }

  return {
    categoriesSetUp: nodes.some((n) => n.isActive),
    category: { remaining: noCategoryCount, sections: bySize([...categorySections.values()]) },
    department: {
      remaining: noDepartmentCount,
      sections: bySize([...departmentSections.values()]),
      options: departments
        .filter((d) => d.isActive)
        .map((d) => ({ id: d.id, label: departmentPathLabel(d.id, departments) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    },
    location,
  };
}

/**
 * How many assets the viewer may edit are still waiting for a category or a
 * responsible department: the register's review banner. Categories count
 * only once some are set up (before that there is nothing to choose).
 */
export async function getClassificationCounts(
  access: AssetAccess,
): Promise<{ category: number; department: number }> {
  const organizationId = access.organizationId;
  const inScope = access.where("edit");
  const base = { organizationId, archivedAt: null };
  const [catalogue, department] = await Promise.all([
    loadCategoryCatalogue(organizationId),
    prisma.asset.count({ where: { AND: [{ ...base, responsibleDepartmentId: null }, inScope] } }),
  ]);
  const category = catalogue.nodes.some((n) => n.isActive)
    ? await prisma.asset.count({ where: { AND: [{ ...base, categoryDefinitionId: null }, inScope] } })
    : 0;
  return { category, department };
}
