import type { AssetCategory, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CategoryNode } from "@/src/modules/assets/lib/asset-fields";

/** Something changed since the window opened: nothing was moved. */
export class MoveRefusal extends Error {}

const CHANGED = "Someone else changed this while the window was open. Nothing was moved. Refresh the page and try again.";

type By = { userId: string; organizationId: string; audit: Partial<Prisma.AuditEventUncheckedCreateInput> };

/** Give categories to a register. Access is the caller's to check. */
export async function moveKindsToRegister(
  by: By,
  input: { categoryIds: readonly string[]; register: { id: string; name: string }; nodes: readonly CategoryNode[] },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const id of input.categoryIds) {
      const node = input.nodes.find((n) => n.id === id);
      if (!node) throw new MoveRefusal(CHANGED);
      const claimed = await tx.assetCategoryDefinition.updateMany({
        where: { id, organizationId: by.organizationId, managementGroupId: node.managementGroupId, parentId: node.parentId },
        data: { managementGroupId: input.register.id },
      });
      if (claimed.count !== 1) throw new MoveRefusal(CHANGED);
      await tx.auditEvent.create({
        data: {
          ...by.audit,
          userId: by.userId,
          organizationId: by.organizationId,
          moduleKey: "assets",
          action: "ASSET_CATEGORY_UPDATED",
          entityType: "AssetCategoryDefinition",
          entityId: id,
          description: `Moved everything in ${node.name} to ${input.register.name}.`,
          oldValues: { managementGroupId: node.managementGroupId },
          newValues: { managementGroupId: input.register.id },
        },
      });
    }
  });
}

/**
 * Give assets a category in another register. Only the category changes:
 * holder, place, details and history stay. All move, or none.
 */
export async function moveAssetsToCategory(
  by: By,
  input: {
    assets: ReadonlyArray<{ id: string; assetNumber: string; categoryDefinitionId: string | null; category: string }>;
    categoryId: string;
    category: AssetCategory;
    registerName: string;
  },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    for (const asset of input.assets) {
      const claimed = await tx.asset.updateMany({
        where: { id: asset.id, organizationId: by.organizationId, categoryDefinitionId: asset.categoryDefinitionId, category: asset.category as AssetCategory },
        data: { categoryDefinitionId: input.categoryId, category: input.category },
      });
      if (claimed.count !== 1) throw new MoveRefusal(CHANGED);
    }
    await tx.auditEvent.createMany({
      data: input.assets.map((asset) => ({
        ...by.audit,
        userId: by.userId,
        organizationId: by.organizationId,
        moduleKey: "assets",
        action: "ASSET_MOVED_REGISTER",
        entityType: "Asset",
        entityId: asset.id,
        description: `Moved ${asset.assetNumber} to ${input.registerName}.`,
        oldValues: { categoryDefinitionId: asset.categoryDefinitionId, category: asset.category },
        newValues: { categoryDefinitionId: input.categoryId, category: input.category },
      })),
    });
  });
}
