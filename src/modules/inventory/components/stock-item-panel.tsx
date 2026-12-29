import { Pencil, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { ActivityTimeline, PanelActions, PanelCallout, PanelFigure, PanelPhoto, PanelSection } from "@/src/components/record/panel-parts";
import { LevelBar, movementDay, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { OnOrderNote } from "@/src/modules/inventory/components/on-order-note";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";
import type { getItemDetail } from "@/src/modules/inventory/data/get-inventory";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { quantityLabel, type StockStatus } from "@/src/modules/inventory/lib/levels";

/** One supply beside the list: how much is left, where, what happened to it, and what to do next. */
export function StockItemPanel({ detail, closeHref, access }: { detail: NonNullable<Awaited<ReturnType<typeof getItemDetail>>>; closeHref: string; access: InventoryAccess }) {
  const { item, levels } = detail;
  const unit = { name: item.baseUnit.name, plural: item.baseUnit.plural };
  const active = item.status === "ACTIVE";
  const canEdit = access.can("inventory.items.manage") && active;
  return (
    <CalmCard
      title={
        <span className="min-w-0">
          <span className="block truncate text-lg">{item.name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{[item.sku, item.categoryPath].join(" · ")}</span>
        </span>
      }
      meta={
        <span className="flex items-center gap-1.5">
          <StockStatusBadge status={detail.status} />
          <Link href={closeHref} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </Link>
        </span>
      }
    >
      <div className="space-y-4" data-testid="inventory-inspection">
        {item.photoFileId ? <PanelPhoto src={`/assets/inventory/items/${item.id}/files/${item.photoFileId}`} alt={`Photo of ${item.name}`} /> : null}

        <div className="space-y-2">
          <PanelFigure value={detail.available.toLocaleString("en-TT", { maximumFractionDigits: 3 })} label={`${(detail.available === 1 ? unit.name : (unit.plural ?? unit.name)).toLowerCase()} available`} />
          <LevelBar available={detail.available} levels={levels} status={detail.status} className="h-2.5" />
          <p className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>{levels?.reorderAt !== null && levels?.reorderAt !== undefined ? `Reorder at ${levels.reorderAt}` : levels ? "No reorder point" : "No levels set"}</span>
            {levels?.maxLevel !== null && levels?.maxLevel !== undefined ? <span>Max {levels.maxLevel}</span> : null}
          </p>
          {detail.reserved ? <p className="text-xs text-muted-foreground">{quantityLabel(detail.onHand, unit)} on hand, {detail.reserved} reserved for requests.</p> : null}
        </div>

        <LevelCallout available={detail.available} status={detail.status} reorderAt={levels?.reorderAt ?? null} suggested={detail.suggested} unit={unit} />
        <OnOrderNote onOrder={detail.onOrder} unit={unit} />
        <OrderWhy advice={detail.advice} />

        <PanelSection title={detail.stock.length > 1 ? "Storage locations" : "Storage location"}>
          {detail.stock.length === 0 ? (
            <p className="text-sm text-muted-foreground">None in stock.</p>
          ) : detail.stock.length === 1 ? (
            <p className="text-sm font-medium">{detail.stock[0].path}</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {detail.stock.map((s) => (
                <li key={s.locationId} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate" title={s.path}>
                    {s.path}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">{s.onHand}</span>
                </li>
              ))}
            </ul>
          )}
        </PanelSection>

        <PanelSection title="Recent movement">
          <ActivityTimeline
            empty="No movements yet."
            entries={detail.movements.slice(0, 4).map((m) => ({
              id: m.id,
              href: `/assets/inventory/movements/${m.transactionId}`,
              title: (
                <>
                  {m.label} {m.quantity.toLocaleString("en-TT", { maximumFractionDigits: 3 })}
                  {m.toWhom ? <span className="font-normal text-muted-foreground"> · {m.toWhom}</span> : null}
                </>
              ),
              meta: `${movementDay(m.occurredAt)} · ${m.number}`,
              tone: m.sign > 0 ? "in" : m.sign < 0 ? "out" : "neutral",
            }))}
          />
          {detail.movements.length > 4 ? (
            <Link href={`/assets/inventory/movements?item=${item.id}`} className="mt-2 inline-block text-xs text-primary hover:underline">
              All movements
            </Link>
          ) : null}
        </PanelSection>

        <PanelActions>
          {active ? <MovementButtons access={access} itemId={item.id} categoryId={item.categoryId} kinds={["issue", "receive"]} /> : null}
          <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}`} />}>
            Open item
          </Button>
          {canEdit ? (
            <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}/edit`} />} className="!flex-none">
              <Pencil />
            </Button>
          ) : null}
        </PanelActions>
      </div>
    </CalmCard>
  );
}

/** Says why stock needs attention, and how much to order. */
function LevelCallout({ available, status, reorderAt, suggested, unit }: { available: number; status: StockStatus; reorderAt: number | null; suggested: number | null; unit: { name: string; plural: string | null } }) {
  const order = suggested ? ` · order about ${quantityLabel(suggested, unit)}` : "";
  if (status === "out") return <PanelCallout tone="danger">Out of stock{order}</PanelCallout>;
  if ((status === "critical" || status === "reorder") && reorderAt !== null) {
    const below = reorderAt - available;
    return (
      <PanelCallout tone={status === "critical" ? "danger" : "warning"}>
        {below > 0 ? `${below.toLocaleString("en-TT", { maximumFractionDigits: 3 })} below the reorder point` : "At the reorder point"}
        {order}
      </PanelCallout>
    );
  }
  // No reorder point typed: its use says it is running out.
  if (status === "reorder") return <PanelCallout tone="warning">Running low for how fast it is used{order}</PanelCallout>;
  if (status === "early") return <PanelCallout tone="info">Getting low; reorder soon.</PanelCallout>;
  if (status === "over") return <PanelCallout tone="info">More than the maximum is in stock.</PanelCallout>;
  return null;
}
