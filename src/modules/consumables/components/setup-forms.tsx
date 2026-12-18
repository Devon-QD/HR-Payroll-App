"use client";

import { useActionState, useState } from "react";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  addFit,
  addStarterCategories,
  addStore,
  removeFit,
  removeItemSupplier,
  removeStore,
  saveCategory,
  saveConsumablesSettings,
  saveItemSupplier,
  saveStockLevels,
  saveSupplier,
  setDefaultStore,
  type ConsumablesFormState,
} from "@/src/modules/consumables/actions/manage-consumables";
import { ColourDot } from "@/src/modules/consumables/components/consumables-ui";
import { suggestLevels } from "@/src/modules/consumables/lib/consumable-rules";
import type { ConsumablesSettings } from "@/src/modules/consumables/lib/consumables-settings";

export const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";
export const labelClass = "mb-1 block text-[0.8125rem] font-medium text-foreground";
const hintClass = "mt-1 text-xs text-muted-foreground";

const initial: ConsumablesFormState = { status: "idle", message: "" };

/** Runs a consumables action and toasts its own result (forms may vanish on success). */
export function useConsumablesAction(
  action: (state: ConsumablesFormState, formData: FormData) => Promise<ConsumablesFormState>,
  onSuccess?: () => void,
) {
  return useActionState(async (previous: ConsumablesFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success" && result.message) {
      toast.success(result.message);
      onSuccess?.();
    }
    return result;
  }, initial);
}

function FieldError({ state, name }: { state: ConsumablesFormState; name: string }) {
  const message = state.fieldErrors?.[name];
  return message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null;
}

export function StarterCategoriesButton() {
  const [, formAction, pending] = useConsumablesAction(addStarterCategories);
  return (
    <form action={formAction}>
      <Button type="submit" variant="outline" disabled={pending}>
        <Sparkles data-icon="inline-start" />
        {pending ? "Adding…" : "Add the usual categories"}
      </Button>
    </form>
  );
}

// ─── Categories ──────────────────────────────────────────────────────────────

export type CategoryRow = { id: string; name: string; hasColour: boolean; hasYield: boolean; isActive: boolean; itemCount: number };

export function CategoryForm({ category, onDone }: { category?: CategoryRow; onDone?: () => void }) {
  const [state, formAction, pending] = useConsumablesAction(saveCategory, onDone);
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] sm:items-end" key={category?.id ?? "new"}>
      {category ? <input type="hidden" name="id" value={category.id} /> : null}
      <div>
        <label className={labelClass} htmlFor={`cat-name-${category?.id ?? "new"}`}>
          {category ? "Name" : "New category"}
        </label>
        <Input id={`cat-name-${category?.id ?? "new"}`} name="name" defaultValue={category?.name} placeholder="e.g. Toner & ink" required />
        <FieldError state={state} name="name" />
      </div>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="hasColour" defaultChecked={category?.hasColour} /> Has colours
      </label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="hasYield" defaultChecked={category?.hasYield} /> Has page yield
      </label>
      {category ? (
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={category.isActive} /> In use
        </label>
      ) : (
        <span className="hidden sm:block" />
      )}
      <Button type="submit" variant={category ? "outline" : "default"} disabled={pending}>
        {pending ? "Saving…" : category ? "Save" : "Add"}
      </Button>
    </form>
  );
}

// ─── Suppliers ───────────────────────────────────────────────────────────────

export type SupplierRow = {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  leadTimeDays: number | null;
  notes: string | null;
  isActive: boolean;
};

