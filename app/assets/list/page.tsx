import type { Metadata } from "next";
import { ListPlus } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { ListGridForm } from "@/src/components/list-grid/list-grid-form";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { checkAssets, sendAssets } from "@/src/modules/assets/actions/asset-list";
import { canSubmitAssetDrafts } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { ASSET_LIST_COLUMNS } from "@/src/modules/assets/lib/asset-list";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { loadAssetListChoices } from "@/src/modules/assets/services/asset-list";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";

export const metadata: Metadata = { title: "Add a list of assets" };
export const dynamic = "force-dynamic";

/** Different assets in one go, typed or pasted. A second person approves the list. */
export default async function AssetListPage() {
  const [enabled, access] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess()]);
  if (!enabled) notFound();
  if (!access) redirect("/login");
  if (!canSubmitAssetDrafts(access)) notFound();
  const [choices, names, suppliers] = await Promise.all([loadAssetListChoices(access.organizationId), getModelNameOptions(access.organizationId), listSupplierNames(access.organizationId)]);
  // A name used twice is suggested by its whole path.
  const short = (options: { name: string; label: string }[]) => options.map((o) => (options.filter((x) => x.name === o.name).length > 1 ? o.label : o.name));
  const suggestions: Record<string, readonly string[]> = {
    kind: short(choices.kinds),
    manufacturer: names.makes.map((m) => m.name),
    modelName: [...new Set(names.models.map((m) => m.name))],
    location: choices.locations.map((l) => l.label),
    department: choices.departments.map((d) => d.label),
    condition: choices.conditions.map((c) => c.label),
    supplierName: suppliers,
  };
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader title="Add a list of assets" icon={ListPlus} description="Different things in one go. Check the list, fix what it points out, then send it. Someone else approves new assets." />
      <div className="mt-4">
        <ListGridForm
          columns={ASSET_LIST_COLUMNS.map((column) => (suggestions[column.key] ? { ...column, options: suggestions[column.key] } : column))}
          noun={{ one: "line", many: "lines" }}
          saveLabel="Send {n} for review"
          check={checkAssets}
          save={sendAssets}
          doneHref="/assets/attention?view=entries&submitted=1"
          testId="asset-list"
        />
      </div>
    </PageShell>
  );
}
