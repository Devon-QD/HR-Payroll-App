"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useState } from "react";
import { Sparkles, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  RowDeleteMenu,
  useDeleteRunner,
  type DeleteRequest,
} from "@/src/components/app/collection/delete-menu-item";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addStarterSetup,
  addStockLocation,
  deleteCategory,
  deleteFieldDefinition,
  deleteSupplier,
  deleteUnit,
  removeStockLocation,
  saveCategory,
  saveFieldDefinition,
  saveLevels,
  saveSupplier,
  saveUnit,
  setDefaultStockLocation,
} from "@/src/modules/inventory/actions/manage-settings";
import { fieldError, useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { IDLE, type InventoryFormState } from "@/src/modules/inventory/lib/form-types";
import { FIELD_TYPE_LABELS, FIELD_TYPES } from "@/src/modules/inventory/lib/starters";
import { ISSUE_STYLE_LABELS, ISSUE_STYLES, type IssueStyle } from "@/src/modules/inventory/lib/issue-style";

export const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";
export const labelClass = "mb-1 block text-[0.8125rem] font-medium text-foreground";
export const hintClass = "mt-1 text-xs text-muted-foreground";

export function FieldError({ state, name }: { state: InventoryFormState; name: string }) {
  const message = fieldError(state, name);
  return message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null;
}

/**
 * Delete (or Remove) the shared way (v0.215.0). `iconOnly` (list rows): a ⋯
 * menu with the red item in it. Otherwise one red text button. Both open
 * the one shared window; `confirmText` is its question.
 */
export function ConfirmDeleteButton({
  action,
  fields,
  label = "Delete",
  confirmText,
  iconOnly = false,
  deletesRecord = false,
}: {
  action: (state: InventoryFormState, formData: FormData) => Promise<InventoryFormState>;
  fields: Record<string, string>;
  label?: string;
  confirmText: string;
  iconOnly?: boolean;
  /** A permanent delete: hidden while deleting is switched off (Settings → Security switches). */
  deletesRecord?: boolean;
}) {
  const [run, dialog, busy] = useDeleteRunner();
  const deletionAllowed = useRecordDeletionAllowed();
  if (deletesRecord && !deletionAllowed) return null;
  const verb = label.startsWith("Delete") ? "Delete" : "Remove";
  // "Delete Pens" → "Pens", for the ⋯ button's name.
  const subject = label.replace(/^(Delete|Remove)\s+/, "");
  const request: DeleteRequest = {
    verb,
    title: confirmText,
    onConfirm: () => {
      const formData = new FormData();
      for (const [k, v] of Object.entries(fields)) formData.set(k, v);
      return action(IDLE, formData);
    },
  };
  if (iconOnly) {
    return (
      <RowDeleteMenu
        {...request}
        label={subject && subject !== label ? `More for ${subject}` : label}
        ignoreDeletionSwitch={!deletesRecord}
      />
    );
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        disabled={busy}
        onClick={() => void run(request)}
      >
        <Trash2 data-icon="inline-start" />
        {busy ? (verb === "Delete" ? "Deleting…" : "Removing…") : label}
      </Button>
      {dialog}
    </>
  );
}

export function StarterSetupButton() {
  const [, formAction, pending] = useInventoryAction(addStarterSetup);
  return (
    <form onSubmit={formAction}>
      <Button type="submit" variant="outline" disabled={pending}>
        <Sparkles data-icon="inline-start" />
        {pending ? "Adding…" : "Add the usual categories and units"}
      </Button>
    </form>
  );
}

// ─── Categories ─────────────────────────────────────────────────────────────

export type CategoryOption = { id: string; path: string; depth: number };

export function CategoryForm({
  category,
  parents,
  registers = null,
}: {
  category?: {
    id: string;
    name: string;
    parentId: string | null;
    description: string | null;
    isActive: boolean;
    managementGroupId: string | null;
    lookedAfterBy: { id: string; name: string } | null;
    issueStyle: IssueStyle | null;
    givenOut: IssueStyle;
  };
  parents: CategoryOption[];
  /** The registers to choose from; null when this person may not change who looks after stock. */
  registers?: { id: string; name: string }[] | null;
}) {
  const [state, formAction, pending] = useInventoryAction(saveCategory, undefined, !category);
  const id = category?.id ?? "new";
  return (
    <form onSubmit={formAction} className={`grid gap-3 sm:items-end ${registers ? "sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_minmax(0,12rem)_minmax(0,12rem)_auto_auto]" : "sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,12rem)_auto_auto]"}`}>
      {category ? <input type="hidden" name="id" value={category.id} /> : null}
      <div>
        <label className={labelClass} htmlFor={`cat-name-${id}`}>
          {category ? "Name" : "New category"}
        </label>
        <Input id={`cat-name-${id}`} name="name" defaultValue={category?.name} placeholder="e.g. Toner" required />
        <FieldError state={state} name="name" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`cat-parent-${id}`}>
          Inside
        </label>
        <select id={`cat-parent-${id}`} name="parentId" defaultValue={category?.parentId ?? ""} className={selectClass}>
          <option value="">Top level</option>
          {parents
            .filter((p) => p.id !== category?.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.path}
              </option>
            ))}
        </select>
        <FieldError state={state} name="parentId" />
      </div>
      {registers ? (
        <div>
          <label className={labelClass} htmlFor={`cat-register-${id}`}>
            Looked after by
          </label>
          <select id={`cat-register-${id}`} name="managementGroupId" defaultValue={category?.managementGroupId ?? ""} className={selectClass}>
            <option value="">
              {!category ? "Not chosen" : !category.parentId ? "No register" : category.managementGroupId ? "Same as parent" : `Same as parent (${category.lookedAfterBy?.name ?? "none"})`}
            </option>
            {category?.managementGroupId && category.lookedAfterBy && !registers.some((r) => r.id === category.managementGroupId) ? (
              <option value={category.managementGroupId}>{category.lookedAfterBy.name} (not in use)</option>
            ) : null}
            {registers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <FieldError state={state} name="managementGroupId" />
        </div>
      ) : null}
      <div>
        <label className={labelClass} htmlFor={`cat-style-${id}`}>
          Given out
        </label>
        <select id={`cat-style-${id}`} name="issueStyle" defaultValue={category?.issueStyle ?? ""} className={selectClass}>
          <option value="">
            {!category ? "Not chosen" : category.parentId ? (category.issueStyle ? "Same as parent" : `Same as parent (${ISSUE_STYLE_LABELS[category.givenOut].toLowerCase()})`) : "Not chosen (recorded)"}
          </option>
          {ISSUE_STYLES.map((style) => (
            <option key={style} value={style}>
              {ISSUE_STYLE_LABELS[style]}
            </option>
          ))}
        </select>
        <FieldError state={state} name="issueStyle" />
      </div>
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

export function DeleteCategoryButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={deleteCategory} fields={{ id }} label={`Delete ${name}`} confirmText={`Delete the ${name} category?`} iconOnly deletesRecord />;
}

