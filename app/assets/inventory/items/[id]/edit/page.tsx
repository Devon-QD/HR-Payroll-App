import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ItemForm } from "@/src/modules/inventory/components/item-form";
import { requireInventoryPage } from "@/src/modules/inventory/data/inventory-access";
import { getItemDetail, getItemFormOptions } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Edit inventory item" };
export const dynamic = "force-dynamic";

export default async function EditInventoryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireInventoryPage("inventory.items.manage"), params]);
  const [detail, options] = await Promise.all([getItemDetail(access.organizationId, id), getItemFormOptions(access.organizationId)]);
  if (!detail) notFound();
  const { item } = detail;
  // An archived category stays selectable for the item already in it.
  if (!options.categories.some((c) => c.id === item.categoryId)) options.categories.push({ id: item.categoryId, label: item.categoryPath });
  if (!options.units.some((u) => u.id === item.baseUnitId)) {
    options.units.push({ id: item.baseUnitId, name: item.baseUnit.name, code: "", allowsFraction: item.baseUnit.allowsFraction });
  }
  return (
    <PageShell size="lg">
      <BreadcrumbRecordName href={`/assets/inventory/items/${item.id}`} name={item.name} />
      <PageHeader title={`Edit ${item.name}`} description={item.sku} icon={Pencil} />
      <div className="mt-4">
        <ItemForm
          options={options}
          item={{
            id: item.id,
            name: item.name,
            sku: item.sku,
            categoryId: item.categoryId,
            baseUnitId: item.baseUnitId,
            brand: item.brand,
            model: item.model,
            description: item.description,
            barcode: item.barcode,
            responsibleDepartmentId: item.responsibleDepartmentId,
            tracksBatches: item.tracksBatches,
            tracksExpiry: item.tracksExpiry,
            notes: item.notes,
            attributes: item.attributes,
            hasMovements: detail.hasMovements,
          }}
          canSetLevels={false}
          canReceive={false}
          formKey=""
        />
      </div>
    </PageShell>
  );
}
