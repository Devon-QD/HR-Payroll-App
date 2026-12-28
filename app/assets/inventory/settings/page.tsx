import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { CategoryForm, DeleteCategoryButton, StarterSetupButton } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { prisma } from "@/lib/prisma";
import { listCategories } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Inventory categories" };
export const dynamic = "force-dynamic";

export default async function InventoryCategoriesPage() {
  const access = await requireSettingsPage("categories");
  const canChooseRegister = Boolean(access.assets?.canEverywhere("configure_categories"));
  const [categories, registers] = await Promise.all([
    listCategories(access.organizationId),
    canChooseRegister
      ? prisma.assetManagementGroup.findMany({
          where: { organizationId: access.organizationId, isActive: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true },
        })
      : null,
  ]);
  const parents = categories.filter((c) => c.depth < 3).map((c) => ({ id: c.id, path: c.path, depth: c.depth }));
  return (
    <SettingsFrame access={access} current="categories" description="How stock is grouped, and which register looks after each kind. People who manage that register can receive, issue and count it.">
      <CalmCard title="Categories" meta={categories.length === 0 ? <StarterSetupButton /> : <span className="text-xs text-muted-foreground">{categories.length} in all</span>}>
        {categories.length === 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">
            Nothing here yet. Start from the usual list (printer supplies, paper, stationery, cleaning, IT accessories, pantry, safety) and change it to suit, or add your own below.
          </p>
        ) : null}
        <div className="space-y-4">
          {categories.map((c) => (
            <div key={c.id} className="flex items-end gap-2 border-b border-border pb-4 last:border-0" style={{ paddingLeft: `${c.depth * 1.25}rem` }}>
              <div className="min-w-0 flex-1">
                <CategoryForm category={c} parents={parents} registers={registers} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {c.itemCount} item{c.itemCount === 1 ? "" : "s"}
                  {registers ? "" : ` · looked after by ${c.lookedAfterBy?.name ?? "no register"}`}
                  {c.childCount ? ` · ${c.childCount} subcategor${c.childCount === 1 ? "y" : "ies"}` : ""}
                </p>
              </div>
              {c.itemCount === 0 && c.childCount === 0 ? <DeleteCategoryButton id={c.id} name={c.name} /> : null}
            </div>
          ))}
          <CategoryForm parents={parents} registers={registers} />
        </div>
      </CalmCard>
    </SettingsFrame>
  );
}