// ─── Units ──────────────────────────────────────────────────────────────────

export function UnitForm({ unit }: { unit?: { id: string; code: string; name: string; plural: string | null; allowsFraction: boolean; isActive: boolean } }) {
  const [state, formAction, pending] = useInventoryAction(saveUnit, undefined, !unit);
  const id = unit?.id ?? "new";
  return (
    <form onSubmit={formAction} className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)_auto_auto_auto] sm:items-end">
      {unit ? <input type="hidden" name="id" value={unit.id} /> : null}
      <div>
        <label className={labelClass} htmlFor={`unit-code-${id}`}>
          Code
        </label>
        <Input id={`unit-code-${id}`} name="code" defaultValue={unit?.code} placeholder="e.g. BOX" required maxLength={12} />
        <FieldError state={state} name="code" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`unit-name-${id}`}>
          {unit ? "Name" : "New unit"}
        </label>
        <Input id={`unit-name-${id}`} name="name" defaultValue={unit?.name} placeholder="e.g. Box" required />
        <FieldError state={state} name="name" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`unit-plural-${id}`}>
          Plural
        </label>
        <Input id={`unit-plural-${id}`} name="plural" defaultValue={unit?.plural ?? ""} placeholder="e.g. Boxes" />
      </div>
      <label className="flex h-9 items-center gap-2 text-sm" title="Allow amounts like 2.5 (litres, metres)">
        <input type="checkbox" name="allowsFraction" defaultChecked={unit?.allowsFraction} /> Decimals
      </label>
      {unit ? (
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={unit.isActive} /> In use
        </label>
      ) : (
        <span className="hidden sm:block" />
      )}
      <Button type="submit" variant={unit ? "outline" : "default"} disabled={pending}>
        {pending ? "Saving…" : unit ? "Save" : "Add"}
      </Button>
      <FieldError state={state} name="allowsFraction" />
    </form>
  );
}

