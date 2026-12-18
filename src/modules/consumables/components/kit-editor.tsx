"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { saveBudgets, saveKit } from "@/src/modules/consumables/actions/manage-consumables";
import { ColourDot, formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import { labelClass, selectClass, useConsumablesAction } from "@/src/modules/consumables/components/setup-forms";

export type KitRow = {
  id: string;
  name: string;
  description: string | null;
  forNewStarters: boolean;
  isActive: boolean;
  lines: { itemId: string; quantity: number }[];
};

type ItemOption = { id: string; name: string; colour: string | null; unit: string };

/** Add or edit a kit in a drawer: name, who it is for, and its items. */
export function KitDrawer({ kit, items }: { kit?: KitRow; items: ItemOption[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      title={kit ? `Edit ${kit.name}` : "Add a kit"}
      description="Supplies issued together in one go."
      trigger={
        kit ? (
          <Button size="xs" variant="ghost" aria-label={`Edit ${kit.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus data-icon="inline-start" />
            Add kit
          </Button>
        )
      }
    >
      {open ? <KitForm kit={kit} items={items} onDone={() => setOpen(false)} /> : null}
    </Drawer>
  );
}

function KitForm({ kit, items, onDone }: { kit?: KitRow; items: ItemOption[]; onDone: () => void }) {
  const [lines, setLines] = useState(kit?.lines ?? []);
  const [state, formAction, pending] = useConsumablesAction(saveKit, onDone);
  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <form action={formAction} className="space-y-4">
      {kit ? <input type="hidden" name="id" value={kit.id} /> : null}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div>
        <label className={labelClass} htmlFor="kit-name">
          Name
        </label>
        <Input id="kit-name" name="name" defaultValue={kit?.name} required placeholder="e.g. New starter desk pack" />
        {state.fieldErrors?.name ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.name}</p> : null}
      </div>
      <div>
        <label className={labelClass} htmlFor="kit-description">
          What it is for <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input id="kit-description" name="description" defaultValue={kit?.description ?? ""} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="forNewStarters" defaultChecked={kit?.forNewStarters} className="mt-0.5" />
        <span>
          Give to new starters
          <span className="block text-xs text-muted-foreground">Shows on a new person&apos;s joining list until it is issued to them.</span>
        </span>
      </label>
      {kit ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={kit.isActive} /> In use
        </label>
      ) : null}
      <div className="space-y-2">
        <p className={labelClass}>Items</p>
        {lines.map((line) => {
          const item = byId.get(line.itemId);
          return (
            <div key={line.itemId} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <ColourDot colour={item?.colour} />
              <span className="min-w-0 flex-1 truncate">{item?.name ?? "Removed item"}</span>
              <input
                aria-label={`How many ${item?.name ?? "items"}`}
                inputMode="numeric"
                className="h-8 w-16 rounded-md border border-input bg-card px-2 text-right tabular-nums"
                value={line.quantity}
                onChange={(e) => {
                  const quantity = Number(e.target.value.replace(/\D/g, "")) || 1;
                  setLines((c) => c.map((l) => (l.itemId === line.itemId ? { ...l, quantity } : l)));
                }}
              />
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${item?.name ?? "item"}`} onClick={() => setLines((c) => c.filter((l) => l.itemId !== line.itemId))}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <select
          aria-label="Add an item"
          className={selectClass}
          value=""
          onChange={(e) => {
            const id = e.target.value;
            if (id && !lines.some((l) => l.itemId === id)) setLines((c) => [...c, { itemId: id, quantity: 1 }]);
          }}
        >
          <option value="">Add an item…</option>
          {items
            .filter((i) => !lines.some((l) => l.itemId === i.id))
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
        </select>
      </div>
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || lines.length === 0}>
          {pending ? "Saving…" : kit ? "Save kit" : "Add kit"}
        </Button>
      </div>
    </form>
  );
}

/** Yearly budget per department, with this year's spend beside it. */
export function BudgetsForm({
  year,
  rows,
}: {
  year: number;
  rows: { id: string; name: string; budget: number | null; spent: number }[];
}) {
  const [, formAction, pending] = useConsumablesAction(saveBudgets);
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left font-medium">Department</th>
              <th className="px-3 py-2 text-right font-medium">Budget (TT$)</th>
              <th className="px-3 py-2 text-right font-medium">Spent in {year}</th>
              <th className="w-48 px-3 py-2 text-left font-medium">Used</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const share = r.budget ? r.spent / r.budget : null;
              return (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-2">{r.name}</td>
                  <td className="px-3 py-2 text-right">
                    <input
                      name={`budget.${r.id}`}
                      aria-label={`${year} budget for ${r.name}`}
                      inputMode="decimal"
                      defaultValue={r.budget ?? ""}
                      placeholder="None"
                      className="h-8 w-28 rounded-md border border-input bg-card px-2 text-right tabular-nums"
                    />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney(r.spent)}</td>
                  <td className="px-3 py-2">
                    {share === null ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <div
                            className={share > 1 ? "h-full rounded-full bg-destructive" : share > 0.85 ? "h-full rounded-full bg-warning" : "h-full rounded-full bg-success"}
                            style={{ width: `${Math.min(100, share * 100)}%` }}
                          />
                        </div>
                        <span className="w-10 text-right text-xs tabular-nums">{Math.round(share * 100)}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : `Save ${year} budgets`}
        </Button>
      </div>
    </form>
  );
}
