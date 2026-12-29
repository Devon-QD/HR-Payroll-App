"use client";

import { useRef, useState } from "react";
import { ScanBarcode } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { saveQuickCountSheet } from "@/src/modules/inventory/actions/manage-stocktakes";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import type { QuickCountItem } from "@/src/modules/inventory/data/get-quick-count";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

const typed = (value: string | undefined): number | null => {
  const v = (value ?? "").replace(/,/g, "").trim();
  const n = Number(v);
  return v && Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
};

/** Type what is left of each thing and save. Anything left blank is not counted. */
export function QuickCountForm({ locationId, items }: { locationId: string; items: QuickCountItem[] }) {
  const [left, setLeft] = useState<Record<string, string>>({});
  const [state, formAction, pending] = useInventoryAction(saveQuickCountSheet, () => setLeft({}));
  const [scan, setScan] = useState("");
  const [missed, setMissed] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const filled = items.filter((item) => (left[item.id] ?? "").trim() !== "");
  const entries = JSON.stringify(filled.map((item) => ({ itemId: item.id, seen: item.onHand, left: left[item.id] })));

  function find() {
    const q = scan.trim().toLowerCase();
    if (!q) return;
    const hit = items.find((i) => i.barcodes.some((b) => b.toLowerCase() === q)) ?? items.find((i) => i.name.toLowerCase().includes(q));
    setMissed(hit ? null : scan.trim());
    if (!hit) return;
    setScan("");
    const box = inputs.current.get(hit.id);
    box?.scrollIntoView({ block: "center" });
    box?.focus();
  }

  return (
    <form onSubmit={formAction} className="space-y-3" data-testid="quick-count">
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="entries" value={entries} />
      {items.length > 8 ? (
        <div className="relative">
          <ScanBarcode className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden />
          <Input
            value={scan}
            onChange={(e) => setScan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              find();
            }}
            className="pl-9"
            aria-label="Find an item"
            placeholder="Scan or type an item, then Enter"
          />
          {missed ? <p className="mt-1 text-sm text-warning-ink" role="status">{`Nothing here matches "${missed}".`}</p> : null}
        </div>
      ) : null}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {items.map((item) => {
          const value = typed(left[item.id]);
          const change = value === null ? null : value - item.onHand;
          return (
            <li key={item.id} className="flex items-center gap-3 px-3 py-2.5" data-testid="quick-count-item">
              <label htmlFor={`left-${item.id}`} className="min-w-0 flex-1">
                <span className="block font-medium break-words">{item.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {`Was ${quantityLabel(item.onHand / 1000, item.unit)}`}
                  {item.countedOn ? ` · counted ${formatDisplayDate(item.countedOn)}` : ""}
                </span>
              </label>
              <span className="w-20 shrink-0 text-right text-xs font-medium tabular-nums text-muted-foreground" aria-live="polite">
                {change === null ? "" : change === 0 ? "No change" : change < 0 ? `${-change / 1000} used` : `${change / 1000} more`}
              </span>
              <Input
                id={`left-${item.id}`}
                ref={(el) => {
                  if (el) inputs.current.set(item.id, el);
                  else inputs.current.delete(item.id);
                }}
                value={left[item.id] ?? ""}
                onChange={(e) => setLeft((cur) => ({ ...cur, [item.id]: e.target.value }))}
                inputMode="decimal"
                autoComplete="off"
                placeholder="Left"
                className="h-11 w-20 shrink-0 text-right sm:h-9"
              />
            </li>
          );
        })}
      </ul>
      {state.status === "error" ? <p className="text-sm text-destructive" role="alert">{state.message}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || filled.length === 0}>
          {pending ? "Saving…" : filled.length ? `Save ${filled.length} item${filled.length === 1 ? "" : "s"}` : "Save"}
        </Button>
        <span className="text-sm text-muted-foreground">Leave blank what you did not count. Type 0 if there is none.</span>
      </div>
    </form>
  );
}
