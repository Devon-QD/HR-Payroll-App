"use client";

import { useState } from "react";
import { Archive, ArchiveRestore, Merge, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Input } from "@/components/ui/input";
import {
  addItemFit,
  deleteItem,
  removeItemFit,
  mergeItem,
  removeItemDocument,
  removeItemSupplier,
  removePackUnit,
  saveItemSupplier,
  savePackUnit,
  setItemArchived,
  uploadItemFile,
} from "@/src/modules/inventory/actions/manage-items";
import { ConfirmDeleteButton, FieldError, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { afterChecks } from "@/src/lib/use-keep-values-form-action";

export function ArchiveItemButton({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const [, formAction, pending] = useInventoryAction(setItemArchived);
  const confirmSubmit = useConfirmSubmit();
  return (
    <form
      onSubmit={afterChecks(confirmSubmit.handler(() => (archived ? null : { title: `Archive ${name}?`, description: "It leaves the stock list; its history stays.", confirmLabel: "Archive" })), formAction)}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="id" value={id} />
      {archived ? null : <input type="hidden" name="archive" value="on" />}
      <Button type="submit" variant="outline" disabled={pending}>
        {archived ? <ArchiveRestore data-icon="inline-start" /> : <Archive data-icon="inline-start" />}
        {archived ? "Restore" : "Archive"}
      </Button>
    </form>
  );
}

export function DeleteItemButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={deleteItem} fields={{ id }} label="Delete" deletesRecord confirmText={`Delete ${name} for good? This can't be undone.`} />;
}

export function MergeItemForm({ id, name, candidates }: { id: string; name: string; candidates: { id: string; label: string }[] }) {
  const [targetId, setTargetId] = useState("");
  const [state, formAction, pending] = useInventoryAction(mergeItem);
  const confirmSubmit = useConfirmSubmit();
  const target = candidates.find((c) => c.id === targetId);
  if (candidates.length === 0) return <p className="text-sm text-muted-foreground">No other item is counted the same way.</p>;
  return (
    <form
      className="space-y-2"
      data-testid="merge-item"
      onSubmit={afterChecks(confirmSubmit.handler(() => ({
        title: `Merge ${name} into ${target?.label ?? "the item to keep"}?`,
        description: `Its stock moves across in one correction, its suppliers move over, and ${name} is archived as "merged". Its history stays. This can't be undone.`,
        confirmLabel: "Merge",
        tone: "destructive",
      })), formAction)}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="id" value={id} />
      <label htmlFor="merge-target" className={labelClass}>
        Keep this item instead
      </label>
      <select id="merge-target" name="targetId" value={targetId} onChange={(e) => setTargetId(e.target.value)} className={selectClass} required>
        <option value="">Choose…</option>
        {candidates.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      <FieldError state={state} name="targetId" />
      <Button type="submit" variant="outline" disabled={pending || !targetId}>
        <Merge data-icon="inline-start" />
        {pending ? "Merging…" : "Merge into it"}
      </Button>
    </form>
  );
}

// ─── Pack sizes ─────────────────────────────────────────────────────────────

export function PackUnitForm({ itemId, units, baseUnitName }: { itemId: string; units: { id: string; name: string }[]; baseUnitName: string }) {
  const [state, formAction, pending] = useInventoryAction(savePackUnit);
  return (
    <form onSubmit={formAction} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      <div>
        <label className={labelClass} htmlFor={`pack-unit-${itemId}`}>
          Pack
        </label>
        <select id={`pack-unit-${itemId}`} name="unitId" required defaultValue="" className={selectClass}>
          <option value="" disabled>
            Choose…
          </option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor={`pack-factor-${itemId}`}>
          Holds
        </label>
        <Input id={`pack-factor-${itemId}`} name="factor" inputMode="decimal" required placeholder={baseUnitName.toLowerCase()} />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        Add
      </Button>
      <div className="col-span-3">
        <FieldError state={state} name="factor" />
        <FieldError state={state} name="unitId" />
      </div>
    </form>
  );
}

export function RemovePackButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={removePackUnit} fields={{ id }} label={`Remove ${name}`} confirmText={`Remove the ${name.toLowerCase()} pack size?`} iconOnly />;
}

// ─── Suppliers ──────────────────────────────────────────────────────────────

export function ItemSupplierForm({ itemId, suppliers }: { itemId: string; suppliers: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useInventoryAction(saveItemSupplier, () => setOpen(false));
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} disabled={suppliers.length === 0} title={suppliers.length === 0 ? "Add suppliers in Inventory settings first" : undefined}>
        Add a supplier
      </Button>
    );
  }
  return (
    <form onSubmit={formAction} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="itemId" value={itemId} />
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`isup-${itemId}`}>
          Supplier
        </label>
        <select id={`isup-${itemId}`} name="supplierId" required defaultValue="" className={selectClass}>
          <option value="" disabled>
            Choose…
          </option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <FieldError state={state} name="supplierId" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`isup-code-${itemId}`}>
          Their code
        </label>
        <Input id={`isup-code-${itemId}`} name="supplierCode" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`isup-price-${itemId}`}>
          Last price each
        </label>
        <Input id={`isup-price-${itemId}`} name="lastPrice" inputMode="decimal" />
        <FieldError state={state} name="lastPrice" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`isup-lead-${itemId}`}>
          Days to deliver
        </label>
        <Input id={`isup-lead-${itemId}`} name="leadTimeDays" inputMode="numeric" />
        <FieldError state={state} name="leadTimeDays" />
      </div>
      <label className="flex h-9 items-center gap-2 self-end text-sm">
        <input type="checkbox" name="isPreferred" defaultChecked /> Usual supplier
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          Save
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveItemSupplierButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={removeItemSupplier} fields={{ id }} label={`Remove ${name}`} confirmText={`Stop listing ${name} as a supplier of this item?`} iconOnly />;
}

