import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { AssetLabelPrintView, type AssetLabelData } from "@/src/modules/assets/components/asset-label-print-view";
import { getAssetById } from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { assetLookupCode, buildAssetLookupUrl } from "@/src/modules/assets/lib/asset-lookup";
import { renderAssetLookupQrSvg, resolveRequestOrigin } from "@/src/modules/assets/lib/asset-qr";

export const metadata: Metadata = {
  title: "Asset labels",
};

export const dynamic = "force-dynamic";

/** A sheet of labels for the assets picked in the register (`?id=…&id=…`). Each asset is loaded through the scoped getAssetById. */
export default async function AssetLabelsPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  await requireAssetsViewAccess();
  const params = await searchParams;
  // De-duplicated: the register submits each row's checkbox from both its table and card layouts.
  const ids = [...new Set(Array.isArray(params.id) ? params.id : params.id ? [params.id] : [])]
    .filter((id) => /^[a-z0-9]{10,40}$/.test(id))
    .slice(0, 60);
  if (ids.length === 0) notFound();

  const origin = await resolveRequestOrigin(await headers());
  const assets = (await Promise.all(ids.map((id) => getAssetById(id)))).filter((asset) => asset !== null);
  if (assets.length === 0) notFound();

  const labels: AssetLabelData[] = await Promise.all(
    assets.map(async (asset) => {
      const lookupUrl = buildAssetLookupUrl(assetLookupCode(asset), origin);
      return {
        assetNumber: asset.assetNumber,
        assetTag: asset.assetTag,
        assetType: asset.assetType,
        lookupUrl,
        qrSvg: await renderAssetLookupQrSvg(lookupUrl),
      };
    }),
  );

  return (
    <AssetLabelPrintView
      labels={labels}
      title={`${labels.length} asset label${labels.length === 1 ? "" : "s"}`}
      closeHref="/assets"
    />
  );
}
