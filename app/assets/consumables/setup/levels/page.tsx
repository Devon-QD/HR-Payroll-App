import type { Metadata } from "next";

import Link from "@/src/components/app/link";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { LevelsEditor } from "@/src/modules/consumables/components/setup-forms";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { getLevelsEditor } from "@/src/modules/consumables/data/get-consumables";

export const metadata: Metadata = { title: "Stock levels" };
export const dynamic = "force-dynamic";

export default async function ConsumablesLevelsPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  const [access, params] = await Promise.all([requireConsumablesManagePage(), searchParams]);
  const { stores, store, rows } = await getLevelsEditor(access.organizationId, params.store ?? null);
  return (
    <ConsumablesSetupFrame
      access={access}
      current="levels"
      description="For each item in a store: Low warns you, Reorder at puts it on the reorder list, and orders fill up to the Maximum (or a fixed amount)."
    >
      {!store ? (
        <EmptyState variant="dashed" description="Add a store first, under Stores." />
      ) : (
        <>
          {stores.length > 1 ? (
            <nav aria-label="Stores" className="flex flex-wrap gap-1">
              {stores.map((s) => (
                <Link
                  key={s.locationId}
                  href={`/assets/consumables/setup/levels?store=${s.locationId}`}
                  aria-current={s.locationId === store.locationId ? "page" : undefined}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm",
                    s.locationId === store.locationId ? "border-primary bg-tint font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {s.name}
                </Link>
              ))}
            </nav>
          ) : null}
          {rows.length === 0 ? (
            <EmptyState variant="dashed" description="No items yet." />
          ) : (
            <LevelsEditor key={store.locationId} locationId={store.locationId} rows={rows} />
          )}
        </>
      )}
    </ConsumablesSetupFrame>
  );
}
