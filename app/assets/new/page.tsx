import { getEquipmentLine } from "@/src/modules/inventory/data/get-on-order";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import type { Metadata } from "next";
import { getModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { notFound, redirect } from "next/navigation";

import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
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
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "New asset",
};

export const dynamic = "force-dynamic";

/** The assets team and register managers enter new assets as drafts; a second person approves. */
export default async function NewAssetPage({ searchParams }: { searchParams: Promise<{ draft?: string; like?: string; register?: string; order?: string; kind?: string; make?: string; model?: string }> }) {
  const [enabled, access, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getAssetAccess(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!access) redirect("/login");
  if (!canSubmitAssetDrafts(access)) notFound();
  const anyRegister = entersAnyAsset(access);

  const [locations, usable, departments, classificationOptions, categoryDefaults, draft, supplierNames, modelNames] = await Promise.all([
    getAssetLocations(),
    organizationId
      ? getRegistrationCategories(organizationId, null, anyRegister ? undefined : (category) => access.canInCategory("register", category))
      : Promise.resolve([]),
    organizationId ? getDepartmentOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadClassificationOptions(organizationId) : Promise.resolve([]),
    organizationId ? loadCategoryClassificationDefaults(organizationId) : Promise.resolve({}),
    params.draft && organizationId
      ? getReturnedDraftForEdit(organizationId, "ASSET", params.draft, access.capabilities.userId)
      : Promise.resolve(null),
    organizationId ? listSupplierNames(organizationId) : Promise.resolve([]),
    organizationId ? getModelNameOptions(organizationId) : Promise.resolve({ makes: [], models: [] }),
  ]);
  // "Add another of this model": the shared details of the machine named, scoped to what this person may see.
  const like = !draft && params.like ? await getModelTemplate(access, params.like) : null;

  const order = !draft && !like && anyRegister && organizationId ? await getEquipmentLine(organizationId, params.order) : null;

  // Carried over from Add: what was typed or picked there.
  const started =
    !draft && !like && !order && (params.kind || params.make || params.model)
      ? { ...(params.kind ? { categoryDefinitionId: params.kind } : {}), ...(params.make ? { manufacturer: params.make.slice(0, 120) } : {}), ...(params.model ? { modelName: params.model.slice(0, 120) } : {}) }
      : null;

  // Opened from a register: its own categories. A returned or copied asset keeps every choice.
  const own = !draft && !like && params.register ? usable.filter((category) => category.groupId === params.register) : [];
  const categories = own.length > 0 ? own : usable;

  if (categories.length === 0 && !anyRegister) {
    return (
      <PageShell>
        <PageHeader title="New asset" description="Add an asset to a register you manage." />
        <HubEmptyState message="Your registers have no categories yet. Ask an administrator to add one under Asset setup, then come back." />
      </PageShell>
    );
  }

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
        orderLineId={order?.id}
        notice={
          order ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="order-line-note">
              From order <span className="font-medium text-foreground">{order.reference}</span>: {order.name}. This enters one of them.
            </p>
          ) : like ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="asset-like-note">
              Filled in from another <span className="font-medium text-foreground">{like.label}</span>. Add this one&apos;s serial number, and where it goes or who gets it.
            </p>
          ) : null
        }
      />
      {order ? <DraftPrefill formTestId="asset-form" payload={order.payload} /> : null}
      {draft ? <DraftPrefill formTestId="asset-form" payload={draft.payload} /> : null}
      {started ? <DraftPrefill formTestId="asset-form" payload={started} /> : null}
      {like ? <DraftPrefill formTestId="asset-form" payload={like.payload} /> : null}
    </>
  );
}
