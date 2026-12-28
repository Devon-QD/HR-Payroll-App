import "server-only";

import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { activeMembershipWhere } from "@/src/modules/assets/authz/get-asset-access";
import {
  categoryTreeOrder,
  effectiveEntryLevel,
  effectiveFields,
  formatAttributeValue,
  groupFor,
  isAssetFieldType,
  legacyCategoryFor,
  validateAttributes,
  type CategoryNode,
  type FieldDefinition,
} from "@/src/modules/assets/lib/asset-fields";
import type { AssetCategoryValue } from "@/src/modules/assets/lib/asset-enums";
import type { AssetCategoryDisplay } from "@/src/modules/assets/components/asset-detail-view";

export type CategoryCatalogue = {
  nodes: CategoryNode[];
  fields: FieldDefinition[];
};

/** Every category and field in the organisation (retired ones included). */
export const loadCategoryCatalogue = cache(async function loadCategoryCatalogue(
  organizationId: string,
): Promise<CategoryCatalogue> {
  const [nodes, fields] = await Promise.all([
    prisma.assetCategoryDefinition.findMany({
      where: { organizationId },
      select: {
        id: true,
        code: true,
        name: true,
        parentId: true,
        managementGroupId: true,
        legacyCategory: true,
        isActive: true,
        sortOrder: true,
      },
    }),
    prisma.assetFieldDefinition.findMany({
      where: { category: { organizationId } },
      select: {
        id: true,
        categoryDefinitionId: true,
        key: true,
        label: true,
        fieldType: true,
        required: true,
        options: true,
        helpText: true,
        entryLevel: true,
        unit: true,
        isActive: true,
        sortOrder: true,
      },
    }),
  ]);
  return {
    nodes,
    fields: fields.flatMap((field) =>
      isAssetFieldType(field.fieldType)
        ? [{ ...field, fieldType: field.fieldType, entryLevel: effectiveEntryLevel(field.entryLevel, field.required) }]
        : [],
    ),
  };
});

/** One category the registration form can offer, with its fields. */
export type RegistrationCategory = {
  id: string;
  name: string;
  depth: number;
  code: string;
  groupId: string | null;
  groupCode: string | null;
  groupName: string | null;
  legacyCategory: AssetCategoryValue;
  fields: FieldDefinition[];
};

/**
 * Active categories for the asset form, in tree order. Empty until an
 * administrator sets categories up — the form then keeps the built-in list.
 */
export async function getRegistrationCategories(
  organizationId: string,
  /** The asset's current category, offered even if since retired. */
  keepCategoryId: string | null = null,
  /** Leaves out categories this person may not add to. */
  mayUse: (category: { category: string; categoryDefinitionId: string }) => boolean = () => true,
): Promise<RegistrationCategory[]> {
  const [catalogue, groups] = await Promise.all([
    loadCategoryCatalogue(organizationId),
    prisma.assetManagementGroup.findMany({
      where: { organizationId },
      select: { id: true, code: true, name: true },
    }),
  ]);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const offered = catalogue.nodes.filter((node) => node.isActive || node.id === keepCategoryId);
  // Nothing active: registration keeps the built-in list.
  if (!offered.some((node) => node.isActive)) return [];
  const codeById = new Map(catalogue.nodes.map((node) => [node.id, node.code]));
  const usable = categoryTreeOrder(offered).filter(
    (node) =>
      node.id === keepCategoryId ||
      mayUse({ category: legacyCategoryFor(node.id, catalogue.nodes), categoryDefinitionId: node.id }),
  );
  return usable.map((node) => {
    const groupId = groupFor(node.id, catalogue.nodes);
    const group = groupId ? groupById.get(groupId) : undefined;
    return {
      id: node.id,
      name: node.name,
      depth: node.depth,
      code: codeById.get(node.id) ?? "",
      groupId,
      groupCode: group?.code ?? null,
      groupName: group?.name ?? null,
      legacyCategory: legacyCategoryFor(node.id, catalogue.nodes),
      fields: effectiveFields(node.id, catalogue.nodes, catalogue.fields),
    };
  });
}

