import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { DeleteUnitButton, StarterSetupButton, UnitForm } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { listUnits } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Inventory units" };
export const dynamic = "force-dynamic";

export default async function InventoryUnitsPage() {
  const access = await requireSettingsPage("units");
  const units = await listUnits(access.organizationId);
  return (
    <SettingsFrame access={access} current="units" description="What stock is counted in. An item can also be received in packs (a box of 12) that are worked out for you.">
      <CalmCard title="Units of measure" meta={units.length === 0 ? <StarterSetupButton /> : null}>
        <div className="space-y-4">
          {units.map((u) => (
            <div key={u.id} className="flex items-end gap-2 border-b border-border pb-4 last:border-0">
              <div className="min-w-0 flex-1">
                <UnitForm unit={u} />
                <p className="mt-1 text-xs text-muted-foreground">
                  {u._count.baseFor} item{u._count.baseFor === 1 ? "" : "s"} counted in it{u._count.packs ? ` · ${u._count.packs} pack size${u._count.packs === 1 ? "" : "s"}` : ""}
                </p>
              </div>
              {u._count.baseFor + u._count.packs === 0 ? <DeleteUnitButton id={u.id} name={u.name} /> : null}
            </div>
          ))}
          <UnitForm />
        </div>
      </CalmCard>
    </SettingsFrame>
  );
}