// ─── Machines it fits ───────────────────────────────────────────────────────

type FitOptions = { assets: { id: string; label: string }[]; models: { manufacturer: string | null; modelName: string; label: string }[] };

export function ItemFitForm({ itemId, options }: { itemId: string; options: FitOptions }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"asset" | "model">("asset");
  const [model, setModel] = useState<string>("");
  const [state, formAction, pending] = useInventoryAction(addItemFit, () => setOpen(false));
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Add a machine
      </Button>
    );
  }
  const chosen = model && model !== "other" ? options.models[Number(model)] : null;
  return (
    <form onSubmit={formAction} className="space-y-2">
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="kind" value={kind} />
      <div className="flex flex-wrap gap-3 text-sm" role="radiogroup" aria-label="Fits">
        <label className="flex items-center gap-1.5">
          <input type="radio" name="fitKind" checked={kind === "asset"} onChange={() => setKind("asset")} />
          One asset
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="fitKind" checked={kind === "model"} onChange={() => setKind("model")} />
          Every asset of a model
        </label>
      </div>
      {kind === "asset" ? (
        <div>
          <label className={labelClass} htmlFor={`fit-asset-${itemId}`}>
            Asset
          </label>
          <select id={`fit-asset-${itemId}`} name="assetId" required defaultValue="" className={selectClass}>
            <option value="" disabled>
              Choose…
            </option>
            {options.assets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <FieldError state={state} name="assetId" />
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <label className={labelClass} htmlFor={`fit-model-${itemId}`}>
              Model
            </label>
            <select id={`fit-model-${itemId}`} value={model} onChange={(e) => setModel(e.target.value)} required className={selectClass}>
              <option value="" disabled>
                Choose…
              </option>
              {options.models.map((m, i) => (
                <option key={`${m.manufacturer}|${m.modelName}`} value={String(i)}>
                  {m.label}
                </option>
              ))}
              <option value="other">Another model…</option>
            </select>
          </div>
          {chosen ? (
            <>
              <input type="hidden" name="manufacturer" value={chosen.manufacturer ?? ""} />
              <input type="hidden" name="modelName" value={chosen.modelName} />
            </>
          ) : model === "other" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor={`fit-maker-${itemId}`}>
                  Manufacturer
                </label>
                <Input id={`fit-maker-${itemId}`} name="manufacturer" placeholder="e.g. HP" />
              </div>
              <div>
                <label className={labelClass} htmlFor={`fit-name-${itemId}`}>
                  Model
                </label>
                <Input id={`fit-name-${itemId}`} name="modelName" required placeholder="As written on the asset" />
              </div>
            </div>
          ) : null}
          <FieldError state={state} name="modelName" />
          <p className="text-xs text-muted-foreground">Assets added later with this model pick it up too.</p>
        </div>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function RemoveItemFitButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={removeItemFit} fields={{ id }} label={`Remove ${name}`} confirmText={`Stop listing this item as fitting ${name}?`} iconOnly />;
}

// ─── Files ──────────────────────────────────────────────────────────────────

export function ItemFileUpload({ itemId, photo = false }: { itemId: string; photo?: boolean }) {
  const [key, setKey] = useState(0);
  const [state, formAction, pending] = useInventoryAction(uploadItemFile, () => setKey((k) => k + 1));
  return (
    <form onSubmit={formAction} key={key} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="itemId" value={itemId} />
      {photo ? <input type="hidden" name="kind" value="PHOTO" /> : null}
      <div className="min-w-48 flex-1">
        <label className={labelClass} htmlFor={`file-${photo ? "photo" : "doc"}-${itemId}`}>
          {photo ? "Photo" : "Attach a document"}
        </label>
        <Input id={`file-${photo ? "photo" : "doc"}-${itemId}`} type="file" name="file" required accept={photo ? "image/jpeg,image/png,image/webp" : undefined} />
        <FieldError state={state} name="file" />
      </div>
      {photo ? null : (
        <div>
          <label className={labelClass} htmlFor={`file-kind-${itemId}`}>
            Kind
          </label>
          <select id={`file-kind-${itemId}`} name="kind" defaultValue="DATASHEET" className={selectClass}>
            <option value="DATASHEET">Datasheet</option>
            <option value="SAFETY">Safety data sheet</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
      )}
      <Button type="submit" variant="outline" disabled={pending}>
        <Upload data-icon="inline-start" />
        {pending ? "Uploading…" : "Upload"}
      </Button>
    </form>
  );
}

export function RemoveDocumentButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={removeItemDocument} fields={{ id }} label={`Remove ${name}`} confirmText={`Remove ${name}?`} iconOnly />;
}
