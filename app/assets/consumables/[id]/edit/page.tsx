import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { prisma } from "@/lib/prisma";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ItemForm } from "@/src/modules/consumables/components/item-form";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { listCategories, listSuppliers } from "@/src/modules/consumables/data/get-consumables";
import { listStores } from "@/src/modules/consumables/data/stock-facts";

export const metadata: Metadata = { title: "Edit supply item" };
export const dynamic = "force-dynamic";

export default async function EditConsumablePage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireConsumablesManagePage(), params]);
  const [item, categories, suppliers, stores] = await Promise.all([
    prisma.consumableItem.findFirst({ where: { id, organizationId: access.organizationId } }),
    listCategories(access.organizationId, true),
    listSuppliers(access.organizationId),
    listStores(access.organizationId),
  ]);
  if (!item) notFound();
  return (
    <PageShell size="md">
      <BreadcrumbRecordName href={`/assets/consumables/${item.id}`} name={item.name} />
      <PageHeader
        title={`Edit ${item.name}`}
        icon={Pencil}
        actions={<RemoveRecordButton kind="consumableItem" id={item.id} name={item.name} label="Delete item" />}
      />
      <ItemForm
        item={{ ...item, standardCost: item.standardCost === null ? null : Number(item.standardCost) }}
        categories={categories.filter((c) => c.isActive || c.id === item.categoryId)}
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        stores={stores}
        models={[]}
        cancelHref={`/assets/consumables/${item.id}`}
      />
    </PageShell>
  );
}
