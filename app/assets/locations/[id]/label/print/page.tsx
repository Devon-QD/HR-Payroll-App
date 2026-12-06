import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { LocationLabelPrintView } from "@/src/modules/assets/components/location-label-print-view";
import { getLocationDetail } from "@/src/modules/assets/data/get-locations";
import { renderAssetLookupQrSvg, resolveRequestOrigin } from "@/src/modules/assets/lib/asset-qr";

export const metadata: Metadata = {
  title: "Location label",
};

export const dynamic = "force-dynamic";

/**
 * Printable location label. The QR holds only the location's id, so a
 * rename never needs a new label, and a merged duplicate's label still
 * resolves (to the record kept).
 */
export default async function LocationLabelPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireAssetAccess("view");
  const { id } = await params;
  const found = await getLocationDetail(access.organizationId, id, access);
  if (!found) notFound();
  const { node, path } = found.detail;

  const origin = await resolveRequestOrigin(await headers());
  const lookupUrl = `${origin ?? ""}/assets/locations/${node.id}`;
  const qrSvg = await renderAssetLookupQrSvg(lookupUrl);

  return (
    <LocationLabelPrintView
      code={node.code}
      name={node.name}
      path={path}
      lookupUrl={lookupUrl}
      qrSvg={qrSvg}
      closeHref={`/assets/locations/${node.id}`}
    />
  );
}
