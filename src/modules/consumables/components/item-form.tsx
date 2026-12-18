"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { saveItem } from "@/src/modules/consumables/actions/manage-consumables";
import { labelClass, selectClass, useConsumablesAction } from "@/src/modules/consumables/components/setup-forms";
import { COLOURS, COLOUR_LABELS, COMMON_UNITS } from "@/src/modules/consumables/lib/consumable-rules";

const hintClass = "mt-1 text-xs text-muted-foreground";

export type ItemFormValues = {
  id: string;
  name: string;
  categoryId: string;
  partNumber: string | null;
  barcode: string | null;
  unit: string;
  purchaseUnit: string | null;
  unitsPerPurchase: number;
  colour: string | null;
  ratedYield: number | null;
  tracksExpiry: boolean;
  vendorSupplied: boolean;
  standardCost: number | null;
  notes: string | null;
  isActive: boolean;
};

export function ItemForm({
  item,
  categories,
  suppliers,
  stores,
  models,
  cancelHref,
}: {
  item?: ItemFormValues;
  categories: { id: string; name: string; hasColour: boolean; hasYield: boolean }[];
  suppliers: { id: string; name: string }[];
  stores: { locationId: string; name: string; isDefault: boolean }[];
  models: { manufacturer: string | null; modelName: string; count: number }[];
  cancelHref: string;
}) {
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? categories[0]?.id ?? "");
  const [model, setModel] = useState("");
  const category = categories.find((c) => c.id === categoryId);
  const [state, formAction, pending] = useConsumablesAction(saveItem);
  const err = (name: string) => (state.fieldErrors?.[name] ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors[name]}</p> : null);
  const chosenModel = models.find((m) => `${m.manufacturer ?? ""}|${m.modelName}` === model);
  const mainStore = stores.find((s) => s.isDefault) ?? stores[0];

  if (categories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Add a category first: <Link href="/assets/consumables/setup" className="text-primary underline">Setup → Categories</Link>.
      </p>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      {item ? <input type="hidden" name="id" value={item.id} /> : null}
      <CalmCard title="The item">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="item-name">
              Name
            </label>
            <Input id="item-name" name="name" defaultValue={item?.name} required placeholder="e.g. HP 415A Black toner" />
            {err("name")}
          </div>
          <div>
            <label className={labelClass} htmlFor="item-category">
              Category
            </label>
            <select id="item-category" name="categoryId" className={selectClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {err("categoryId")}
          </div>
          {category?.hasColour ? (
            <div>
              <label className={labelClass} htmlFor="item-colour">
                Colour
              </label>
              <select id="item-colour" name="colour" className={selectClass} defaultValue={item?.colour ?? ""}>
                <option value="">None</option>
                {COLOURS.map((c) => (
                  <option key={c} value={c}>
                    {COLOUR_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="hidden sm:block" />
          )}
          <div>
            <label className={labelClass} htmlFor="item-part">
              Part number
            </label>
            <Input id="item-part" name="partNumber" defaultValue={item?.partNumber ?? ""} placeholder="e.g. W2030A" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-barcode">
              Barcode
            </label>
            <Input id="item-barcode" name="barcode" defaultValue={item?.barcode ?? ""} placeholder="Scan the box" />
            <p className={hintClass}>Lets you scan it when issuing and receiving.</p>
          </div>
          {category?.hasYield ? (
            <div>
              <label className={labelClass} htmlFor="item-yield">
                Rated pages
              </label>
              <Input id="item-yield" name="ratedYield" inputMode="numeric" defaultValue={item?.ratedYield ?? ""} placeholder="e.g. 2400" />
              <p className={hintClass}>From the box. Flags cartridges swapped too early.</p>
              {err("ratedYield")}
            </div>
          ) : null}
        </div>
      </CalmCard>

      <CalmCard title="Counting and buying">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={labelClass} htmlFor="item-unit">
              Counted in
            </label>
            <Input id="item-unit" name="unit" list="consumable-units" defaultValue={item?.unit ?? "each"} />
            <datalist id="consumable-units">
              {COMMON_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelClass} htmlFor="item-pack">
              Bought in <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input id="item-pack" name="purchaseUnit" list="consumable-units" defaultValue={item?.purchaseUnit ?? ""} placeholder="e.g. box" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-per-pack">
              How many in one
            </label>
            <Input id="item-per-pack" name="unitsPerPurchase" inputMode="numeric" defaultValue={item?.unitsPerPurchase ?? 1} />
            <p className={hintClass}>Orders round up to whole packs.</p>
            {err("unitsPerPurchase")}
          </div>
          <div>
            <label className={labelClass} htmlFor="item-cost">
              Cost each (TT$) <span className="font-normal text-muted-foreground">(until a delivery is priced)</span>
            </label>
            <Input id="item-cost" name="standardCost" inputMode="decimal" defaultValue={item?.standardCost ?? ""} />
            {err("standardCost")}
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2 sm:self-end">
            <input type="checkbox" name="tracksExpiry" defaultChecked={item?.tracksExpiry} /> Has an expiry date (record it when receiving)
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-3">
            <input type="checkbox" name="vendorSupplied" defaultChecked={item?.vendorSupplied} className="mt-0.5" />
            <span>
              Supplied by the vendor under a lease or service contract
              <span className="block text-xs text-muted-foreground">Use is still tracked, but it never goes on the reorder list or counts toward spend.</span>
            </span>
          </label>
        </div>
      </CalmCard>

      {item ? null : (
        <CalmCard title="Get it ready" meta={<span className="text-xs text-muted-foreground">all optional, change later</span>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="item-supplier">
                Main supplier
              </label>
              <select id="item-supplier" name="supplierId" className={selectClass} defaultValue="">
                <option value="">None yet</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="item-price">
                Their price (TT$)
              </label>
              <Input id="item-price" name="price" inputMode="decimal" />
              {err("price")}
            </div>
            {mainStore ? (
              <div className="sm:col-span-2">
                <input type="hidden" name="storeId" value={mainStore.locationId} />
                <p className={labelClass}>Levels in {mainStore.name}</p>
                <div className="grid grid-cols-3 gap-2">
                  <Input name="lowLevel" inputMode="numeric" aria-label="Low level" placeholder="Low" />
                  <Input name="reorderPoint" inputMode="numeric" aria-label="Reorder point" placeholder="Reorder at" />
                  <Input name="maxLevel" inputMode="numeric" aria-label="Maximum" placeholder="Maximum" />
                </div>
                <p className={hintClass}>Low warns you; at the reorder point it goes on the reorder list; orders fill up to the maximum.</p>
                {err("maxLevel")}
              </div>
            ) : null}
            {category?.hasColour || category?.hasYield ? (
              <div className="sm:col-span-2">
                <p className={labelClass}>Printer model it fits</p>
                {models.length ? (
                  <select aria-label="Model from the register" className={`${selectClass} mb-2`} value={model} onChange={(e) => setModel(e.target.value)}>
                    <option value="">Pick a model from the register, or type one…</option>
                    {models.map((m) => (
                      <option key={`${m.manufacturer}|${m.modelName}`} value={`${m.manufacturer ?? ""}|${m.modelName}`}>
                        {[m.manufacturer, m.modelName].filter(Boolean).join(" ")} ({m.count})
                      </option>
                    ))}
                  </select>
                ) : null}
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input name="fitManufacturer" aria-label="Make" placeholder="Make, e.g. HP" key={`fm-${model}`} defaultValue={chosenModel?.manufacturer ?? ""} />
                  <Input name="fitModel" aria-label="Model" placeholder="Model, e.g. Color LaserJet M479" key={`fn-${model}`} defaultValue={chosenModel?.modelName ?? ""} />
                </div>
                <p className={hintClass}>Every machine of this model will show this item when you issue to it. Add more models on the item page.</p>
              </div>
            ) : null}
          </div>
        </CalmCard>
      )}

      <CalmCard title="Notes">
        <Textarea name="notes" rows={3} defaultValue={item?.notes ?? ""} placeholder="Anything the next person should know" />
        {item ? (
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" name="isActive" defaultChecked={item.isActive} /> Still stocked (switch off to hide it everywhere without losing its history)
          </label>
        ) : null}
      </CalmCard>

      <div className="flex justify-end gap-2">
        <Button variant="outline" nativeButton={false} render={<Link href={cancelHref} />}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : item ? "Save item" : "Add item"}
        </Button>
      </div>
    </form>
  );
}
