"use client";

import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { createItem, updateItem } from "@/src/modules/inventory/actions/manage-items";
import { FieldError, hintClass, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

type Option = { id: string; label: string };
export type ItemFormOptionsProps = {
  categories: Option[];
  units: { id: string; name: string; code: string; allowsFraction: boolean }[];
  suppliers: { id: string; name: string }[];
  locations: { id: string; label: string; isDefault: boolean }[];
  departments: { id: string; name: string }[];
  fields: { id: string; key: string; label: string; fieldType: string; required: boolean; options: string[]; unit: string | null; categoryId: string | null }[];
  /** Each category with its parents, so fields for a parent category show on its subcategories. */
  categoryChains: Record<string, string[]>;
};

export type ItemFormValues = {
  id: string;
  name: string;
  sku: string;
  categoryId: string;
  baseUnitId: string;
  brand: string | null;
  model: string | null;
  description: string | null;
  barcode: string | null;
  responsibleDepartmentId: string | null;
  tracksBatches: boolean;
  tracksExpiry: boolean;
  notes: string | null;
  attributes: Record<string, unknown>;
  hasMovements: boolean;
};

/**
 * Register or edit an item. Standard shows what most items need; "More
 * details" opens the rest. On a new item, levels, a pack size, a supplier
 * and the stock already on the shelf can be entered in the same step.
 */
export function ItemForm({
  options,
  item,
  canSetLevels,
  canReceive,
  formKey,
  start,
}: {
  options: ItemFormOptionsProps;
  item?: ItemFormValues;
  canSetLevels: boolean;
  canReceive: boolean;
  formKey: string;
  /** What was typed or picked on Add. */
  start?: { name: string; categoryId: string };
}) {
  const editing = Boolean(item);
  const [state, formAction, pending] = useInventoryAction(editing ? updateItem : createItem, undefined, !editing);
  const [advanced, setAdvanced] = useState(Boolean(item && (item.barcode || item.description || item.responsibleDepartmentId || item.tracksBatches || item.notes)));
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? start?.categoryId ?? "");
  const [unitId, setUnitId] = useState(item?.baseUnitId ?? options.units.find((u) => u.code === "EA")?.id ?? "");
  const unit = options.units.find((u) => u.id === unitId);
  const fields = useMemo(() => {
    const chain = options.categoryChains[categoryId] ?? [];
    return options.fields.filter((f) => !f.categoryId || chain.includes(f.categoryId));
  }, [options.fields, options.categoryChains, categoryId]);
  const defaultLocation = options.locations.find((l) => l.isDefault)?.id ?? options.locations[0]?.id ?? "";

  const missing = [
    options.categories.length === 0 ? "categories" : null,
    options.units.length === 0 ? "units" : null,
  ].filter(Boolean);
  if (missing.length) {
    return (
      <CalmCard title="Set up first">
        <p className="text-sm text-muted-foreground">
          Items need {missing.join(" and ")}.{" "}
          <Link href={missing[0] === "units" ? "/assets/inventory/settings/units" : "/assets/inventory/settings"} className="text-primary underline">
            Add the usual ones in Inventory settings
          </Link>{" "}
          (one click), then come back.
        </p>
      </CalmCard>
    );
  }

  return (
    <form onSubmit={formAction} className="space-y-4">
      <UnsavedFormGuard state={state} />
      {item ? <input type="hidden" name="id" value={item.id} /> : <input type="hidden" name="formKey" value={formKey} />}

      <CalmCard title="The item">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="item-name">
              Name
            </label>
            <Input id="item-name" name="name" defaultValue={item?.name ?? start?.name} required placeholder="e.g. HP 58A black toner" autoFocus={!editing} />
            <FieldError state={state} name="name" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-category">
              Category
            </label>
            <select id="item-category" name="categoryId" required className={selectClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="" disabled>
                Choose…
              </option>
              {options.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <FieldError state={state} name="categoryId" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-unit">
              Counted in
            </label>
            <select
              id="item-unit"
              name="baseUnitId"
              required
              className={selectClass}
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
              disabled={item?.hasMovements}
            >
              <option value="" disabled>
                Choose…
              </option>
              {options.units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            {item?.hasMovements ? <input type="hidden" name="baseUnitId" value={unitId} /> : null}
            <p className={hintClass}>{item?.hasMovements ? "Fixed once stock has been recorded." : "The smallest unit you hand out. Boxes and packs are added below."}</p>
            <FieldError state={state} name="baseUnitId" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-brand">
              Brand
            </label>
            <Input id="item-brand" name="brand" defaultValue={item?.brand ?? ""} placeholder="e.g. HP" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-model">
              Model or part number
            </label>
            <Input id="item-model" name="model" defaultValue={item?.model ?? ""} placeholder="e.g. CF258A" />
          </div>
          <div>
            <label className={labelClass} htmlFor="item-sku">
              Item code
            </label>
            <Input id="item-sku" name="sku" defaultValue={item?.sku ?? ""} placeholder="Given for you if blank" />
            <FieldError state={state} name="sku" />
          </div>
        </div>

        {fields.length ? (
          <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            {fields.map((f) => (
              <CustomField key={f.id} field={f} value={item?.attributes[f.key]} error={state.fieldErrors?.[`attr_${f.key}`]} />
            ))}
          </div>
        ) : null}

        <button type="button" className="mt-4 text-sm font-medium text-primary hover:underline" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced}>
          {advanced ? "Fewer details" : "More details (barcode, description, batches, department…)"}
        </button>
        {advanced ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="item-barcode">
                Barcode
              </label>
              <Input id="item-barcode" name="barcode" defaultValue={item?.barcode ?? ""} placeholder="Scan or type" />
              <FieldError state={state} name="barcode" />
            </div>
            <div>
              <label className={labelClass} htmlFor="item-dept">
                Department that looks after it
              </label>
              <select id="item-dept" name="responsibleDepartmentId" defaultValue={item?.responsibleDepartmentId ?? ""} className={selectClass}>
                <option value="">None</option>
                {options.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="item-description">
                Description
              </label>
              <Textarea id="item-description" name="description" defaultValue={item?.description ?? ""} rows={2} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="tracksBatches" defaultChecked={item?.tracksBatches} disabled={item?.hasMovements} /> Track batch or lot numbers
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="tracksExpiry" defaultChecked={item?.tracksExpiry} /> Has expiry dates
            </label>
            {item?.hasMovements && item.tracksBatches ? <input type="hidden" name="tracksBatches" value="on" /> : null}
            <FieldError state={state} name="tracksBatches" />
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="item-notes">
                Notes
              </label>
              <Textarea id="item-notes" name="notes" defaultValue={item?.notes ?? ""} rows={2} />
            </div>
          </div>
        ) : (
          <>
            {/* Keep advanced values when the section is closed. */}
            {item?.barcode ? <input type="hidden" name="barcode" value={item.barcode} /> : null}
            {item?.responsibleDepartmentId ? <input type="hidden" name="responsibleDepartmentId" value={item.responsibleDepartmentId} /> : null}
            {item?.description ? <input type="hidden" name="description" value={item.description} /> : null}
            {item?.tracksBatches ? <input type="hidden" name="tracksBatches" value="on" /> : null}
            {item?.tracksExpiry ? <input type="hidden" name="tracksExpiry" value="on" /> : null}
            {item?.notes ? <input type="hidden" name="notes" value={item.notes} /> : null}
          </>
        )}
      </CalmCard>

      {editing ? null : (
        <>
          {canSetLevels ? (
            <CalmCard title="Stock levels" meta={<span className="text-xs text-muted-foreground">optional</span>}>
              <p className="mb-3 text-sm text-muted-foreground">When to warn you. Leave blank to use the category or organisation defaults.</p>
              <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {(
                  [
                    ["earlyWarnAt", "Early warning at"],
                    ["reorderAt", "Reorder at"],
                    ["criticalAt", "Critical at"],
                    ["maxLevel", "Maximum"],
                    ["reorderQuantity", "Usual order"],
                  ] as const
                ).map(([name, label]) => (
                  <div key={name}>
                    <label className={labelClass} htmlFor={`new-${name}`}>
                      {label}
                    </label>
                    <Input id={`new-${name}`} name={name} inputMode="decimal" />
                  </div>
                ))}
              </div>
              <FieldError state={state} name="reorderAt" />
            </CalmCard>
          ) : null}

          <CalmCard title="Packs and supplier" meta={<span className="text-xs text-muted-foreground">optional</span>}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="new-pack">
                  Also comes in
                </label>
                <div className="flex gap-2">
                  <select id="new-pack" name="packUnitId" defaultValue="" className={selectClass}>
                    <option value="">No pack size</option>
                    {options.units
                      .filter((u) => u.id !== unitId)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                  </select>
                  <Input name="packFactor" inputMode="decimal" placeholder="holds…" aria-label="How many it holds" className="w-28" />
                </div>
                <p className={hintClass}>e.g. Box holds 12 {unit ? unit.name.toLowerCase() : ""}. Receive in boxes; it&apos;s counted for you.</p>
                <FieldError state={state} name="packFactor" />
                <FieldError state={state} name="packUnitId" />
              </div>
              <div>
                <label className={labelClass} htmlFor="new-supplier">
                  Usual supplier
                </label>
                <div className="flex gap-2">
                  <select id="new-supplier" name="supplierId" defaultValue="" className={selectClass}>
                    <option value="">None yet</option>
                    {options.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <Input name="supplierCode" placeholder="their code" aria-label="Supplier's code for it" className="w-32" />
                </div>
                {options.suppliers.length === 0 ? (
                  <p className={hintClass}>
                    <Link href="/assets/inventory/settings/suppliers" className="text-primary underline">
                      Add suppliers
                    </Link>{" "}
                    in settings.
                  </p>
                ) : null}
              </div>
            </div>
          </CalmCard>

          {canReceive ? (
            <CalmCard title="Stock you already have" meta={<span className="text-xs text-muted-foreground">optional</span>}>
              {options.locations.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No place holds stock yet.{" "}
                  <Link href="/assets/inventory/settings/stock-locations" className="text-primary underline">
                    Choose your store room
                  </Link>{" "}
                  first, or add the item now and receive stock later.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className={labelClass} htmlFor="open-qty">
                      Quantity on the shelf
                    </label>
                    <Input id="open-qty" name="openingQuantity" inputMode="decimal" placeholder={unit ? `in ${unit.name.toLowerCase()}` : ""} />
                    <FieldError state={state} name="openingQuantity" />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="open-loc">
                      Where
                    </label>
                    <select id="open-loc" name="openingLocationId" defaultValue={defaultLocation} className={selectClass}>
                      {options.locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <FieldError state={state} name="openingLocationId" />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="open-cost">
                      Cost each (TTD)
                    </label>
                    <Input id="open-cost" name="openingUnitCost" inputMode="decimal" placeholder="optional" />
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-3">Recorded as opening stock, so the item starts with the right balance and a clear history.</p>
                </div>
              )}
            </CalmCard>
          ) : null}
        </>
      )}

      {state.status === "error" && !state.fieldErrors ? <p className="text-sm text-destructive">{state.message}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add item"}
        </Button>
        <Button variant="ghost" nativeButton={false} render={<Link href={item ? `/assets/inventory/items/${item.id}` : "/assets?part=supplies"} />}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CustomField({ field, value, error }: { field: ItemFormOptionsProps["fields"][number]; value: unknown; error?: string }) {
  const id = `attr-${field.key}`;
  const name = `attr_${field.key}`;
  const label = (
    <label className={labelClass} htmlFor={id}>
      {field.label}
      {field.unit ? <span className="font-normal text-muted-foreground"> ({field.unit})</span> : null}
      {field.required ? null : <span className="font-normal text-muted-foreground"> · optional</span>}
    </label>
  );
  let input;
  if (field.fieldType === "BOOLEAN") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" id={id} name={name} defaultChecked={value === true} /> {field.label}
      </label>
    );
  } else if (field.fieldType === "SELECT") {
    input = (
      <select id={id} name={name} defaultValue={typeof value === "string" ? value : ""} className={selectClass} required={field.required}>
        <option value="">—</option>
        {field.options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  } else {
    input = (
      <Input
        id={id}
        name={name}
        type={field.fieldType === "DATE" ? "date" : "text"}
        inputMode={field.fieldType === "NUMBER" ? "decimal" : undefined}
        defaultValue={value === null || value === undefined ? "" : String(value)}
        required={field.required}
      />
    );
  }
  return (
    <div>
      {label}
      {input}
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