export function DeleteUnitButton({ id, name }: { id: string; name: string }) {
  return <ConfirmDeleteButton action={deleteUnit} fields={{ id }} label={`Delete ${name}`} confirmText={`Delete the ${name} unit?`} iconOnly deletesRecord />;
}

// ─── Suppliers ──────────────────────────────────────────────────────────────

export type SupplierRow = {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  leadTimeDays: number | null;
  notes: string | null;
  isActive: boolean;
};

export function SupplierForm({ supplier, onDone }: { supplier?: SupplierRow; onDone?: () => void }) {
  const [state, formAction, pending] = useInventoryAction(saveSupplier, onDone, !supplier);
  const id = supplier?.id ?? "new";
  const field = (name: keyof SupplierRow, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div>
      <label className={labelClass} htmlFor={`sup-${name}-${id}`}>
        {label}
      </label>
      <Input id={`sup-${name}-${id}`} name={name} defaultValue={(supplier?.[name] as string | number | null | undefined) ?? ""} {...props} />
      <FieldError state={state} name={name} />
    </div>
  );
  return (
    <form onSubmit={formAction} className="grid gap-3 sm:grid-cols-2">
      {supplier ? <input type="hidden" name="id" value={supplier.id} /> : null}
      <div className="sm:col-span-2">{field("name", "Name", { required: true, placeholder: "e.g. Office Supplies Ltd" })}</div>
      {field("contactName", "Contact person")}
      {field("phone", "Phone", { inputMode: "tel" })}
      {field("email", "Email", { type: "email" })}
      {field("website", "Website")}
      <div className="sm:col-span-2">{field("address", "Address")}</div>
      {field("leadTimeDays", "Usual delivery time (days)", { inputMode: "numeric" })}
      {supplier ? (
        <label className="flex h-9 items-center gap-2 self-end text-sm">
          <input type="checkbox" name="isActive" defaultChecked={supplier.isActive} /> Still used
        </label>
      ) : null}
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`sup-notes-${id}`}>
          Notes
        </label>
        <Textarea id={`sup-notes-${id}`} name="notes" defaultValue={supplier?.notes ?? ""} rows={2} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : supplier ? "Save supplier" : "Add supplier"}
        </Button>
      </div>
    </form>
  );
}

