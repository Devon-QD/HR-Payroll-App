import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { AddStoreForm, StoreRowActions } from "@/src/modules/consumables/components/setup-forms";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { listStores, loadOnHand } from "@/src/modules/consumables/data/stock-facts";

export const metadata: Metadata = { title: "Supply stores" };
export const dynamic = "force-dynamic";

export default async function ConsumablesStoresPage() {
  const access = await requireConsumablesManagePage();
  const [stores, locations, onHand] = await Promise.all([
    listStores(access.organizationId),
    getLocationOptions(access.organizationId),
    loadOnHand(access.organizationId),
  ]);
  const units = new Map<string, number>();
  for (const [key, qty] of onHand) {
    const locationId = key.split(":")[1];
    units.set(locationId, (units.get(locationId) ?? 0) + qty);
  }
  const taken = new Set(stores.map((s) => s.locationId));
  return (
    <ConsumablesSetupFrame
      access={access}
      current="stores"
      description="The cupboards and rooms that hold supplies. They are your existing locations, so there is nothing new to keep in step."
    >
      <CalmCard title="Stores">
        {stores.length === 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">No stores yet. The first one you add becomes the main store, used by default when issuing and receiving.</p>
        ) : (
          <ul className="mb-4 divide-y divide-border">
            {stores.map((s) => (
              <li key={s.locationId} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {s.name} {s.isDefault ? <Badge variant="info">Main store</Badge> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {units.get(s.locationId) ?? 0} on the shelf ·{" "}
                    <Link href={`/assets/consumables/setup/levels?store=${s.locationId}`} className="text-primary underline">
                      Stock levels
                    </Link>
                  </p>
                </div>
                <StoreRowActions locationId={s.locationId} isDefault={s.isDefault} />
              </li>
            ))}
          </ul>
        )}
        <AddStoreForm locations={locations.filter((l) => !taken.has(l.id)).map((l) => ({ id: l.id, label: l.name }))} />
      </CalmCard>
    </ConsumablesSetupFrame>
  );
}
