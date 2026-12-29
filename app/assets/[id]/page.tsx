import { RecordDraftTrail } from "@/src/modules/admin/components/record-draft-trail";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { canDeleteAssets } from "@/src/modules/assets/authz/can-delete-assets";
import { AssetDetailView } from "@/src/modules/assets/components/asset-detail-view";
import { resolveAssetDetailSection } from "@/src/modules/assets/lib/asset-detail-sections";
import { getAssetDocuments } from "@/src/modules/assets/data/get-asset-documents";
import { getAssetCategoryDisplay } from "@/src/modules/assets/data/get-asset-categories";
import { loadAssetHistory, loadAssetPlaceHistory, loadAssetVerificationEntries } from "@/src/modules/assets/data/get-asset-overview";
import { loadClassificationOptions } from "@/src/modules/assets/data/get-asset-classifications";
import {
  getAssetAssignOptions,
  getAssetById,
  getPairableChildAssets,
} from "@/src/modules/assets/data/get-assets";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { RegistryReferencesCard } from "@/src/modules/registry/components/registry-references-card";
import { RecordComments } from "@/src/modules/admin/components/record-comments";
import { getRecordComments } from "@/src/modules/admin/data/get-record-comments";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AssetMaintenanceCard } from "@/src/modules/assets/components/asset-maintenance-card";
import { getResourceHistory } from "@/src/modules/assets/data/get-resource-history";
import { getAssetRepair } from "@/src/modules/assets/data/get-repairs";
import { getAssetMaintenance } from "@/src/modules/assets/data/get-maintenance";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";
import { todayIsoDate } from "@/src/lib/today";
import { AssetSetAsideCard } from "@/src/modules/assets/components/asset-set-aside-card";
import { getAssetSetAside, listStarters } from "@/src/modules/assets/data/get-set-aside";
import { AssetConsumablesCard } from "@/src/modules/inventory/components/asset-consumables-card";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { getAssetConsumableSpend, listAssetConsumables } from "@/src/modules/inventory/data/get-fits";
import { entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { SameModelCard } from "@/src/modules/assets/components/same-model-card";
import { listSameModel } from "@/src/modules/assets/data/get-same-model";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { departmentPathLabel } from "@/src/modules/assets/lib/department-tree";
import { loadLastSeen } from "@/src/modules/assets/data/get-last-seen";
import { UsesCard } from "@/src/modules/inventory/components/uses-card";
import { AssetCostCard } from "@/src/modules/assets/components/asset-cost-card";
import { assetCost } from "@/src/modules/assets/lib/asset-cost";
import { COST_CERTAINTY_LABELS, effectiveCostCertainty } from "@/src/modules/assets/lib/asset-certainty";
import { movementDay } from "@/src/modules/inventory/components/inventory-ui";
import { AssetRetirement } from "@/src/modules/assets/components/asset-retirement";
import { loadDisposals } from "@/src/modules/assets/data/get-disposals";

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
  const access = await requireAssetAccess("view");
  const { capabilities } = access;
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const initialSection = resolveAssetDetailSection(query.section ?? query.tab);

  const organizationId = await getSessionOrganizationId();
  const [asset, allDocuments, comments] = await Promise.all([
    getAssetById(id),
    getAssetDocuments(id),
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

  // Management controls follow this asset's scope; each action re-checks.
  const canManage = access.canOn("edit", asset);
  // What it cost is for those allowed to see it: repair costs and receipts too.
  const showsCost = access.canOn("view_cost", asset);
  const documents = showsCost ? allDocuments : allDocuments.filter((row) => row.kind !== "RECEIPT");
  const [options, pairableChildren, categoryDisplay, departments, verification, history, places, seen, classificationOptions, inventory, keptFor, starters, maintenance, supplierNames, repair, timeline] = await Promise.all([
    canManage ? getAssetAssignOptions() : Promise.resolve(null),
    canManage ? getPairableChildAssets(id) : Promise.resolve([]),
    getAssetCategoryDisplay(access.organizationId, asset),
    asset.responsibleDepartmentId ? loadDepartmentNodes(access.organizationId) : Promise.resolve([]),
    // Read by this asset's id, after the scoped getAssetById above.
    loadAssetVerificationEntries(access.organizationId, asset.id),
    loadAssetHistory(access.organizationId, asset.id),
    loadAssetPlaceHistory(access.organizationId, asset.id, asset.locationId),
    loadLastSeen([asset.id]),
    loadClassificationOptions(access.organizationId),
    getStockAccess().then(async (inv) =>
      inv && inv.organizationId === access.organizationId ? {
            access: inv,
            rows: (await listAssetConsumables(inv.organizationId, asset)).filter((row) => inv.canFor("inventory.view", row.categoryId)),
            // What the machine was given covers every kind of stock.
            spend: inv.within("inventory.cost.view") === null ? await getAssetConsumableSpend(inv.organizationId, asset.id) : null,
          }
        : null,
    ),
    getAssetSetAside(access.organizationId, asset.id),
    access.canOn("assign", asset) && asset.status === "AVAILABLE" ? listStarters(access.organizationId) : Promise.resolve([]),
    getAssetMaintenance(access.organizationId, asset.id, asset.currencyCode, todayIsoDate(), showsCost),
    canManage ? listSupplierNames(access.organizationId) : Promise.resolve([]),
    getAssetRepair(access.organizationId, asset.id),
    getStockAccess().then((inv) => getResourceHistory(access.organizationId, { assetId: asset.id }, { assets: access.where("view"), stock: inv?.within("inventory.view"), showsCost })),
  ]);
  // Every machine of this model, where each is and the stock issued to it.
  const sameModel = await listSameModel(access, asset, inventory && inventory.access.within("inventory.view") === null ? { showsCost: inventory.access.within("inventory.cost.view") === null } : null);
  const canAddAssets = entersAnyAsset(access) || access.canOn("register", asset);
  const disposal = (await loadDisposals(access.organizationId, [asset])).get(asset.id);
  const spend = inventory?.spend ?? null;
  const ended = ["RETIRED", "LOST", "STOLEN"].includes(asset.status);
  const cost = showsCost
    ? assetCost({
        purchase: asset.purchaseCostCertainty === "CONFIRMED_ZERO" ? 0 : asset.purchaseCost !== null ? Number(asset.purchaseCost.toString()) : null,
        estimated: asset.purchaseCostCertainty === "ESTIMATED",
        visits: maintenance.visits,
        supplies: spend?.total ?? null,
        start: asset.receivedDate ?? asset.purchaseDate,
        until: (ended ? disposal?.on : null) ?? todayIsoDate(),
        inUse: !ended,
      })
    : null;
  const certainty = effectiveCostCertainty(asset.purchaseCost?.toString(), asset.purchaseCostCertainty);
  const purchaseText = certainty === "ESTIMATED" ? "About" : certainty === "UNKNOWN" || certainty === "NOT_APPLICABLE" ? COST_CERTAINTY_LABELS[certainty] : certainty === null ? "Not recorded" : null;
  const responsibleDepartment = asset.responsibleDepartmentId
    ? {
        id: asset.responsibleDepartmentId,
        label: departmentPathLabel(asset.responsibleDepartmentId, departments),
      }
    : null;

  return (
    <>
      <BreadcrumbRecordName href={`/assets/${asset.id}`} name={asset.assetNumber} />
      <AssetDetailView
        asset={asset}
        documents={documents}
        canManage={canManage}
        canReinstate={access.canOn("approve_disposal", asset)}
        options={options}
        pairableChildren={pairableChildren}
        initialSection={initialSection}
        categoryDisplay={categoryDisplay}
        responsibleDepartment={responsibleDepartment}
        verification={verification}
        history={history}
        timeline={timeline}
        places={places}
        lastSeen={seen.get(asset.id) ?? null}
        retirement={disposal ? <AssetRetirement asset={asset} disposal={disposal} showsMoney={access.canOn("view_cost", asset)} /> : null}
        repair={{ view: repair, canAct: canManage, showsCost, suppliers: supplierNames, today: todayIsoDate() }}
        canMarkSeen={(canManage || access.canOn("verify", asset)) && !["RETIRED", "LOST", "STOLEN"].includes(asset.status)}
        hasClassifications={classificationOptions.some((option) => option.isActive)}
        comments={
          <>
            {canManage ? <RecordDraftTrail organizationId={access.organizationId} kind="ASSET" recordId={asset.id} /> : null}
            {comments ? <RecordComments data={comments} /> : null}
          </>
        }
        references={
          <RegistryReferencesCard
            target={{ type: "ASSET", id: asset.id, label: asset.assetNumber }}
            returnTo={`/assets/${asset.id}`}
          />
        }
        stock={
          inventory ? (
            <AssetConsumablesCard
              assetId={asset.id}
              rows={inventory.rows}
              canIssue={inventory.access.can("inventory.issue") && inventory.rows.every((row) => inventory.access.canFor("inventory.issue", row.categoryId))}
              canManage={inventory.access.can("inventory.items.manage")}
              spend={inventory.spend}
            />
          ) : null
        }
        maintenance={<AssetMaintenanceCard assetId={asset.id} view={maintenance} canEdit={canManage} suppliers={supplierNames} today={todayIsoDate()} />}
        sideCards={
          <>
            {cost ? (
              <AssetCostCard
                cost={cost}
                currency={asset.currencyCode}
                purchaseText={purchaseText}
                proceeds={disposal?.proceeds ?? null}
                canFill={access.canOn("edit_financial", asset) && canManage}
                assetId={asset.id}
                suppliesNote={spend && spend.issues > 0 ? `Supplies: ${spend.issues} issue${spend.issues === 1 ? "" : "s"}${spend.since ? ` since ${movementDay(spend.since)}` : ""}${spend.uncosted ? `; ${spend.uncosted} without a recorded cost, left out` : ""}.` : null}
              />
            ) : null}
            <AssetSetAsideCard
              assetId={asset.id}
              keptFor={keptFor}
              starters={starters}
              available={asset.status === "AVAILABLE" && !asset.parentAssetId}
              canAssign={access.canOn("assign", asset)}
            />
            <UsesCard of={{ assetId: asset.id }} />
            <SameModelCard assetId={asset.id} view={sameModel} canAdd={canAddAssets} canManageFits={Boolean(inventory?.access.can("inventory.items.manage"))} canDeploy={access.can("assign")} currency={asset.currencyCode} />
          </>
        }
        canDelete={canDeleteAssets(access.capabilities) && access.canOn("approve_disposal", asset)}
      />
    </>
  );
}
