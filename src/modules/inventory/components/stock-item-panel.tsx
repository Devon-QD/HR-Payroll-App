import { Package } from "lucide-react";

import { ItemPanel } from "@/src/components/record/item-panel";
import { PanelCallout, PanelPhoto } from "@/src/components/record/panel-parts";
import { LevelBar, money, movementDay, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { ItemActionButtons } from "@/src/modules/inventory/components/item-actions";
import { OnOrderNote } from "@/src/modules/inventory/components/on-order-note";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import type { ItemDetail } from "@/src/modules/inventory/data/get-inventory";
import type { ItemActionsData } from "@/src/modules/inventory/data/get-item-actions";
import { quantityLabel, type StockStatus } from "@/src/modules/inventory/lib/levels";

const LISTED = 5;

/** One supply beside the list: how much is left, where, what to do next, and what happened to it. */
export function StockItemPanel({ detail, actions, closeHref, access }: { detail: ItemDetail; actions: ItemActionsData; closeHref: string; access: InventoryAccess }) {
  const { item, levels, stock } = detail;
  const unit = { name: item.baseUnit.name, plural: item.baseUnit.plural };
  return (
    <ItemPanel
      testId="inventory-inspection"
      label={`Supply ${item.sku}`}
      icon={<Package className="size-6" />}
      title={item.name}
      code={item.sku}
      badges={<StockStatusBadge status={detail.status} />}
      closeHref={closeHref}
      photo={item.photoFileId ? <PanelPhoto src={`/assets/inventory/items/${item.id}/files/${item.photoFileId}`} alt={`Photo of ${item.name}`} /> : null}
      facts={[
        { label: "Left", value: `${quantityLabel(detail.available, unit)}` },
        { label: "Where it is", value: stock.length === 0 ? "None in stock" : stock.length === 1 ? stock[0]!.path : `${stock.length} places` },
        { label: "Reorder at", value: levels?.reorderAt != null ? quantityLabel(levels.reorderAt, unit) : "Not set" },
        { label: "How it is given", value: actions.selfServe ? "Staff take it" : "Record who" },
      ]}
      actions={<ItemActionButtons data={actions} />}
      notices={
        <>
          <LevelBar available={detail.available} levels={levels} status={detail.status} className="h-2.5" />
          <LevelCallout available={detail.available} status={detail.status} reorderAt={levels?.reorderAt ?? null} suggested={detail.suggested} unit={unit} />
          <OnOrderNote onOrder={detail.onOrder} unit={unit} />
          <OrderWhy advice={detail.advice} />
          {stock.length > 1 ? (
            <ul className="space-y-1.5 text-sm" aria-label="Where it is">
              {stock.map((place) => (
                <li key={place.locationId} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words">{place.path}</span>
                  <span className="shrink-0 font-medium tabular-nums">{place.onHand}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      }
      history={detail.movements.slice(0, LISTED).map((m) => ({
        id: m.id,
        href: `/assets/inventory/movements/${m.transactionId}`,
        title: `${m.label} ${quantityLabel(m.quantity, unit)}${m.toWhom ? ` · ${m.toWhom}` : ""}`,
        meta: `${movementDay(m.occurredAt)} · ${m.number}`,
        tone: m.sign > 0 ? "in" : m.sign < 0 ? "out" : "neutral",
      }))}
      historyHref={detail.movements.length > LISTED ? `/assets/activity?view=supplies&item=${item.id}` : null}
      details={[
        { label: "Register", value: item.categoryPath },
        ...(detail.reserved ? [{ label: "Reserved", value: `${quantityLabel(detail.reserved, unit)} for requests` }] : []),
        ...(levels?.maxLevel != null ? [{ label: "Most to keep", value: quantityLabel(levels.maxLevel, unit) }] : []),
        ...(actions.showsCost ? [{ label: "Last cost", value: detail.lastCost === null ? "Not recorded" : `${money(detail.lastCost)} each` }] : []),
      ]}
      recordHref={`/assets/inventory/items/${item.id}`}
      editHref={access.can("inventory.items.manage") && item.status === "ACTIVE" ? `/assets/inventory/items/${item.id}/edit` : null}
    />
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
