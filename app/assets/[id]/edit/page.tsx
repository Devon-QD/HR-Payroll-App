import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import type { Metadata } from "next";
import { getModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { notFound } from "next/navigation";

import {
  getAssetForEdit,
  getAssetLocations,
} from "@/src/modules/assets/data/get-assets";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AssetForm } from "@/src/modules/assets/components/asset-form";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getRegistrationCategories } from "@/src/modules/assets/data/get-asset-categories";
import { loadClassificationOptions } from "@/src/modules/assets/data/get-asset-classifications";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const asset = await getAssetForEdit(id);
  return {
    title: asset ? `Edit ${asset.assetNumber}` : "Edit asset",
  };
}

export default async function EditAssetPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const access = await requireAssetAccess("edit");
  const { id } = await params;
  const [asset, locations] = await Promise.all([
    getAssetForEdit(id),
    getAssetLocations(),
  ]);

  if (!asset) {
    notFound();
  }
  const [categories, departments, classificationOptions, supplierNames, modelNames] = await Promise.all([
    getRegistrationCategories(access.organizationId, asset.categoryDefinitionId, (category) => access.canInCategory("edit", category)),
    getDepartmentOptions(access.organizationId, asset.responsibleDepartmentId),
    loadClassificationOptions(access.organizationId),
    listSupplierNames(access.organizationId),
    getModelNameOptions(access.organizationId),
  ]);

  return (
    <>
      <BreadcrumbRecordName href={`/assets/${id}`} name={asset.assetNumber} />
      <AssetForm
        asset={asset}
        locations={locations}
        canEditCost={access.canOn("edit_financial", asset)}
        categories={categories}
        departments={departments}
        classificationOptions={classificationOptions}
        supplierNames={supplierNames}
        modelNames={modelNames}
      />
    </>
  );
}