export function SupplierRowEditor({ supplier, itemCount, assetCount = 0 }: { supplier: SupplierRow; itemCount: number; assetCount?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-border py-3 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {supplier.name}
            {supplier.isActive ? null : <span className="ml-2 text-xs text-muted-foreground">(not used)</span>}
          </p>
          <p className="text-xs text-muted-foreground">
            {[supplier.contactName, supplier.phone, supplier.email, supplier.leadTimeDays !== null ? `${supplier.leadTimeDays} days to deliver` : null, `${itemCount} item${itemCount === 1 ? "" : "s"}`, assetCount ? `${assetCount} asset${assetCount === 1 ? "" : "s"}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? "Close" : "Edit"}
          </Button>
          <ConfirmDeleteButton action={deleteSupplier} fields={{ id: supplier.id }} label={`Delete ${supplier.name}`} confirmText={`Delete ${supplier.name}?`} iconOnly deletesRecord />
        </div>
      </div>
      {open ? (
        <div className="mt-3">
          <SupplierForm supplier={supplier} onDone={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}

// ─── Stock locations ────────────────────────────────────────────────────────

export function AddStockLocationForm({ options }: { options: { id: string; label: string }[] }) {
  const [state, formAction, pending] = useInventoryAction(addStockLocation);
  return (
    <form onSubmit={formAction} className="flex flex-wrap items-end gap-2">
      <div className="min-w-64 flex-1">
        <label className={labelClass} htmlFor="stock-location-add">
          Add a place that holds stock
        </label>
        <select id="stock-location-add" name="locationId" required className={selectClass} defaultValue="">
          <option value="" disabled>
            Choose a location…
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <FieldError state={state} name="locationId" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add"}
      </Button>
    </form>
  );
}

export function StockLocationActions({ locationId, name, isDefault }: { locationId: string; name: string; isDefault: boolean }) {
  const [, makeDefault, pending] = useInventoryAction(setDefaultStockLocation);
  return (
    <div className="flex items-center gap-1">
      {isDefault ? null : (
        <form onSubmit={makeDefault}>
          <input type="hidden" name="locationId" value={locationId} />
          <Button type="submit" variant="outline" size="sm" disabled={pending}>
            Make default
          </Button>
        </form>
      )}
      <ConfirmDeleteButton
        action={removeStockLocation}
        fields={{ locationId }}
        label={`Remove ${name}`}
        confirmText={`Stop holding stock at ${name}? The location itself stays in Assets → Locations.`}
        iconOnly
      />
    </div>
  );
}

// ─── Custom fields ──────────────────────────────────────────────────────────

export function FieldDefinitionForm({
  field,
  categories,
}: {
  field?: { id: string; label: string; fieldType: string; categoryId: string | null; required: boolean; options: unknown; unit: string | null; isActive: boolean };
  categories: CategoryOption[];
}) {
  const [state, formAction, pending] = useInventoryAction(saveFieldDefinition, undefined, !field);
  const [type, setType] = useState(field?.fieldType ?? "TEXT");
  const id = field?.id ?? "new";
  const options = Array.isArray(field?.options) ? (field.options as string[]).join("\n") : "";
  return (
    <form onSubmit={formAction} className="grid gap-3 sm:grid-cols-4 sm:items-end">
      {field ? <input type="hidden" name="id" value={field.id} /> : null}
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`fld-label-${id}`}>
          {field ? "Label" : "New field"}
        </label>
        <Input id={`fld-label-${id}`} name="label" defaultValue={field?.label} placeholder="e.g. Page yield" required />
        <FieldError state={state} name="label" />
      </div>
      <div>
        <label className={labelClass} htmlFor={`fld-type-${id}`}>
          Type
        </label>
        <select id={`fld-type-${id}`} name="fieldType" value={type} onChange={(e) => setType(e.target.value)} className={selectClass} disabled={Boolean(field)}>
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        {field ? <input type="hidden" name="fieldType" value={type} /> : null}
      </div>
      <div>
        <label className={labelClass} htmlFor={`fld-unit-${id}`}>
          Unit shown after it
        </label>
        <Input id={`fld-unit-${id}`} name="unit" defaultValue={field?.unit ?? ""} placeholder="e.g. pages" />
      </div>
      <div className="sm:col-span-2">
        <label className={labelClass} htmlFor={`fld-cat-${id}`}>
          Asked for
        </label>
        <select id={`fld-cat-${id}`} name="categoryId" defaultValue={field?.categoryId ?? ""} className={selectClass}>
          <option value="">Every item</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              Items in {c.path}
            </option>
          ))}
        </select>
        <FieldError state={state} name="categoryId" />
      </div>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="required" defaultChecked={field?.required} /> Must be filled in
      </label>
      {field ? (
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={field.isActive} /> In use
        </label>
      ) : (
        <span className="hidden sm:block" />
      )}
      {type === "SELECT" ? (
        <div className="sm:col-span-4">
          <label className={labelClass} htmlFor={`fld-opts-${id}`}>
            Choices (one per line)
          </label>
          <Textarea id={`fld-opts-${id}`} name="options" defaultValue={options} rows={3} />
          <FieldError state={state} name="options" />
        </div>
      ) : null}
      <div className="sm:col-span-4">
        <Button type="submit" variant={field ? "outline" : "default"} disabled={pending}>
          {pending ? "Saving…" : field ? "Save" : "Add field"}
        </Button>
      </div>
    </form>
  );
}

export function DeleteFieldButton({ id, label }: { id: string; label: string }) {
  return <ConfirmDeleteButton action={deleteFieldDefinition} fields={{ id }} label={`Delete ${label}`} confirmText={`Delete the ${label} field?`} iconOnly deletesRecord />;
}

// ─── Stock levels ───────────────────────────────────────────────────────────

export type LevelValues = {
  earlyWarnAt: number | null;
  reorderAt: number | null;
  criticalAt: number | null;
  maxLevel: number | null;
  reorderQuantity: number | null;
  alertsOn?: boolean;
};

/** Levels for the organisation, a category, an item or an item at a location. Blank = use the level above. */
export function LevelsForm({
  scope,
  values,
  inherited,
  submitLabel = "Save levels",
  compact = false,
}: {
  scope: { categoryId?: string; itemId?: string; locationId?: string };
  values: LevelValues | null;
  /** What applies when a box is left blank, shown as the placeholder. */
  inherited?: LevelValues | null;
  submitLabel?: string;
  compact?: boolean;
}) {
  const [state, formAction, pending] = useInventoryAction(saveLevels, undefined, false);
  const key = [scope.categoryId, scope.itemId, scope.locationId].filter(Boolean).join("-") || "org";
  const box = (name: keyof Omit<LevelValues, "alertsOn">, label: string, hint: string) => (
    <div>
      <label className={labelClass} htmlFor={`lvl-${name}-${key}`}>
        {label}
      </label>
      <Input
        id={`lvl-${name}-${key}`}
        name={name}
        inputMode="decimal"
        defaultValue={values?.[name] ?? ""}
        placeholder={inherited?.[name] !== null && inherited?.[name] !== undefined ? String(inherited[name]) : "—"}
      />
      {compact ? null : <p className={hintClass}>{hint}</p>}
    </div>
  );
  return (
    <form onSubmit={formAction} className="space-y-3">
      {scope.categoryId ? <input type="hidden" name="categoryId" value={scope.categoryId} /> : null}
      {scope.itemId ? <input type="hidden" name="itemId" value={scope.itemId} /> : null}
      {scope.locationId ? <input type="hidden" name="locationId" value={scope.locationId} /> : null}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {box("earlyWarnAt", "Early warning at", "A heads-up before it matters.")}
        {box("reorderAt", "Reorder at", "Time to order more.")}
        {box("criticalAt", "Critical at", "Urgent: about to run out.")}
        {box("maxLevel", "Maximum", "Don't hold more than this.")}
        {box("reorderQuantity", "Usual order", "Used when no maximum is set.")}
      </div>
      <input type="hidden" name="alertsOnPresent" value="1" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="alertsOn" defaultChecked={values?.alertsOn ?? true} /> Alert when stock reaches these levels
      </label>
      {state.status === "error" && !state.fieldErrors ? <p className="text-xs text-destructive">{state.message}</p> : null}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
