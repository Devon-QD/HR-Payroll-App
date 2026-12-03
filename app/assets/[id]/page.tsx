import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AssetDetailView } from "@/src/modules/assets/components/asset-detail-view";
import { resolveAssetDetailSection } from "@/src/modules/assets/lib/asset-detail-sections";
import { getAssetDocuments } from "@/src/modules/assets/data/get-asset-documents";
import {
  getAssetAssignOptions,
  getAssetById,
  getPairableChildAssets,
} from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { RecordComments } from "@/src/modules/admin/components/record-comments";
import { getRecordComments } from "@/src/modules/admin/data/get-record-comments";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const asset = await getAssetById(id);
    return {
      title: asset ? asset.assetNumber : "Asset",
    };
  } catch {
    // Org-scoped getter may throw on transient DB/schema issues; page body owns authZ.
    return { title: "Asset" };
  }
}

export default async function AssetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ section?: string; tab?: string }>;
}) {
  const capabilities = await requireAssetsViewAccess();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const initialSection = resolveAssetDetailSection(query.section ?? query.tab);
  const canManage = capabilities.can("assets.manage");

  const organizationId = await getSessionOrganizationId();
  const [asset, documents, options, pairableChildren, comments] = await Promise.all([
    getAssetById(id),
    getAssetDocuments(id),
    canManage ? getAssetAssignOptions() : Promise.resolve(null),
    canManage ? getPairableChildAssets(id) : Promise.resolve([]),
    organizationId
      ? getRecordComments(organizationId, "ASSET", id, {
          userId: capabilities.userId,
          employeeId: capabilities.employeeId ?? null,
          can: (code) => capabilities.can(code),
        })
      : Promise.resolve(null),
  ]);

  if (!asset) {
    notFound();
  }

  return (
    <>
      <BreadcrumbRecordName href={`/assets/${asset.id}`} name={asset.assetNumber} />
      <AssetDetailView
        asset={asset}
        documents={documents}
        canManage={canManage}
        options={options}
        pairableChildren={pairableChildren}
        initialSection={initialSection}
      />
      {comments ? (
        <div className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6">
          <RecordComments data={comments} />
        </div>
      ) : null}
    </>
  );
}
