"use client";

import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { createOrders, type OrderFormState } from "@/src/modules/consumables/actions/manage-orders";
import { ColourDot, CoverBadge, formatMoney, StockStatusBadge } from "@/src/modules/consumables/components/consumables-ui";
import type { ReorderData } from "@/src/modules/consumables/data/get-orders";
import type { StockStatus } from "@/src/modules/consumables/lib/consumable-rules";
import { orderTotal } from "@/src/modules/consumables/lib/order-rules";

type Row = {
  key: string;
  itemId: string;
  itemName: string;
  colour: string | null;
  unit: string;
  locationId: string;
  storeName: string;
  onHand: number;
  onOrder: number;
  status: string | null;
  coverDays: number | null;
  levelsNote: string | null;
  quantity: string;
  supplierId: string;
  unitPrice: string;
  ticked: boolean;
  added: boolean;
};

const initial: OrderFormState = { status: "idle", message: "" };
const cell = "h-8 rounded-md border border-input bg-card px-2 text-sm";

/** The reorder list: tick lines, adjust amounts and suppliers, and turn them into orders (one per supplier and store). */
export function ReorderBuilder({ data, autoApproveUpTo }: { data: ReorderData; autoApproveUpTo: number }) {
  const router = useRouter();
  const priceFor = (itemId: string, supplierId: string, fallback: number | null) => {
    const p = data.prices[itemId]?.[supplierId];
    const value = p ?? fallback;
    return value === null || value === undefined ? "" : value.toFixed(2);
  };
  const [rows, setRows] = useState<Row[]>(() =>
    data.lines.map((l) => ({
      key: l.key,
      itemId: l.itemId,
      itemName: l.itemName,
      colour: l.colour,
      unit: l.unit,
      locationId: l.locationId,
      storeName: l.storeName,
      onHand: l.onHand,
      onOrder: l.onOrder,
      status: l.status,
      coverDays: l.coverDays,
      levelsNote: `reorder at ${l.reorderPoint}${l.max ? ` · max ${l.max}` : ""}${l.unitsPerPurchase > 1 ? ` · packs of ${l.unitsPerPurchase}` : ""}`,
      quantity: String(l.suggestedQty),
      supplierId: l.supplierId ?? "",
      unitPrice: priceFor(l.itemId, l.supplierId ?? "", l.unitPrice),
      ticked: true,
      added: false,
    })),
  );
  const [note, setNote] = useState("");
  const [addStore, setAddStore] = useState(data.stores.find((s) => s.isDefault)?.locationId ?? data.stores[0]?.locationId ?? "");

  const [, formAction, pending] = useActionState(async (prev: OrderFormState, formData: FormData) => {
    const result = await createOrders(prev, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      router.push(result.orderIds?.length === 1 ? `/assets/consumables/orders/${result.orderIds[0]}` : "/assets/consumables/reorder?tab=orders");
    }
    return result;
  }, initial);

  const set = (key: string, patch: Partial<Row>) => setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const ticked = rows.filter((r) => r.ticked);
  const groups = useMemo(() => {
    const map = new Map<string, { supplierId: string; storeName: string; rows: Row[] }>();
    for (const r of ticked) {
      const key = `${r.supplierId}|${r.locationId}`;
      const g = map.get(key) ?? { supplierId: r.supplierId, storeName: r.storeName, rows: [] };
      g.rows.push(r);
      map.set(key, g);
    }
    return [...map.values()];
  }, [ticked]);
  const supplierName = (id: string) => data.suppliers.find((s) => s.id === id)?.name ?? "No supplier chosen";
  const missingSupplier = ticked.some((r) => !r.supplierId);
  const badQty = ticked.some((r) => !/^\d+$/.test(r.quantity) || Number(r.quantity) <= 0);
  const payload = ticked.map((r) => ({
    itemId: r.itemId,
    locationId: r.locationId,
    supplierId: r.supplierId,
    quantity: r.quantity,
    unitPrice: r.unitPrice.trim() === "" ? null : r.unitPrice,
  }));

  const addItem = (itemId: string) => {
    const item = data.others.find((o) => o.id === itemId);
    const store = data.stores.find((s) => s.locationId === addStore);
    if (!item || !store) return;
    const key = `${item.id}:${store.locationId}`;
    if (rows.some((r) => r.key === key)) {
      set(key, { ticked: true });
      return;
    }
    setRows((current) => [
      ...current,
      {
        key,
        itemId: item.id,
        itemName: item.name,
        colour: item.colour,
        unit: item.unit,
        locationId: store.locationId,
        storeName: store.name,
        onHand: item.onHand[store.locationId] ?? 0,
        onOrder: 0,
        status: null,
        coverDays: null,
        levelsNote: "added by hand",
        quantity: "1",
        supplierId: item.supplierId ?? "",
        unitPrice: priceFor(item.id, item.supplierId ?? "", item.unitPrice),
        ticked: true,
        added: true,
      },
    ]);
  };

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="lines" value={JSON.stringify(payload)} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Tick every line"
                  checked={rows.length > 0 && rows.every((r) => r.ticked)}
                  onChange={(e) => setRows((c) => c.map((r) => ({ ...r, ticked: e.target.checked })))}
                />
              </th>
              <th className="px-3 py-2 text-left font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">On hand</th>
              <th className="px-3 py-2 text-left font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Order</th>
              <th className="px-3 py-2 text-left font-medium">Supplier</th>
              <th className="px-3 py-2 text-right font-medium">Price each</th>
              <th className="px-3 py-2 text-right font-medium">Line</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">
                  Nothing needs ordering. Everything is above its reorder point (or has no levels set). Add an item below to order it anyway.
                </td>
              </tr>
            ) : null}
            {rows.map((r) => {
              const qty = Number(r.quantity) || 0;
              const price = Number(r.unitPrice) || 0;
              return (
                <tr key={r.key} className={cn("border-b border-border last:border-0", !r.ticked && "opacity-55")}>
                  <td className="px-3 py-2 text-center">
                    <input type="checkbox" aria-label={`Order ${r.itemName} for ${r.storeName}`} checked={r.ticked} onChange={(e) => set(r.key, { ticked: e.target.checked })} />
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <ColourDot colour={r.colour} />
                      {r.itemName}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {r.storeName}
                      {r.levelsNote ? ` · ${r.levelsNote}` : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.onHand}
                    {r.onOrder ? <span className="block text-xs text-info">+{r.onOrder} coming</span> : null}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {r.status ? <StockStatusBadge status={r.status as StockStatus} /> : <Badge variant="outline">Extra</Badge>}
                      {r.coverDays !== null ? <CoverBadge days={r.coverDays} /> : null}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input
                      aria-label={`How many ${r.itemName}`}
                      inputMode="numeric"
                      className={cn(cell, "w-16 text-right tabular-nums")}
                      value={r.quantity}
                      onChange={(e) => set(r.key, { quantity: e.target.value.replace(/\D/g, "") })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      aria-label={`Supplier for ${r.itemName}`}
                      className={cn(cell, "w-44", r.ticked && !r.supplierId && "border-destructive")}
                      value={r.supplierId}
                      onChange={(e) =>
                        set(r.key, {
                          supplierId: e.target.value,
                          unitPrice: priceFor(r.itemId, e.target.value, r.unitPrice === "" ? null : Number(r.unitPrice)),
                        })
                      }
                    >
                      <option value="">Choose…</option>
                      {data.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input
                      aria-label={`Price of ${r.itemName}`}
                      inputMode="decimal"
                      className={cn(cell, "w-24 text-right tabular-nums")}
                      value={r.unitPrice}
                      placeholder="0.00"
                      onChange={(e) => set(r.key, { unitPrice: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(qty * price)}</td>
                  <td className="px-1">
                    {r.added ? (
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${r.itemName}`} onClick={() => setRows((c) => c.filter((x) => x.key !== r.key))}>
                        <Trash2 />
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {data.others.length && data.stores.length ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Order something else:</span>
          {data.stores.length > 1 ? (
            <select aria-label="For store" className={cell} value={addStore} onChange={(e) => setAddStore(e.target.value)}>
              {data.stores.map((s) => (
                <option key={s.locationId} value={s.locationId}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : null}
          <select aria-label="Add an item" className={cn(cell, "min-w-56")} value="" onChange={(e) => addItem(e.target.value)}>
            <option value="">Add an item…</option>
            {data.others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {groups.length ? (
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-medium text-heading">
            This makes {groups.length} order{groups.length === 1 ? "" : "s"}
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {groups.map((g) => {
              const total = orderTotal(g.rows.map((r) => ({ quantity: Number(r.quantity) || 0, unitPrice: r.unitPrice === "" ? null : Number(r.unitPrice) || 0 })));
              const auto = autoApproveUpTo > 0 && total <= autoApproveUpTo;
              return (
                <li key={`${g.supplierId}|${g.storeName}`} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className={cn(!g.supplierId && "text-destructive")}>{supplierName(g.supplierId)}</span>
                    <span className="text-muted-foreground"> · to {g.storeName} · {g.rows.length} line{g.rows.length === 1 ? "" : "s"}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatMoney(total)}</span>
                    <Badge variant={auto ? "success" : "warning"}>{auto ? "Approved automatically" : "Needs a second person"}</Badge>
                  </span>
                </li>
              );
            })}
          </ul>
          <Textarea name="note" rows={2} className="mt-3" placeholder="Note for the approver or supplier (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3 flex items-center justify-end gap-3">
            {missingSupplier ? <span className="text-xs text-destructive">Choose a supplier for every ticked line.</span> : null}
            <Button type="submit" disabled={pending || missingSupplier || badQty}>
              <ShoppingCart data-icon="inline-start" />
              {pending ? "Creating…" : groups.length === 1 ? "Create order" : `Create ${groups.length} orders`}
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}

