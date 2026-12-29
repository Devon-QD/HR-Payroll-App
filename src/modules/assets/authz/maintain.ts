import type { Prisma } from "@/generated/prisma/client";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import type { AssetScopeFacts } from "@/src/modules/assets/authz/asset-scope";

/** Repairs and servicing: for whoever may edit the asset, and for people given repairs only. */
export const canMaintain = (access: Pick<AssetAccess, "canOn">, asset: AssetScopeFacts): boolean => access.canOn("edit", asset) || access.canOn("maintain", asset);

export const maintainWhere = (access: Pick<AssetAccess, "where">): Prisma.AssetWhereInput => ({ OR: [access.where("edit"), access.where("maintain")] });
