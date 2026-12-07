import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { AssetLabelPrintView } from "@/src/modules/assets/components/asset-label-print-view";
import { getAssetById } from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import {
  assetLookupCode,
  buildAssetLookupUrl,
} from "@/src/modules/assets/lib/asset-lookup";
import {
  renderAssetLookupQrSvg,
  resolveRequestOrigin,
} from "@/src/modules/assets/lib/asset-qr";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const asset = await getAssetById(id);
  return {
    title: asset ? `Label · ${asset.assetNumber}` : "Asset label",
  };
}

export default async function AssetLabelPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAssetsViewAccess();
  const { id } = await params;
  const asset = await getAssetById(id);

  if (!asset) {
    notFound();
  }

  const headerList = await headers();
  const origin = await resolveRequestOrigin(headerList);
  const code = assetLookupCode(asset);
  const lookupUrl = buildAssetLookupUrl(code, origin);
  const qrSvg = await renderAssetLookupQrSvg(lookupUrl);

  return (
    <AssetLabelPrintView
      labels={[{ assetNumber: asset.assetNumber, assetTag: asset.assetTag, assetType: asset.assetType, lookupUrl, qrSvg }]}
      title={`Label · ${asset.assetNumber}`}
      closeHref={`/assets/${asset.id}`}
    />
  );
}
