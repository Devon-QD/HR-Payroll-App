import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { locationPathLabel } from "@/src/modules/assets/lib/location-tree";
import { AddStockLocationForm, StockLocationActions } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { listLocationTree, listStockLocations } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Stock locations" };
export const dynamic = "force-dynamic";

export default async function StockLocationsPage() {
  const access = await requireSettingsPage("locations");
  const [stock, tree] = await Promise.all([listStockLocations(access.organizationId), listLocationTree(access.organizationId)]);
  const taken = new Set(stock.map((s) => s.locationId));
  const options = tree
    .filter((t) => !taken.has(t.id))
    .map((t) => ({ id: t.id, label: locationPathLabel(t.id, tree) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return (
    <SettingsFrame
      access={access}
      current="locations"
      description="The store rooms, cupboards, shelves and bins that hold stock. They come from the one location list in Assets → Locations."
    >
      <CalmCard title="Places that hold stock" action={{ label: "Manage locations", href: "/assets/locations" }}>
        {stock.length === 0 ? (
          <p className="mb-4 text-sm text-muted-foreground">
            None yet. Add your store room below. Need a shelf or bin that isn&apos;t listed? Add it under the room in{" "}
            <Link href="/assets/locations" className="text-primary underline">
              Assets → Locations
            </Link>{" "}
            (kinds Shelf / cabinet and Bin / drawer), then come back.
          </p>
        ) : (
          <ul className="mb-4 divide-y divide-border">
            {stock.map((s) => (
              <li key={s.locationId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="font-medium">
                    {s.path}
                    {s.isDefault ? (
                      <Badge variant="default" className="ml-2">
                        Default
                      </Badge>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">{[s.kindLabel, s.hasStock ? "Holds stock now" : "Empty"].filter(Boolean).join(" · ")}</p>
                </div>
                <StockLocationActions locationId={s.locationId} name={s.name} isDefault={s.isDefault} />
              </li>
            ))}
          </ul>
        )}
        <AddStockLocationForm options={options} />
      </CalmCard>
    </SettingsFrame>
  );
}