export function SupplierForm({ supplier, onDone }: { supplier?: SupplierRow; onDone?: () => void }) {
  const [state, formAction, pending] = useConsumablesAction(saveSupplier, onDone);
  const id = supplier?.id ?? "new";
  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      {supplier ? <input type="hidden" name="id" value={supplier.id} /> : null}
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`sup-name-${id}`}>
          Name
        </label>
        <Input id={`sup-name-${id}`} name="name" defaultValue={supplier?.name} required placeholder="e.g. Office Depot TT" />
        <FieldError state={state} name="name" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`sup-contact-${id}`}>
          Contact person
        </label>
        <Input id={`sup-contact-${id}`} name="contactName" defaultValue={supplier?.contactName ?? ""} />
      </div>
      <div>
        <label className={labelClass} htmlFor={`sup-phone-${id}`}>
          Phone
        </label>
        <Input id={`sup-phone-${id}`} name="phone" defaultValue={supplier?.phone ?? ""} />
      </div>
      <div>
        <label className={labelClass} htmlFor={`sup-email-${id}`}>
          Email
        </label>
        <Input id={`sup-email-${id}`} name="email" type="email" defaultValue={supplier?.email ?? ""} />
        <FieldError state={state} name="email" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`sup-web-${id}`}>
          Website
        </label>
        <Input id={`sup-web-${id}`} name="website" defaultValue={supplier?.website ?? ""} />
      </div>
      <div>
        <label className={labelClass} htmlFor={`sup-lead-${id}`}>
          Usual delivery time (days)
        </label>
        <Input id={`sup-lead-${id}`} name="leadTimeDays" inputMode="numeric" defaultValue={supplier?.leadTimeDays ?? ""} placeholder="e.g. 7" />
        <p className={hintClass}>Used to suggest when to reorder.</p>
        <FieldError state={state} name="leadTimeDays" />
      </div>
      {supplier ? (
        <label className="flex items-center gap-2 self-center text-sm">
          <input type="checkbox" name="isActive" defaultChecked={supplier.isActive} /> Still buy from them
        </label>
      ) : null}
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`sup-notes-${id}`}>
          Notes
        </label>
        <Textarea id={`sup-notes-${id}`} name="notes" rows={2} defaultValue={supplier?.notes ?? ""} placeholder="Account number, ordering hours…" />
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        {onDone ? (
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : supplier ? "Save supplier" : "Add supplier"}
        </Button>
      </div>
    </form>
  );
}

// ─── Stores ──────────────────────────────────────────────────────────────────

export function AddStoreForm({ locations }: { locations: { id: string; label: string }[] }) {
  const [, formAction, pending] = useConsumablesAction(addStore);
  if (locations.length === 0) {
    return <p className="text-sm text-muted-foreground">Every location already holds supplies. Add locations under Assets → Locations.</p>;
  }
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="min-w-64 flex-1">
        <label className={labelClass} htmlFor="store-location">
          Add a place that holds supplies
        </label>
        <select id="store-location" name="locationId" className={selectClass} defaultValue="" required>
          <option value="">Choose a location…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add store"}
      </Button>
    </form>
  );
}

export function StoreRowActions({ locationId, isDefault }: { locationId: string; isDefault: boolean }) {
  const [, defaultAction, defaultPending] = useConsumablesAction(setDefaultStore);
  const [, removeAction, removePending] = useConsumablesAction(removeStore);
  return (
    <div className="flex justify-end gap-2">
      {isDefault ? null : (
        <form action={defaultAction}>
          <input type="hidden" name="locationId" value={locationId} />
          <Button type="submit" size="sm" variant="outline" disabled={defaultPending}>
            Make main store
          </Button>
        </form>
      )}
      <form action={removeAction}>
        <input type="hidden" name="locationId" value={locationId} />
        <Button type="submit" size="sm" variant="ghost" disabled={removePending}>
          Stop using
        </Button>
      </form>
    </div>
  );
}

// ─── Stock levels ────────────────────────────────────────────────────────────

export type LevelsRow = {
  id: string;
  name: string;
  unit: string;
  colour: string | null;
  vendorSupplied: boolean;
  categoryName: string;
  onHand: number;
  used90: number;
  leadTimeDays: number | null;
  level: {
    lowLevel: number;
    reorderPoint: number;
    maxLevel: number;
    reorderMode: string;
    reorderQty: number | null;
    alertsOn: boolean;
    shelf: string | null;
  } | null;
};

