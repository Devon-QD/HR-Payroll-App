import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import type { Metadata } from "next";
import { getModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { notFound, redirect } from "next/navigation";

import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { AssetForm } from "@/src/modules/assets/components/asset-form";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getModelTemplate } from "@/src/modules/assets/data/get-same-model";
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
export default async function NewAssetPage({ searchParams }: { searchParams: Promise<{ draft?: string; like?: string }> }) {
  const [enabled, capabilities, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!capabilities) redirect("/login");
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit)) notFound();

  const [locations, categories, departments, classificationOptions, categoryDefaults, draft, supplierNames, modelNames] = await Promise.all([
    getAssetLocations(),
    organizationId ? getRegistrationCategories(organizationId) : Promise.resolve([]),
    organizationId ? getDepartmentOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadClassificationOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadCategoryClassificationDefaults(organizationId) : Promise.resolve({}),
    params.draft && organizationId
      ? getReturnedDraftForEdit(organizationId, "ASSET", params.draft, capabilities.userId)
      : Promise.resolve(null),
    organizationId ? listSupplierNames(organizationId) : Promise.resolve([]),
    organizationId ? getModelNameOptions(organizationId) : Promise.resolve({ makes: [], models: [] }),
  ]);
  // "Add another of this model": the shared details of the machine named, scoped to what this person may see.
  const access = !draft && params.like ? await getAssetAccess() : null;
  const like = access && params.like ? await getModelTemplate(access, params.like) : null;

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
        modelNames={modelNames}
        notice={
          like ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="asset-like-note">
              Filled in from another <span className="font-medium text-foreground">{like.label}</span>. Add this one&apos;s serial number, and where it goes or who gets it.
            </p>
          ) : null
        }
      />
      {draft ? <DraftPrefill formTestId="asset-form" payload={draft.payload} /> : null}
      {like ? <DraftPrefill formTestId="asset-form" payload={like.payload} /> : null}
    </>
  );
}
