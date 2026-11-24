import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AssetDetailView } from "@/src/modules/assets/components/asset-detail-view";
import {
  getAssetAssignOptions,
  getAssetById,
  getPairableChildAssets,
} from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const asset = await getAssetById(id);
  return {
    title: asset ? asset.assetNumber : "Asset",
  };
}

export default async function AssetDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const capabilities = await requireAssetsViewAccess();
  const { id } = await params;
  const canManage = capabilities.can("assets.manage");

  const [asset, options, pairableChildren] = await Promise.all([
    getAssetById(id),
    canManage ? getAssetAssignOptions() : Promise.resolve(null),
    canManage ? getPairableChildAssets(id) : Promise.resolve([]),
  ]);

  if (!asset) {
    notFound();
  }

  return (
    <AssetDetailView
      asset={asset}
      canManage={canManage}
      options={options}
      pairableChildren={pairableChildren}
    />
  );
}