type Draft = { low: string; reorder: string; max: string; mode: string; qty: string; alerts: boolean; shelf: string };

const toDraft = (row: LevelsRow): Draft => ({
  low: row.level ? String(row.level.lowLevel) : "",
  reorder: row.level ? String(row.level.reorderPoint) : "",
  max: row.level ? String(row.level.maxLevel) : "",
  mode: row.level?.reorderMode ?? "UP_TO_MAX",
  qty: row.level?.reorderQty ? String(row.level.reorderQty) : "",
  alerts: row.level?.alertsOn ?? true,
  shelf: row.level?.shelf ?? "",
});

/** Low / reorder point / maximum / reorder amount for every item in one store, edited together. */
export function LevelsEditor({ locationId, rows, defaultLeadTime = 7 }: { locationId: string; rows: LevelsRow[]; defaultLeadTime?: number }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(rows.map((r) => [r.id, toDraft(r)])));
  const [, formAction, pending] = useConsumablesAction(saveStockLevels);
  const changed = rows.filter((r) => JSON.stringify(toDraft(r)) !== JSON.stringify(drafts[r.id])).length;
  const set = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const suggestable = rows.filter((r) => suggestLevels(r.used90, 90, r.leadTimeDays ?? defaultLeadTime));
  const applySuggestions = () => {
    setDrafts((d) => {
      const next = { ...d };
      for (const r of suggestable) {
        const s = suggestLevels(r.used90, 90, r.leadTimeDays ?? defaultLeadTime)!;
        next[r.id] = { ...next[r.id], low: String(s.lowLevel), reorder: String(s.reorderPoint), max: String(s.maxLevel) };
      }
      return next;
    });
    toast.info(`Suggested levels filled in for ${suggestable.length} item${suggestable.length === 1 ? "" : "s"}. Check them, then save.`);
  };
  const num = "h-8 w-16 rounded-md border border-input bg-card px-2 text-right text-sm tabular-nums";

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="items" value={rows.map((r) => r.id).join(",")} />
      {suggestable.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint px-3 py-2 text-sm">
          <span>
            Suggest levels from the last 90 days of use and each supplier&apos;s delivery time ({suggestable.length} item{suggestable.length === 1 ? "" : "s"} have enough use).
          </span>
          <Button type="button" size="sm" variant="outline" onClick={applySuggestions}>
            <Sparkles data-icon="inline-start" />
            Fill in suggestions
          </Button>
        </div>
      ) : null}
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">On hand</th>
              <th className="px-3 py-2 text-right font-medium">Low</th>
              <th className="px-3 py-2 text-right font-medium">Reorder at</th>
              <th className="px-3 py-2 text-right font-medium">Maximum</th>
              <th className="px-3 py-2 text-left font-medium">Order</th>
              <th className="px-3 py-2 text-right font-medium">Used / 90 days</th>
              <th className="px-3 py-2 text-left font-medium">Shelf</th>
              <th className="px-3 py-2 text-center font-medium">Alert</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const d = drafts[row.id];
              const dirty = JSON.stringify(toDraft(row)) !== JSON.stringify(d);
              return (
                <tr key={row.id} className={cn("border-b border-border last:border-0", dirty && "bg-tint/60")}>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <ColourDot colour={row.colour} />
                      {row.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {row.categoryName}
                      {row.vendorSupplied ? " · vendor supplied, never reordered" : ""}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.onHand}</td>
                  <td className="px-3 py-2 text-right">
                    <input aria-label={`Low level for ${row.name}`} name={`low.${row.id}`} inputMode="numeric" className={num} value={d.low} onChange={(e) => set(row.id, { low: e.target.value })} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input aria-label={`Reorder point for ${row.name}`} name={`reorder.${row.id}`} inputMode="numeric" className={num} value={d.reorder} onChange={(e) => set(row.id, { reorder: e.target.value })} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input aria-label={`Maximum for ${row.name}`} name={`max.${row.id}`} inputMode="numeric" className={num} value={d.max} onChange={(e) => set(row.id, { max: e.target.value })} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <select aria-label={`How to reorder ${row.name}`} name={`mode.${row.id}`} className="h-8 rounded-md border border-input bg-card px-2 text-sm" value={d.mode} onChange={(e) => set(row.id, { mode: e.target.value })}>
                        <option value="UP_TO_MAX">Up to max</option>
                        <option value="FIXED">Fixed amount</option>
                      </select>
                      {d.mode === "FIXED" ? (
                        <input aria-label={`Fixed amount for ${row.name}`} name={`qty.${row.id}`} inputMode="numeric" className={num} value={d.qty} onChange={(e) => set(row.id, { qty: e.target.value })} />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{row.used90}</td>
                  <td className="px-3 py-2">
                    <input aria-label={`Shelf for ${row.name}`} name={`shelf.${row.id}`} className="h-8 w-20 rounded-md border border-input bg-card px-2 text-sm" value={d.shelf} onChange={(e) => set(row.id, { shelf: e.target.value })} placeholder="B2" />
                  </td>
                  <td className="px-3 py-2 text-center">
                    <input type="checkbox" aria-label={`Alert when ${row.name} is low`} name={`alerts.${row.id}`} checked={d.alerts} onChange={(e) => set(row.id, { alerts: e.target.checked })} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={cn("sticky bottom-3 flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm", changed ? "bg-heading text-background shadow-overlay" : "bg-transparent")}>
        <span className="flex-1">{changed ? `${changed} unsaved change${changed === 1 ? "" : "s"}` : "Change any level, then save."}</span>
        {changed ? (
          <Button type="button" size="sm" variant="ghost" className="text-background hover:text-heading" onClick={() => setDrafts(Object.fromEntries(rows.map((r) => [r.id, toDraft(r)])))}>
            Discard
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={pending || changed === 0}>
          {pending ? "Saving…" : "Save levels"}
        </Button>
      </div>
    </form>
  );
}

// ─── Settings ────────────────────────────────────────────────────────────────

export function ConsumablesSettingsForm({ settings }: { settings: ConsumablesSettings }) {
  const [state, formAction, pending] = useConsumablesAction(saveConsumablesSettings);
  return (
    <form action={formAction} className="grid gap-5">
      <fieldset className="grid gap-2">
        <legend className={labelClass}>Low-stock alerts</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="notifyLowStock" defaultChecked={settings.notifyLowStock} /> Tell people who manage supplies (bell) when a store reaches an item&apos;s low level or runs out
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="emailLowStock" defaultChecked={settings.emailLowStock} /> Email them too
        </label>
        <p className={hintClass}>They also see low stock on Home under Needs you, and as a count beside Consumables in the menu. Each item and store can switch its alert off on the Stock levels page.</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="set-approve">
            Orders approved automatically up to (TT$)
          </label>
          <Input id="set-approve" name="autoApproveUpTo" inputMode="decimal" defaultValue={settings.autoApproveUpTo} />
          <p className={hintClass}>0 = every order needs a second person to approve it.</p>
          <FieldError state={state} name="autoApproveUpTo" />
        </div>
        <div>
          <label className={labelClass} htmlFor="set-early">
            Early swap below (% of rated pages)
          </label>
          <Input id="set-early" name="earlySwapPercent" inputMode="numeric" defaultValue={settings.earlySwapPercent} />
          <p className={hintClass}>A cartridge taken out before printing this share of its rated pages is flagged.</p>
          <FieldError state={state} name="earlySwapPercent" />
        </div>
        <div>
          <label className={labelClass} htmlFor="set-expiry">
            Warn about expiry (days ahead)
          </label>
          <Input id="set-expiry" name="expiryWarningDays" inputMode="numeric" defaultValue={settings.expiryWarningDays} />
          <FieldError state={state} name="expiryWarningDays" />
        </div>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

// ─── What fits what (item page) ──────────────────────────────────────────────

export function AddFitForm({
  itemId,
  models,
  machines,
}: {
  itemId: string;
  models: { manufacturer: string | null; modelName: string; count: number }[];
  machines: { id: string; label: string }[];
}) {
  const [mode, setMode] = useState<"model" | "machine">("model");
  const [picked, setPicked] = useState("");
  const [, formAction, pending] = useConsumablesAction(addFit, () => setPicked(""));
  const chosen = models.find((m) => `${m.manufacturer ?? ""}|${m.modelName}` === picked);
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="itemId" value={itemId} />
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={mode === "model"} onChange={() => setMode("model")} /> Every machine of a model
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={mode === "machine"} onChange={() => setMode("machine")} /> One machine
        </label>
      </div>
      {mode === "model" ? (
        <>
          {models.length ? (
            <select aria-label="Model from the register" className={selectClass} value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Pick a model from the register, or type one below…</option>
              {models.map((m) => (
                <option key={`${m.manufacturer}|${m.modelName}`} value={`${m.manufacturer ?? ""}|${m.modelName}`}>
                  {[m.manufacturer, m.modelName].filter(Boolean).join(" ")} ({m.count})
                </option>
              ))}
            </select>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            <Input name="manufacturer" aria-label="Make" placeholder="Make, e.g. HP" key={`m-${picked}`} defaultValue={chosen?.manufacturer ?? ""} />
            <Input name="modelName" aria-label="Model" placeholder="Model, e.g. Color LaserJet M479" key={`n-${picked}`} defaultValue={chosen?.modelName ?? ""} />
          </div>
          <p className={hintClass}>Any printer of this model added to the register later picks it up too.</p>
        </>
      ) : (
        <select aria-label="Machine" name="assetId" className={selectClass} defaultValue="" required>
          <option value="">Choose a machine…</option>
          {machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      )}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Linking…" : "Link"}
      </Button>
    </form>
  );
}

export function RemoveFitButton({ id, label }: { id: string; label: string }) {
  const [, formAction, pending] = useConsumablesAction(removeFit);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="xs" variant="ghost" disabled={pending} aria-label={`Unlink ${label}`}>
        Unlink
      </Button>
    </form>
  );
}

// ─── Suppliers of an item ────────────────────────────────────────────────────

export function ItemSupplierForm({ itemId, suppliers }: { itemId: string; suppliers: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useConsumablesAction(saveItemSupplier);
  if (suppliers.length === 0) {
    return <p className="text-sm text-muted-foreground">Add suppliers in Setup → Suppliers first.</p>;
  }
  return (
    <form action={formAction} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_auto_auto] sm:items-end">
      <input type="hidden" name="itemId" value={itemId} />
      <div>
        <label className={labelClass} htmlFor={`is-sup-${itemId}`}>
          Supplier
        </label>
        <select id={`is-sup-${itemId}`} name="supplierId" className={selectClass} defaultValue="" required>
          <option value="">Choose…</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor={`is-price-${itemId}`}>
          Price (TT$)
        </label>
        <Input id={`is-price-${itemId}`} name="price" inputMode="decimal" />
        <FieldError state={state} name="price" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`is-part-${itemId}`}>
          Their part no.
        </label>
        <Input id={`is-part-${itemId}`} name="supplierPartNumber" />
      </div>
      <label className="flex h-9 items-center gap-1.5 text-sm">
        <input type="checkbox" name="isPreferred" /> Main
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function RemoveItemSupplierButton({ id, name }: { id: string; name: string }) {
  const [, formAction, pending] = useConsumablesAction(removeItemSupplier);
  return (
    <form action={formAction}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="xs" variant="ghost" disabled={pending} aria-label={`Remove ${name}`}>
        Remove
      </Button>
    </form>
  );
}
