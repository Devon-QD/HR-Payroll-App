import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { AssetBulkReceiveForm } from "@/src/modules/assets/components/asset-bulk-receive-form";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { getModelTemplate } from "@/src/modules/assets/data/get-same-model";
import { getEquipmentLine } from "@/src/modules/inventory/data/get-on-order";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Bulk receive assets",
};

export const dynamic = "force-dynamic";

/** A batch is entered for review; a second person on the assets team approves it. */
export default async function AssetBulkReceivePage({ searchParams }: { searchParams: Promise<{ draft?: string; like?: string; order?: string }> }) {
  const [enabled, capabilities, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!capabilities) redirect("/login");
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit)) notFound();

  const [locations, draft, modelNames, supplierNames] = await Promise.all([
    getAssetLocations(),
    params.draft && organizationId
      ? getReturnedDraftForEdit(organizationId, "ASSET", params.draft, capabilities.userId)
      : Promise.resolve(null),
    organizationId ? getModelNameOptions(organizationId) : Promise.resolve({ makes: [], models: [] }),
    organizationId ? listSupplierNames(organizationId) : Promise.resolve([]),
  ]);
  // "Add several of this model": the shared details of the machine named, scoped to what this person may see.
  const access = !draft && params.like ? await getAssetAccess() : null;
  const template = access && params.like ? await getModelTemplate(access, params.like) : null;
  const order = !draft && organizationId ? await getEquipmentLine(organizationId, params.order) : null;
  // A returned batch keeps the machine it was filled in from.
  const draftLike = typeof draft?.payload.likeAssetId === "string" ? draft.payload.likeAssetId : null;
  const like = template && params.like ? { assetId: params.like, payload: template.payload } : draftLike ? { assetId: draftLike, payload: {} } : null;

  return (
    <PageShell>
      <AssetBulkReceiveForm
        locations={locations}
        draftId={draft?.id}
        initialPairAccessories={draft?.payload.pairAccessories === "1"}
        modelNames={modelNames}
        supplierNames={supplierNames}
        like={like}
        orderLineId={order?.id}
        notice={
          order ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="order-line-note">
              From order <span className="font-medium text-foreground">{order.reference}</span>: {order.name}. {order.left > 0 ? `${order.left} still to come. ` : ""}Add the make, model and one serial number for each that arrived.
            </p>
          ) : template ? (
            <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="bulk-like-note">
              Filled in from <span className="font-medium text-foreground">{template.label}</span>. Its category details, department and
              description are copied to each one. Check the dates and cost, then add the serial numbers.
            </p>
          ) : null
        }
      />
      {order ? <DraftPrefill formTestId="bulk-receive-form" payload={order.payload} /> : null}
      {draft ? <DraftPrefill formTestId="bulk-receive-form" payload={draft.payload} /> : null}
    </PageShell>
  );
}
