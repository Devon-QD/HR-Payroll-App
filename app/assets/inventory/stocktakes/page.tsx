import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { Term } from "@/src/components/ui/term";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { StartCountForm } from "@/src/modules/inventory/components/stocktake-forms";
import { NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { isWithin } from "@/src/modules/inventory/lib/stock-registers";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { listCategories, listStockLocations } from "@/src/modules/inventory/data/get-inventory";
import { countsWithin, listStocktakes } from "@/src/modules/inventory/data/get-stocktakes";
import { STOCKTAKE_STATUS_LABELS } from "@/src/modules/inventory/lib/stocktakes";

export const metadata: Metadata = { title: "Stocktakes" };
export const dynamic = "force-dynamic";

const TONE = { COUNTING: "info", SUBMITTED: "info", APPROVED: "success", CANCELLED: "secondary" } as const;

export default async function InventoryStocktakesPage({ searchParams }: { searchParams: Promise<{ register?: string }> }) {
  const access = await requireStockPage();
  const canCount = access.can("inventory.stocktake");
  if (!canCount && !access.can("inventory.stocktake.approve")) notFound();
  const { register } = await searchParams;
  const within = countsWithin(access);
  const [rows, places, categories] = await Promise.all([
    listStocktakes(access.organizationId, within),
    canCount ? listStockLocations(access.organizationId) : Promise.resolve([]),
    canCount ? listCategories(access.organizationId) : Promise.resolve([]),
  ]);
  // Opened from Count for one register: its kinds are ticked. What staff just take has the quick count.
  const ticked = register ? categories.filter((c) => c.isActive && c.givenOut !== "SELF_SERVE" && (c.lookedAfterBy?.id ?? NO_REGISTER) === register) : [];
  const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(`${isoDateInTimeZone(new Date())}T12:00:00Z`));

  return (
    <InventoryFrame
      access={access}
      current="stocktakes"
      description={
        <>
          <Term code="STOCKTAKE">Count what is on the shelves</Term>. Differences are explained, approved, and then the
          stock is set to the count in one movement.
        </>
      }
      actions={
        canCount ? (
          <>
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/count" />}>
              What is due
            </Button>
            <Button nativeButton={false} render={<Link href="/assets/inventory/stocktakes/quick" />}>
              Quick count
            </Button>
          </>
        ) : null
      }
    >
      {canCount ? (
        <CalmCard title="Start a count">
          <StartCountForm
            key={register ?? "all"}
            ticked={ticked.map((c) => c.id)}
            defaultTitle={`${ticked[0]?.lookedAfterBy ? `${ticked[0].lookedAfterBy.name} count` : "Stock count"}, ${month}`}
            places={places.filter((p) => p.holdsStock).map((p) => ({ id: p.locationId, label: p.path }))}
            categories={categories.filter((c) => c.isActive && isWithin(access.within("inventory.stocktake"), c.id)).map((c) => ({ id: c.id, label: c.name, depth: c.depth }))}
          />
        </CalmCard>
      ) : null}
      <DataTable
        caption="Stocktakes"
        rows={rows}
        getRowId={(r) => r.id}
        rowHref={(r) => `/assets/inventory/stocktakes/${r.id}`}
        rowLabel={(r) => `Open ${r.number}`}
        empty={
          <EmptyState
            variant="dashed"
            description={canCount ? "No counts yet. Use Start a count above to count the shelves." : "No counts yet."}
          />
        }
        columns={[
          {
            id: "count",
            header: "Count",
            cell: (r) => (
              <span className="flex flex-col">
                <span className="font-medium text-foreground">{r.title}</span>
                <span className="text-xs text-muted-foreground">
                  {r.number} · {formatDisplayDate(isoDateInTimeZone(r.startedAt))}
                  {r.startedBy ? ` · ${r.startedBy}` : ""}
                </span>
              </span>
            ),
          },
          { id: "places", header: "Places", hideBelow: "md", cell: (r) => <span className="line-clamp-2">{r.places}</span> },
          { id: "progress", header: "Counted", align: "end", cell: (r) => `${r.counted} of ${r.lines}` },
          { id: "diff", header: "Differences", align: "end", hideBelow: "sm", cell: (r) => (r.counted ? r.differences : "—") },
          {
            id: "status",
            header: "Status",
            card: "subtitle",
            cell: (r) => <Badge variant={TONE[r.status]}>{STOCKTAKE_STATUS_LABELS[r.status]}</Badge>,
          },
        ]}
      />
    </InventoryFrame>
  );
}
