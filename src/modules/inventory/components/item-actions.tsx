"use client";

import { useState } from "react";
import { ArrowLeftRight, ListChecks, PackageCheck, PackageMinus, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { countItem } from "@/src/modules/inventory/actions/manage-stocktakes";
import { postMovement } from "@/src/modules/inventory/actions/post-movements";
import { FieldError, hintClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import type { ItemActionsData } from "@/src/modules/inventory/data/get-item-actions";
import type { InventoryFormState } from "@/src/modules/inventory/lib/form-types";
import { itemActions, recipientFields, type ItemActionKey } from "@/src/modules/inventory/lib/item-actions";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { VARIANCE_REASON_LABELS, VARIANCE_REASONS } from "@/src/modules/inventory/lib/stocktakes";

const ICONS: Record<ItemActionKey, LucideIcon> = { issue: PackageMinus, receive: PackageCheck, count: ListChecks, transfer: ArrowLeftRight };
const TITLE: Record<ItemActionKey, string> = { issue: "Give out", receive: "Add stock:", count: "Count", transfer: "Move" };
const SUBMIT: Record<ItemActionKey, string> = { issue: "Give out", receive: "Add to stock", count: "Save count", transfer: "Move" };
const field = "grid gap-1.5 text-sm font-medium";
const select = `${selectClass} font-normal`;

/** Give out, Add stock, Count and Move for one supply, each in its own window over the list. */
export function ItemActionButtons({ data, compact = false }: { data: ItemActionsData; /** In a page header, beside other buttons. */ compact?: boolean }) {
  const [open, setOpen] = useState<{ key: ItemActionKey; formKey: string } | null>(null);
  const offered = itemActions(data);
  if (offered.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", !compact && "w-full")} data-testid="item-actions">
      {offered.map(({ key, label }, index) => {
        const Icon = ICONS[key];
        return (
          <Button key={key} type="button" size={compact ? "default" : "sm"} variant={index === 0 ? "default" : "outline"} className={compact ? undefined : "min-h-9 flex-1 basis-36"} onClick={() => setOpen({ key, formKey: crypto.randomUUID() })}>
            <Icon aria-hidden />
            {label}
          </Button>
        );
      })}
      <Dialog open={open !== null} onOpenChange={(value) => { if (!value) setOpen(null); }}>
        {open ? (
          <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{`${TITLE[open.key]} ${data.name}`}</DialogTitle>
              <DialogDescription>{open.key === "receive" && data.onOrder ? "Some is on order. If this is that delivery, receive the order instead, so it stops showing as on its way." : `${quantityLabel(data.available, data.unit)} available now.`}</DialogDescription>
            </DialogHeader>
            {open.key === "count" ? <CountForm data={data} onClose={() => setOpen(null)} /> : <MoveForm key={open.formKey} kind={open.key} data={data} formKey={open.formKey} onClose={() => setOpen(null)} />}
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

/** Saves, says so, and stays on the list: the action's own page is for the full form. */
const stay = (action: (state: InventoryFormState, formData: FormData) => Promise<InventoryFormState>) => async (state: InventoryFormState, formData: FormData) => ({ ...(await action(state, formData)), redirectTo: undefined });

function Buttons({ pending, submit, onClose }: { pending: boolean; submit: string; onClose: () => void }) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancel</Button>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : submit}</Button>
    </DialogFooter>
  );
}

function MoveForm({ kind, data, formKey, onClose }: { kind: Exclude<ItemActionKey, "count">; data: ItemActionsData; formKey: string; onClose: () => void }) {
  const { unit, locations, recipients } = data;
  const taking = kind !== "receive";
  const holding = locations.filter((l) => l.available > 0);
  const main = locations.find((l) => l.isDefault) ?? locations[0]!;
  const [from, setFrom] = useState((holding.find((l) => l.isDefault) ?? holding[0] ?? main).id);
  const [to, setTo] = useState(kind === "receive" ? ([...locations].sort((a, b) => b.onHand - a.onHand).find((l) => l.onHand > 0) ?? main).id : "");
  const [unitId, setUnitId] = useState(unit.id);
  const batches = data.batches.filter((b) => b.locationId === from);
  const [batch, setBatch] = useState("");
  const batchId = batches.some((b) => b.id === batch) ? batch : (batches[0]?.id ?? "");
  const factor = data.packs.find((p) => p.id === unitId)?.factor ?? 1;
  const here = data.tracksBatches ? (batches.find((b) => b.id === batchId)?.available ?? 0) : (locations.find((l) => l.id === from)?.available ?? 0);

  const [state, onSubmit, pending] = useInventoryAction(
    stay(async (previous, formData) => {
      const value = (name: string) => String(formData.get(name) ?? "").trim();
      const line = { itemId: data.itemId, unitId, quantity: value("quantity"), ...(kind === "receive" ? { unitCost: value("unitCost") || null, batchNumber: value("batchNumber") || null, expiresOn: value("expiresOn") || null } : data.tracksBatches ? { batchId } : {}) };
      const form = new FormData();
      form.set("kind", kind);
      form.set("formKey", formKey);
      form.set("occurredOn", data.today);
      form.set("lines", JSON.stringify([line]));
      form.set("notes", value("notes"));
      if (taking) form.set("fromLocationId", from);
      if (kind !== "issue") form.set("toLocationId", to);
      if (kind === "issue") {
        const choice = value("for");
        const owner = [...(recipients?.machines ?? []).map((m) => ({ ...m, key: `ASSET:${m.id}` })), ...(recipients?.people ?? []).map((p) => ({ ...p, key: `EMPLOYEE:${p.id}` }))].find((c) => c.key === choice);
        const fields = recipientFields(choice, owner?.departmentId ?? null);
        if (!fields) return { status: "error", message: "Choose who it is for." };
        for (const [name, entry] of Object.entries(fields)) form.set(name, entry);
      }
      return postMovement(previous, form);
    }),
    onClose,
  );

  return (
    <form onSubmit={onSubmit} className="grid gap-3" data-testid={`item-window-${kind}`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>
          How many?
          <Input name="quantity" inputMode="decimal" required defaultValue={kind === "issue" ? "1" : ""} autoComplete="off" className="font-normal" />
        </label>
        {data.packs.length ? (
          <label className={field}>
            Counted in
            <select value={unitId} onChange={(event) => setUnitId(event.target.value)} className={select}>
              <option value={unit.id}>{unit.name}</option>
              {data.packs.map((pack) => <option key={pack.id} value={pack.id}>{`${pack.name} of ${pack.factor}`}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      {kind === "issue" && recipients ? (
        <label className={field}>
          Who is it for?
          <select name="for" required defaultValue="" className={select}>
            <option value="" disabled>Choose…</option>
            {recipients.machines.length ? <optgroup label="Machines it goes in">{recipients.machines.map((m) => <option key={m.id} value={`ASSET:${m.id}`}>{m.label}</option>)}</optgroup> : null}
            <optgroup label="People">{recipients.people.map((p) => <option key={p.id} value={`EMPLOYEE:${p.id}`}>{p.label}</option>)}</optgroup>
            {recipients.departments.length ? <optgroup label="Departments">{recipients.departments.map((d) => <option key={d.id} value={`DEPARTMENT:${d.id}`}>{d.label}</option>)}</optgroup> : null}
          </select>
        </label>
      ) : null}
      {taking && (kind === "transfer" || holding.length > 1) ? (
        <label className={field}>
          Where from?
          <select value={from} onChange={(event) => setFrom(event.target.value)} className={select}>
            {holding.map((l) => <option key={l.id} value={l.id}>{`${l.path} (${l.available})`}</option>)}
          </select>
        </label>
      ) : null}
      {kind !== "issue" ? (
        <label className={field}>
          Where is it going?
          <select value={to} required onChange={(event) => setTo(event.target.value)} className={select}>
            {kind === "transfer" ? <option value="" disabled>Choose a place</option> : null}
            {locations.filter((l) => kind === "receive" || l.id !== from).map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
          </select>
        </label>
      ) : null}
      {taking && data.tracksBatches ? (
        <label className={field}>
          Batch
          <select value={batchId} onChange={(event) => setBatch(event.target.value)} className={select}>
            {batches.map((b) => <option key={b.id} value={b.id}>{`${b.label} (${b.available})`}</option>)}
          </select>
        </label>
      ) : null}
      {kind === "receive" && (data.tracksBatches || data.showsCost) ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.tracksBatches ? <label className={field}>Batch or lot<Input name="batchNumber" required maxLength={60} autoComplete="off" className="font-normal" /></label> : null}
          {data.tracksBatches && data.tracksExpiry ? <label className={field}>Expires<Input name="expiresOn" type="date" required className="font-normal" /></label> : null}
          {data.showsCost ? <label className={field}>{`Cost of one ${(data.packs.find((p) => p.id === unitId)?.name ?? unit.name).toLowerCase()} (optional)`}<Input name="unitCost" inputMode="decimal" autoComplete="off" className="font-normal" /></label> : null}
        </div>
      ) : null}
      {taking ? <p className={hintClass}>{`${quantityLabel(here, unit)} available there${factor === 1 ? "" : `. One is ${quantityLabel(factor, unit)}`}.`}</p> : null}
      <label className={field}>Note (optional)<Input name="notes" maxLength={1000} autoComplete="off" className="font-normal" /></label>
      <FieldError state={state} name="lines" />
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <p className={hintClass}>
        {kind === "receive" && data.onOrder ? <Link href="/assets/attention?view=orders" className="text-primary underline-offset-4 hover:underline">Receive the order</Link> : <Link href={`/assets/inventory/${kind}?item=${encodeURIComponent(data.itemId)}`} className="text-primary underline-offset-4 hover:underline">{kind === "issue" ? "Several items, or for something else" : kind === "receive" ? "Several items, a supplier or papers" : "Several items"}</Link>}
      </p>
      <Buttons pending={pending} submit={SUBMIT[kind]} onClose={onClose} />
    </form>
  );
}

function CountForm({ data, onClose }: { data: ItemActionsData; onClose: () => void }) {
  const places = [...data.locations].sort((a, b) => b.onHand - a.onHand || Number(b.isDefault) - Number(a.isDefault));
  const [place, setPlace] = useState(places[0]!.id);
  const [left, setLeft] = useState("");
  const [state, onSubmit, pending] = useInventoryAction(stay(countItem), onClose);
  const seen = places.find((l) => l.id === place)!.onHand;
  const typed = left.trim() === "" ? null : Number(left.replace(/,/g, ""));
  const change = typed === null || !Number.isFinite(typed) ? 0 : typed - seen;
  return (
    <form onSubmit={onSubmit} className="grid gap-3" data-testid="item-window-count">
      <input type="hidden" name="itemId" value={data.itemId} />
      <input type="hidden" name="seen" value={Math.round(seen * 1000)} />
      {places.length > 1 ? (
        <label className={field}>
          Which place did you count?
          <select name="locationId" value={place} onChange={(event) => setPlace(event.target.value)} className={select}>
            {places.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
          </select>
        </label>
      ) : <input type="hidden" name="locationId" value={place} />}
      <label className={field}>
        How many are there?
        <Input name="left" inputMode="decimal" required autoComplete="off" value={left} onChange={(event) => setLeft(event.target.value)} className="font-normal" />
        <span className="text-xs font-normal text-muted-foreground">{`There should be ${quantityLabel(seen, data.unit)}.`}</span>
      </label>
      {change !== 0 && !data.selfServe ? (
        <label className={field}>
          {change < 0 ? `Why are there ${quantityLabel(-change, data.unit)} fewer?` : `Why are there ${quantityLabel(change, data.unit)} more?`}
          <select key={change < 0 ? "fewer" : "more"} name="reason" required defaultValue="" className={select}>
            <option value="" disabled>Choose…</option>
            {VARIANCE_REASONS.filter((r) => r === "MISCOUNT" || (change < 0 ? ["DAMAGED", "LOST", "UNRECORDED_ISSUE"].includes(r) : r === "UNRECORDED_RECEIPT")).map((r) => <option key={r} value={r}>{VARIANCE_REASON_LABELS[r]}</option>)}
          </select>
        </label>
      ) : null}
      {change < 0 && data.selfServe ? <p className={hintClass}>{`${quantityLabel(-change, data.unit)} will be recorded as used.`}</p> : null}
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <Buttons pending={pending} submit={SUBMIT.count} onClose={onClose} />
    </form>
  );
}
