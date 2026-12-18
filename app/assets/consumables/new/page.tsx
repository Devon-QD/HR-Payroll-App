import type { Metadata } from "next";
import { PackagePlus } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ItemForm } from "@/src/modules/consumables/components/item-form";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { listCategories, listRegisterModels, listSuppliers } from "@/src/modules/consumables/data/get-consumables";
import { listStores } from "@/src/modules/consumables/data/stock-facts";

export const metadata: Metadata = { title: "Add a supply item" };
export const dynamic = "force-dynamic";

export default async function NewConsumablePage() {
  const access = await requireConsumablesManagePage();
  const [categories, suppliers, stores, register] = await Promise.all([
    listCategories(access.organizationId),
    listSuppliers(access.organizationId),
    listStores(access.organizationId),
    listRegisterModels(access.organizationId),
  ]);
  return (
    <PageShell size="md">
      <PageHeader title="Add a supply item" description="Something you keep on a shelf and hand out: a toner, a ream of paper, a cleaning product." icon={PackagePlus} />
      <ItemForm
        categories={categories}
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        stores={stores}
        models={register.models}
        cancelHref="/assets/consumables"
      />
    </PageShell>
  );
}
