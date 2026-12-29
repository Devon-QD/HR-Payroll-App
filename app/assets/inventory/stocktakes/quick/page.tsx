import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { QuickCountForm } from "@/src/modules/inventory/components/quick-count-form";
import { getQuickCount } from "@/src/modules/inventory/data/get-quick-count";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Quick count" };
export const dynamic = "force-dynamic";

export default async function QuickCountPage({ searchParams }: { searchParams: Promise<{ place?: string }> }) {
  const access = await requireStockPage();
  if (!access.can("inventory.stocktake")) notFound();
  const { place: wanted } = await searchParams;
  const count = await getQuickCount(access.organizationId, access.within("inventory.stocktake"), wanted);
  const canSetUp = access.can("inventory.items.manage");

  return (
    <InventoryFrame access={access} current="stocktakes" title="Quick count" description="Type how many are left. Anything missing since last time is recorded as used.">
      {count.place && count.items.length ? (
        <CalmCard title={count.place.label}>
          {count.places.length > 1 ? (
            <nav className="mb-3 flex flex-wrap gap-1.5" aria-label="Place">
              {count.places.map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant={p.id === count.place!.id ? "default" : "outline"}
                  nativeButton={false}
                  render={<Link href={`/assets/inventory/stocktakes/quick?place=${p.id}`} aria-current={p.id === count.place!.id ? "page" : undefined} />}
                >
                  {p.label}
                </Button>
              ))}
            </nav>
          ) : null}
          <QuickCountForm key={count.place.id} locationId={count.place.id} items={count.items} />
        </CalmCard>
      ) : (
        <EmptyState
          variant="dashed"
          description={
            count.hasSelfServe
              ? "Nothing to count yet. Items show here once some have been received."
              : canSetUp
                ? "Choose which kinds of stock staff just take, such as pens and paper."
                : "No kind of stock is set to Staff just take it yet. Ask whoever sets up Inventory."
          }
          action={
            !count.hasSelfServe && canSetUp ? (
              <Button nativeButton={false} render={<Link href="/assets/inventory/settings" />}>
                Choose in Settings
              </Button>
            ) : undefined
          }
        />
      )}
    </InventoryFrame>
  );
}
