import { RecordDraftTrail } from "@/src/modules/admin/components/record-draft-trail";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { canDeleteAssets } from "@/src/modules/assets/authz/can-delete-assets";
import { AssetDetailView } from "@/src/modules/assets/components/asset-detail-view";
import { MachineSuppliesPanel } from "@/src/modules/consumables/components/machine-supplies-panel";
import { canSeeConsumables } from "@/src/modules/consumables/data/consumables-access";
import { getMachineConsumables, getStockFormOptions, suppliesOnlyForMachine } from "@/src/modules/consumables/data/get-consumables";
import { resolveAssetDetailSection } from "@/src/modules/assets/lib/asset-detail-sections";
import { getAssetDocuments } from "@/src/modules/assets/data/get-asset-documents";
import { getAssetCategoryDisplay } from "@/src/modules/assets/data/get-asset-categories";
import { loadAssetHistory, loadAssetVerificationEntries } from "@/src/modules/assets/data/get-asset-overview";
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
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { loadDepartmentNodes } from "@/src/modules/assets/data/get-departments";
import { departmentPathLabel } from "@/src/modules/assets/lib/department-tree";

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
  const [asset, documents, comments] = await Promise.all([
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
  const [options, pairableChildren, categoryDisplay, departments, verification, history, classificationOptions] = await Promise.all([
    canManage ? getAssetAssignOptions() : Promise.resolve(null),
    canManage ? getPairableChildAssets(id) : Promise.resolve([]),
    getAssetCategoryDisplay(access.organizationId, asset),
    asset.responsibleDepartmentId ? loadDepartmentNodes(access.organizationId) : Promise.resolve([]),
    // Read by this asset's id, after the scoped getAssetById above.
    loadAssetVerificationEntries(access.organizationId, asset.id),
    loadAssetHistory(access.organizationId, asset.id),
    loadClassificationOptions(access.organizationId),
  ]);
  // Supplies tab: for people who see consumables, on machines that take any.
  const showSupplies = canSeeConsumables(capabilities) ;
  const machineSupplies = showSupplies ? await getMachineConsumables(access.organizationId, asset) : null;
  const suppliesOptions =
    machineSupplies && machineSupplies.items.length && capabilities.can("consumables.manage")
      ? await getStockFormOptions(access.organizationId)
      : null;
  // Disposing the machine: warn about supplies nothing else takes.
  const suppliesOnlyHere =
    machineSupplies && machineSupplies.items.length && canManage
      ? await suppliesOnlyForMachine(access.organizationId, asset.id, machineSupplies.items.map((p) => p.item))
      : [];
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
        options={options}
        pairableChildren={pairableChildren}
        initialSection={initialSection}
        categoryDisplay={categoryDisplay}
        responsibleDepartment={responsibleDepartment}
        verification={verification}
        history={history}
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
        canDelete={canDeleteAssets(access.capabilities) && access.canOn("approve_disposal", asset)}
        supplies={
          machineSupplies && machineSupplies.items.length
            ? {
                count: machineSupplies.items.length,
                onlyHere: suppliesOnlyHere,
                panel: <MachineSuppliesPanel assetId={asset.id} data={machineSupplies} options={suppliesOptions} />,
              }
            : null
        }
      />
    </>
  );
}
