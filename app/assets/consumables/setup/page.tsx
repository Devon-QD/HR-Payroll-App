import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { CategoryForm, StarterCategoriesButton } from "@/src/modules/consumables/components/setup-forms";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { listCategories } from "@/src/modules/consumables/data/get-consumables";

export const metadata: Metadata = { title: "Consumables setup" };
export const dynamic = "force-dynamic";

export default async function ConsumablesCategoriesPage() {
  const access = await requireConsumablesManagePage();
  const categories = await listCategories(access.organizationId, true);
  return (
    <ConsumablesSetupFrame access={access} current="categories" description="How supplies are grouped. Colours and page yields show only for categories that need them.">
      <CalmCard title="Categories" meta={categories.length === 0 ? <StarterCategoriesButton /> : null}>
        <div className="space-y-4">
          {categories.map((c) => (
            <div key={c.id} className="flex items-end gap-2 border-b border-border pb-4 last:border-0">
              <div className="min-w-0 flex-1">
                <CategoryForm category={{ ...c, itemCount: c._count.items }} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {c._count.items} item{c._count.items === 1 ? "" : "s"}
                </p>
              </div>
              <RemoveRecordButton kind="consumableCategory" id={c.id} name={c.name} iconOnly size="sm" />
            </div>
          ))}
          <CategoryForm />
        </div>
      </CalmCard>
    </ConsumablesSetupFrame>
  );
}
