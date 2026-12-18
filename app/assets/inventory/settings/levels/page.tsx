import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { LevelsForm } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { listCategories, listPolicies } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Stock levels" };
export const dynamic = "force-dynamic";

export default async function StockLevelsPage() {
  const access = await requireSettingsPage("levels");
  const [policies, categories] = await Promise.all([listPolicies(access.organizationId), listCategories(access.organizationId)]);
  const org = policies.find((p) => !p.categoryId && !p.itemId && !p.locationId) ?? null;
  const top = categories.filter((c) => c.depth === 0);
  return (
    <SettingsFrame
      access={access}
      current="levels"
      description="When stock counts as getting low. Set a default here, change it for a category, and fine-tune it on each item (or per location on the item)."
    >
      <CalmCard title="Default for every item">
        <p className="mb-3 text-sm text-muted-foreground">Used wherever a category or item doesn&apos;t set its own. Leave boxes blank for no default.</p>
        <LevelsForm scope={{}} values={org} />
      </CalmCard>
      <CalmCard title="By category">
        {categories.length === 0 ? <p className="text-sm text-muted-foreground">Add categories first.</p> : null}
        <div className="space-y-5">
          {categories.map((c) => {
            const own = policies.find((p) => p.categoryId === c.id) ?? null;
            const parent = c.parentId ? (policies.find((p) => p.categoryId === c.parentId) ?? org) : org;
            return (
              <details key={c.id} open={Boolean(own)} className="rounded-lg border border-border p-3" style={{ marginLeft: `${c.depth * 1.25}rem` }}>
                <summary className="cursor-pointer text-sm font-medium">
                  {c.path}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">{own ? "Own levels" : "Uses the level above"}</span>
                </summary>
                <div className="mt-3">
                  <LevelsForm scope={{ categoryId: c.id }} values={own} inherited={parent} compact />
                </div>
              </details>
            );
          })}
        </div>
        {top.length ? <p className="mt-3 text-xs text-muted-foreground">Blank boxes show, greyed, what applies from the level above.</p> : null}
      </CalmCard>
    </SettingsFrame>
  );
}
