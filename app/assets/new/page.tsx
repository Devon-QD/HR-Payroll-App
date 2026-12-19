import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { AssetForm } from "@/src/modules/assets/components/asset-form";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getRegistrationCategories } from "@/src/modules/assets/data/get-asset-categories";
import {
  loadCategoryClassificationDefaults,
  loadClassificationOptions,
} from "@/src/modules/assets/data/get-asset-classifications";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "New asset",
};

export const dynamic = "force-dynamic";

/** Asset managers and intake clerks enter new assets as drafts; a second person approves. */
export default async function NewAssetPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const [enabled, capabilities, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!capabilities) redirect("/login");
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit)) notFound();

  const [locations, categories, departments, classificationOptions, categoryDefaults, draft, supplierNames] = await Promise.all([
    getAssetLocations(),
    organizationId ? getRegistrationCategories(organizationId) : Promise.resolve([]),
    organizationId ? getDepartmentOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadClassificationOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadCategoryClassificationDefaults(organizationId) : Promise.resolve({}),
    params.draft && organizationId
      ? getReturnedDraftForEdit(organizationId, "ASSET", params.draft, capabilities.userId)
      : Promise.resolve(null),
    organizationId ? listSupplierNames(organizationId) : Promise.resolve([]),
  ]);

  return (
    <>
      <AssetForm
        locations={locations}
        categories={categories}
        departments={departments}
        classificationOptions={classificationOptions}
        categoryDefaults={categoryDefaults}
        draftId={draft?.id}
        supplierNames={supplierNames}
      />
      {draft ? <DraftPrefill formTestId="asset-form" payload={draft.payload} /> : null}
    </>
  );
}