/** Category name, group and labelled values for the asset page. */
export async function getAssetCategoryDisplay(
  organizationId: string,
  asset: { categoryDefinitionId: string | null; attributes: Record<string, unknown> | null },
): Promise<AssetCategoryDisplay | null> {
  if (!asset.categoryDefinitionId) return null;
  const catalogue = await loadCategoryCatalogue(organizationId);
  const node = catalogue.nodes.find((n) => n.id === asset.categoryDefinitionId);
  if (!node) return null;
  const groupId = groupFor(node.id, catalogue.nodes);
  const group = groupId
    ? await prisma.assetManagementGroup.findFirst({
        where: { id: groupId, organizationId },
        select: { name: true },
      })
    : null;
  const fields = effectiveFields(node.id, catalogue.nodes, catalogue.fields);
  return {
    categoryName: node.name,
    groupName: group?.name ?? null,
    values: fields.map((field) => ({
      key: field.key,
      label: field.label,
      display: formatAttributeValue(field, asset.attributes?.[field.key]),
    })),
  };
}

export type AssetSetupGroup = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  members: Array<{
    id: string;
    userId: string;
    label: string;
    memberRole: string;
    effectiveUntil: string | null;
  }>;
  categoryCount: number;
};

export type AssetSetupCategory = CategoryNode & {
  depth: number;
  description: string | null;
  groupId: string | null;
  /** Group inherited from a parent when the category has none of its own. */
  inheritedGroupId: string | null;
  assetCount: number;
  fields: FieldDefinition[];
};

export type AssetSetup = {
  groups: AssetSetupGroup[];
  categories: AssetSetupCategory[];
  users: Array<{ id: string; label: string }>;
};

/** Everything the setup page shows (administrators only). */
export async function getAssetSetup(organizationId: string): Promise<AssetSetup> {
  const now = new Date();
  const [groups, catalogue, descriptions, counts, users] = await Promise.all([
    prisma.assetManagementGroup.findMany({
      where: { organizationId },
      orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        isActive: true,
        _count: { select: { categories: true } },
        members: {
          where: activeMembershipWhere(now),
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            userId: true,
            memberRole: true,
            effectiveUntil: true,
            user: { select: { firstName: true, lastName: true, email: true } },
          },
        },
      },
    }),
    loadCategoryCatalogue(organizationId),
    prisma.assetCategoryDefinition.findMany({
      where: { organizationId },
      select: { id: true, description: true },
    }),
    // Registration counts only (not scoped: administrators see the whole register).
    prisma.asset.groupBy({
      by: ["categoryDefinitionId"],
      where: { organizationId, archivedAt: null, categoryDefinitionId: { not: null } },
      _count: { _all: true },
    }),
    prisma.user.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, email: true },
    }),
  ]);
  const description = new Map(descriptions.map((d) => [d.id, d.description]));
  const count = new Map(counts.map((c) => [c.categoryDefinitionId, c._count._all]));

  return {
    groups: groups.map((group) => ({
      id: group.id,
      code: group.code,
      name: group.name,
      description: group.description,
      isActive: group.isActive,
      categoryCount: group._count.categories,
      members: group.members.map((member) => ({
        id: member.id,
        userId: member.userId,
        label: `${member.user.firstName} ${member.user.lastName}`.trim() || member.user.email,
        memberRole: member.memberRole,
        effectiveUntil: member.effectiveUntil?.toISOString() ?? null,
      })),
    })),
    categories: categoryTreeOrder(catalogue.nodes).map((node) => ({
      ...node,
      description: description.get(node.id) ?? null,
      groupId: node.managementGroupId,
      inheritedGroupId: node.managementGroupId ? null : groupFor(node.id, catalogue.nodes),
      assetCount: count.get(node.id) ?? 0,
      fields: catalogue.fields
        .filter((field) => field.categoryDefinitionId === node.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label)),
    })),
    users: users.map((u) => ({
      id: u.id,
      label: `${`${u.firstName} ${u.lastName}`.trim()} · ${u.email}`,
    })),
  };
}

/**
 * Check a submitted category and its values without saving (asset drafts,
 * so problems surface when the draft is entered, not when it is approved).
 * Field errors are keyed by the form input name.
 */
export async function checkSubmittedCategoryValues(
  organizationId: string,
  read: (name: string) => string,
): Promise<Record<string, string>> {
  const categoryId = read("categoryDefinitionId");
  if (!categoryId) return {};
  const catalogue = await loadCategoryCatalogue(organizationId);
  const node = catalogue.nodes.find((n) => n.id === categoryId && n.isActive);
  if (!node) return { categoryDefinitionId: "Choose a category from the list." };
  const checked = validateAttributes(effectiveFields(node.id, catalogue.nodes, catalogue.fields), read);
  return checked.ok
    ? {}
    : Object.fromEntries(Object.entries(checked.errors).map(([key, message]) => [`attr.${key}`, message]));
}
