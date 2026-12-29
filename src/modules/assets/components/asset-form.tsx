"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { submitRecordDraft } from "@/src/modules/admin/actions/record-drafts";
import {
  updateAsset,
  type AssetFormState,
} from "@/src/modules/assets/actions/manage-asset";
import type {
  AssetDetail,
  AssetLocationOption,
} from "@/src/modules/assets/data/get-assets";
import type { RegistrationCategory } from "@/src/modules/assets/data/get-asset-categories";
import type { CategoryClassificationDefaults } from "@/src/modules/assets/data/get-asset-classifications";
import {
  CLASSIFICATION_ASSET_FIELD,
  CLASSIFICATION_DEFAULT_FIELD,
  CLASSIFICATION_KINDS,
  CLASSIFICATION_KIND_LABELS,
  classificationChoices,
  type ClassificationKind,
  type ClassificationOption,
} from "@/src/modules/assets/lib/asset-classification-lists";
import {
  attributeInputName,
  type FieldDefinition,
} from "@/src/modules/assets/lib/asset-fields";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  ASSET_STATUSES,
  ASSET_TYPES,
  labelAssetEnum,
  type AssetTypeValue,
} from "@/src/modules/assets/lib/asset-enums";
import { suggestedAssetType } from "@/src/modules/assets/lib/asset-registers";
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { pageShellClassName } from "@/src/components/layout/page-shell";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { ModelNameFields } from "@/src/modules/assets/components/model-name-fields";
import type { ModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import {
  AdvancedOnly,
  CostField,
  EntryModeSwitch,
  HistoricalDateField,
  IdentifierInput,
  useEntryMode,
  type EntryMode,
} from "@/src/modules/assets/components/asset-entry-inputs";

const selectClass = "h-9 rounded-md border border-input bg-transparent px-3";

const sections: Array<{ id: string; label: string; advancedOnly?: boolean }> = [
  { id: "asset-identity", label: "Identity" },
  { id: "asset-category", label: "Category and details" },
  { id: "asset-purchase", label: "Purchase and warranty" },
  { id: "asset-placement", label: "Placement" },
  { id: "asset-notes", label: "Notes", advancedOnly: true },
  { id: "asset-record", label: "Record history", advancedOnly: true },
];

function FormSection({
  id,
  title,
  children,
  hidden = false,
}: {
  id: string;
  title: string;
  children: ReactNode;
  /** Advanced-only section in Standard: kept in the form (values submit), not shown. */
  hidden?: boolean;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`scroll-mt-24 rounded-xl border border-border bg-card p-5 ${hidden ? "hidden" : ""}`}
    >
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {title}
      </h2>
      <div className="mt-4 grid items-start gap-5 md:grid-cols-2">{children}</div>
    </section>
  );
}

const initialState: AssetFormState = {
  status: "idle",
  message: "",
};

export function AssetForm({
  asset,
  locations,
  draftId,
  canEditCost = true,
  categories = [],
  departments = [],
  classificationOptions = [],
  categoryDefaults = {},
  supplierNames = [],
  modelNames = { makes: [], models: [] },
  notice = null,
  orderLineId,
}: {
  asset?: AssetDetail | null;
  locations: AssetLocationOption[];
  /** Resubmitting a returned draft (new asset only). */
  draftId?: string;
  /** False without edit_financial: cost fields are hidden and kept on save. */
  canEditCost?: boolean;
  /** Configured categories; empty = the built-in list (nothing set up yet). */
  categories?: RegistrationCategory[];
  /** Departments in tree order (full path labels). */
  departments?: Array<{ id: string; label: string }>;
  /** Usage, mobility and ownership values (phase C); empty = not set up, no selects. */
  classificationOptions?: ClassificationOption[];
  /** Each category's preselected values for a new asset. */
  categoryDefaults?: Record<string, CategoryClassificationDefaults>;
  /** The shared supplier register's names, suggested as you type. */
  supplierNames?: string[];
  /** The register's makes and models, suggested as you type (one spelling each). */
  modelNames?: ModelNameOptions;
  /** A line under the title, such as "Filled in from another HP LaserJet". */
  notice?: React.ReactNode;
  /** Part of an order: what arrives is set against this line (new asset only). */
  orderLineId?: string;
}) {
  // A new asset is entered for review; a second person approves it, which
  // creates the record (owner decision, 3 Dec 2026).
  const action = asset ? updateAsset : (submitRecordDraft as unknown as typeof updateAsset);
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  // A successful save redirects; refused saves keep the warning. A draft sent
  // for review returns success and stays: that clears the warning too.
  const unsavedDialog = useUnsavedFormWarning(formElement, (state.status as string) === "success" ? state : null);
  const [assetType, setAssetType] = useState<AssetTypeValue>(
    asset?.assetType ?? "LAPTOP",
  );
  const useDefinitions = categories.length > 0;
  const [categoryId, setCategoryId] = useState<string>(
    asset?.categoryDefinitionId ?? "",
  );
  const selectedCategory = categories.find((category) => category.id === categoryId) ?? null;
  const [classification, setClassification] = useState<Record<ClassificationKind, string>>(() => ({
    USAGE: asset?.usageClassificationId ?? "",
    MOBILITY: asset?.mobilityClassificationId ?? "",
    OWNERSHIP: asset?.ownershipClassificationId ?? "",
  }));
  // The types are all ICT equipment: a register of anything else has no use for them.
  const usesType = (category: RegistrationCategory) => category.groupCode === null || category.groupCode === "ICT";
  const showType = Boolean(asset && asset.assetType !== "OTHER") || !useDefinitions || (selectedCategory ? usesType(selectedCategory) : categories.some(usesType));
  const typeChosen = useRef(false);
  const changeCategory = (nextId: string) => {
    setCategoryId(nextId);
    // A new asset takes the category's defaults; an existing one keeps its values.
    if (asset) return;
    const next = categories.find((category) => category.id === nextId);
    if (next && !typeChosen.current) setAssetType(suggestedAssetType(next.code));
    const defaults = categoryDefaults[nextId];
    if (!defaults) return;
    setClassification((current) => {
      const next = { ...current };
      for (const kind of CLASSIFICATION_KINDS) {
        const value = defaults[CLASSIFICATION_DEFAULT_FIELD[kind]];
        if (value && classificationOptions.some((option) => option.id === value && option.isActive)) next[kind] = value;
      }
      return next;
    });
  };
  const [mode, setMode] = useEntryMode();
  const advancedFields = selectedCategory?.fields.filter((field) => field.entryLevel === "ADVANCED") ?? [];
  const standardFields = selectedCategory?.fields.filter((field) => field.entryLevel !== "ADVANCED") ?? [];
  // On edit, how many Advanced-only details already hold something (a hint in Standard).
  const hiddenFilled = asset
    ? [
        asset.computerName,
        asset.receivedDate,
        asset.warrantyEndsOn,
        asset.supplierName,
        asset.supplierRef,
        asset.description,
        asset.notes,
        asset.informationSource,
        asset.isHistoricalRecord ? "yes" : null,
        ...advancedFields.map((field) => {
          const value = asset.attributes?.[field.key];
          return value === undefined || value === null || value === "" || value === false ? null : "set";
        }),
      ].filter(Boolean).length
    : 0;

  const inCustody = Boolean(asset?.assignedEmployeeId || asset?.status === "ASSIGNED");
  const cancelHref = asset ? `/assets/${asset.id}` : "/assets";
  const holder = asset?.assignedEmployee ?? null;
  const holderName = holder ? `${holder.preferredName ?? holder.firstName} ${holder.lastName}`.trim() : null;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form
      ref={setFormElement}
      onSubmit={formAction}
      className={pageShellClassName("lg")}
      data-testid="asset-form"
    >
      {unsavedDialog}
      {asset ? <input type="hidden" name="id" value={asset.id} /> : <input type="hidden" name="draftKind" value="ASSET" />}
      {!asset && orderLineId ? <input type="hidden" name="orderLineId" value={orderLineId} /> : null}
      {!asset && draftId ? <input type="hidden" name="draftId" value={draftId} /> : null}
      {asset?.updatedAt ? (
        <input
          type="hidden"
          name="expectedUpdatedAt"
          value={asset.updatedAt}
        />
      ) : null}

      <PageHeader
        title={asset ? `Edit ${asset.assetNumber}` : "New asset"}
        description={
          asset
            ? "Register company hardware and property. Assign to an employee from the asset detail page."
            : "Enter company hardware or property. Someone else on the assets team reviews and approves it, which adds it to the register."
        }
        actions={
          <FormPageActions cancelHref={cancelHref}>
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Saving…" : asset ? "Save asset" : "Submit for review"}
            </Button>
          </FormPageActions>
        }
      />

      {notice}

      {state.status === "error" ? (
        <div
          role="alert"
          className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {state.message}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start">
        <nav
          aria-label="Form sections"
          className="hidden lg:sticky lg:top-24 lg:flex lg:flex-col lg:gap-1"
        >
          {sections.filter((section) => mode === "advanced" || !section.advancedOnly).map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {section.label}
              {section.id === "asset-category" && selectedCategory?.fields.some((f) => f.required) ? (
                <span className="ml-1 text-warning-ink" aria-label="has required details">
                  •
                </span>
              ) : null}
            </a>
          ))}
        </nav>

        <div className="grid min-w-0 gap-6">
          <EntryModeSwitch mode={mode} onChange={setMode} hiddenFilled={hiddenFilled} />
          <FormSection id="asset-identity" title="Identity">
            {showType ? (
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Type</span>
                <select
                  name="assetType"
                  required
                  value={assetType}
                  onChange={(event) => {
                    typeChosen.current = true;
                    setAssetType(event.target.value as AssetTypeValue);
                  }}
                  className={selectClass}
                >
                  {ASSET_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {labelAssetEnum(value)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <input type="hidden" name="assetType" value="OTHER" />
            )}

            <ModelNameFields
              options={modelNames}
              defaultMake={asset?.manufacturer ?? ""}
              defaultModel={asset?.modelName ?? ""}
              testIdPrefix="asset-names"
            />

            <IdentifierInput
              name="serialNumber"
              label="Serial / service tag"
              defaultValue={asset?.serialNumber ?? ""}
              placeholder="Unique device identifier"
              assetId={asset?.id}
              draftId={draftId}
            />

            <AdvancedOnly mode={mode}>
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Device name</span>
                <Input
                  name="computerName"
                  defaultValue={asset?.computerName ?? ""}
                  placeholder="e.g. OFFICE-PRINTER-01"
                />
              </label>
            </AdvancedOnly>

            <IdentifierInput
              name="assetTag"
              label="Asset tag"
              defaultValue={asset?.assetTag ?? ""}
              placeholder="Physical sticker / inventory tag"
              assetId={asset?.id}
              draftId={draftId}
              extraLabel={
                asset && !asset.assetTag ? (
                  <span className="ml-2 text-xs font-normal text-warning-ink">Missing: add the sticker number</span>
                ) : null
              }
            />

            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Condition</span>
              <select name="condition" required defaultValue={asset?.condition ?? "GOOD"} className={selectClass}>
                {ASSET_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {labelAssetEnum(value)}
                  </option>
                ))}
              </select>
            </label>

            <AdvancedOnly mode={mode}>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Status</span>
              <select
                name="status"
                required
                defaultValue={inCustody ? "ASSIGNED" : (asset?.status ?? "AVAILABLE")}
                disabled={inCustody}
                className={`${selectClass} disabled:opacity-70`}
              >
                {ASSET_STATUSES.filter((value) => !isAssetDisposalStatus(value)).map((value) => (
                  <option key={value} value={value}>
                    {labelAssetEnum(value)}
                  </option>
                ))}
              </select>
              {inCustody ? (
                <>
                  <input type="hidden" name="status" value="ASSIGNED" />
                  <span className="text-xs text-muted-foreground">
                    Stays Assigned while someone holds it. Use Return or move on the asset page to change it.
                  </span>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Retired, lost or stolen: use Dispose on the asset page.
                </span>
              )}
            </label>
            </AdvancedOnly>
          </FormSection>

          <FormSection id="asset-category" title="Category and details">
            {useDefinitions ? (
              <label className="grid gap-1.5 text-sm md:col-span-2">
                <span className="font-medium">Category</span>
                <select
                  name="categoryDefinitionId"
                  required={!asset || Boolean(asset.categoryDefinitionId)}
                  value={categoryId}
                  onChange={(event) => changeCategory(event.target.value)}
                  className={selectClass}
                >
                  <option value="" disabled={!asset || Boolean(asset.categoryDefinitionId)}>
                    {asset && !asset.categoryDefinitionId
                      ? `${labelAssetEnum(asset.category)} (not yet in a category)`
                      : "Choose a category"}
                  </option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {"  ".repeat(category.depth)}
                      {category.name}
                    </option>
                  ))}
                </select>
                {/* The server works this out from the category; sent for drafts and old assets. */}
                <input
                  type="hidden"
                  name="category"
                  value={selectedCategory?.legacyCategory ?? asset?.category ?? "OTHER"}
                />
                {selectedCategory?.groupName ? (
                  <span className="text-xs text-muted-foreground">
                    Looked after by <span className="font-medium text-foreground">{selectedCategory.groupName}</span>
                  </span>
                ) : null}
              </label>
            ) : (
              <label className="grid gap-1.5 text-sm md:col-span-2">
                <span className="font-medium">Category</span>
                <select
                  name="category"
                  required
                  defaultValue={asset?.category ?? "COMPUTER_EQUIPMENT"}
                  className={selectClass}
                >
                  {ASSET_CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {labelAssetEnum(value)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {CLASSIFICATION_KINDS.map((kind) => {
              const choices = classificationChoices(classificationOptions, kind, classification[kind]);
              if (choices.length === 0) return null;
              const select = (
                <label className="grid gap-1.5 text-sm" key={kind}>
                  <span className="font-medium">{CLASSIFICATION_KIND_LABELS[kind]}</span>
                  <select
                    name={CLASSIFICATION_ASSET_FIELD[kind]}
                    value={classification[kind]}
                    onChange={(event) => {
                      const value = event.target.value;
                      setClassification((current) => ({ ...current, [kind]: value }));
                    }}
                    className={selectClass}
                    data-testid={`asset-classification-${kind}`}
                  >
                    <option value="">Not set</option>
                    {choices.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                        {option.isActive ? "" : " (retired)"}
                      </option>
                    ))}
                  </select>
                </label>
              );
              // Usage is part of the Standard form; mobility and ownership are Advanced.
              return kind === "USAGE" ? select : (
                <AdvancedOnly mode={mode} key={kind}>
                  {select}
                </AdvancedOnly>
              );
            })}

            {selectedCategory && selectedCategory.fields.length > 0 ? (
              <div className="grid gap-5 md:col-span-2 md:grid-cols-2" data-testid="asset-category-fields">
                <h3 className="text-sm font-semibold md:col-span-2">{selectedCategory.name} details</h3>
                {standardFields.map((field) => (
                  <AttributeInput
                    // Remount when the category changes so values don't carry over.
                    key={`${selectedCategory.id}:${field.key}`}
                    field={field}
                    value={asset?.attributes?.[field.key]}
                  />
                ))}
                {advancedFields.length > 0 ? (
                  <AdvancedOnly mode={mode} className="grid gap-5 md:col-span-2 md:grid-cols-2">
                    {advancedFields.map((field) => (
                      <AttributeInput
                        key={`${selectedCategory.id}:${field.key}`}
                        field={field}
                        value={asset?.attributes?.[field.key]}
                      />
                    ))}
                  </AdvancedOnly>
                ) : null}
                {mode === "standard" && advancedFields.length > 0 ? (
                  <p className="text-xs text-muted-foreground md:col-span-2">
                    {advancedFields.length} more {selectedCategory.name} detail{advancedFields.length === 1 ? "" : "s"} in
                    Advanced.
                  </p>
                ) : null}
              </div>
            ) : useDefinitions && selectedCategory ? (
              <p className="text-sm text-muted-foreground md:col-span-2">This category asks for no extra details.</p>
            ) : null}
          </FormSection>

          <FormSection id="asset-purchase" title="Purchase and warranty">
            <HistoricalDateField
              name="purchaseDate"
              label="Purchase date"
              defaultDate={asset?.purchaseDate}
              defaultPrecision={asset?.purchaseDatePrecision}
              allowNotApplicable
            />

            {canEditCost ? (
              <CostField
                defaultCost={asset?.purchaseCost}
                defaultCertainty={asset?.purchaseCostCertainty}
                defaultCurrency={asset?.currencyCode ?? "TTD"}
                mode={mode}
              />
            ) : null}

            <AdvancedOnly mode={mode}>
              <HistoricalDateField
                name="receivedDate"
                label="Received date"
                defaultDate={asset?.receivedDate}
                defaultPrecision={asset?.receivedDatePrecision}
              />
            </AdvancedOnly>

            <AdvancedOnly mode={mode}>
              <HistoricalDateField
                name="warrantyEndsOn"
                label="Warranty ends"
                defaultDate={asset?.warrantyEndsOn}
                defaultPrecision={asset?.warrantyEndsOnPrecision}
                allowNotApplicable
              />
            </AdvancedOnly>

            <AdvancedOnly mode={mode}>
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Supplier</span>
                <Input name="supplierName" defaultValue={asset?.supplierName ?? ""} placeholder="Vendor / reseller name" list="asset-supplier-names" autoComplete="off" />
                <datalist id="asset-supplier-names">
                  {supplierNames.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <span className="text-xs text-muted-foreground">Saved to the supplier register shared with stock; a new name is added there.</span>
              </label>
            </AdvancedOnly>

            <AdvancedOnly mode={mode}>
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Supplier ref</span>
                <Input name="supplierRef" defaultValue={asset?.supplierRef ?? ""} placeholder="PO / invoice / claim #" />
              </label>
            </AdvancedOnly>
          </FormSection>

          <FormSection id="asset-placement" title="Placement">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Storage location</span>
              <select name="locationId" defaultValue={asset?.locationId ?? ""} className={selectClass}>
                <option value="">Not set</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name} ({location.code})
                  </option>
                ))}
              </select>
            </label>

            {departments.length > 0 ? (
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium">Responsible department</span>
                <select
                  name="responsibleDepartmentId"
                  defaultValue={asset?.responsibleDepartmentId ?? ""}
                  className={selectClass}
                >
                  <option value="">Not set</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.label}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">
                  Moving it to another department is checked against your access on both sides.
                </span>
              </label>
            ) : null}

            {asset ? (
              <p className="text-sm text-muted-foreground md:col-span-2">
                {holderName ? (
                  <>
                    Held by <span className="font-medium text-foreground">{holderName}</span>.{" "}
                  </>
                ) : null}
                Use Return or move on the asset page to change who holds it.
              </p>
            ) : null}
          </FormSection>

          <FormSection id="asset-notes" title="Notes" hidden={mode === "standard"}>
            <label className="grid gap-1.5 text-sm md:col-span-2">
              <span className="font-medium">Description</span>
              <Textarea
                name="description"
                defaultValue={asset?.description ?? ""}
                rows={2}
                placeholder="Anything worth knowing about this asset"
              />
            </label>

            <label className="grid gap-1.5 text-sm md:col-span-2">
              <span className="font-medium">Notes</span>
              <Textarea name="notes" defaultValue={asset?.notes ?? ""} rows={3} />
            </label>
          </FormSection>

          <RecordHistorySection mode={mode} asset={asset ?? null} />
        </div>
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
        <Button variant="outline" nativeButton={false} render={<Link href={cancelHref} />}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : asset ? "Save asset" : "Submit for review"}
        </Button>
      </div>
    </form>
  );
}

function AttributeInput({ field, value }: { field: FieldDefinition; value: unknown }) {
  const name = attributeInputName(field.key);
  const stored = value === undefined || value === null ? "" : String(value);
  const hint = field.helpText ? (
    <span className="text-xs text-muted-foreground">{field.helpText}</span>
  ) : null;
  if (field.fieldType === "BOOLEAN") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name={name} defaultChecked={value === true} className="size-4" />
        <span className="font-medium">{field.label}</span>
        {hint}
      </label>
    );
  }
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">
        {field.label}
        {field.required ? null : <span className="font-normal text-muted-foreground"> (optional)</span>}
      </span>
      {field.fieldType === "SELECT" ? (
        <select
          name={name}
          required={field.required}
          defaultValue={stored}
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          <option value="">{field.required ? "Choose…" : "Not set"}</option>
          {/* Keep a stored value that has since been removed from the list. */}
          {stored && !field.options.includes(stored) ? <option value={stored}>{stored}</option> : null}
          {field.options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <Input
          name={name}
          required={field.required}
          type={field.fieldType === "DATE" ? "date" : "text"}
          inputMode={field.fieldType === "NUMBER" ? "decimal" : undefined}
          defaultValue={stored}
        />
      )}
      {hint}
    </label>
  );
}

/** Advanced: an asset recorded from an older register, and where the information came from. */
function RecordHistorySection({ mode, asset }: { mode: EntryMode; asset: AssetDetail | null }) {
  return (
    <FormSection id="asset-record" title="Record history" hidden={mode === "standard"}>
      <input type="hidden" name="historicalRecordShown" value="1" />
      <label className="flex items-start gap-2 text-sm md:col-span-2">
        <input
          type="checkbox"
          name="isHistoricalRecord"
          defaultChecked={asset?.isHistoricalRecord ?? false}
          className="mt-0.5 size-4"
        />
        <span>
          <span className="font-medium">Recorded from an older register</span>
          <span className="block text-xs text-muted-foreground">
            The asset was already in use before it was entered here. Unknown dates and costs stay unknown; nothing is
            filled in for you.
          </span>
        </span>
      </label>
      <label className="grid gap-1.5 text-sm md:col-span-2">
        <span className="font-medium">Where the information came from</span>
        <Input
          name="informationSource"
          defaultValue={asset?.informationSource ?? ""}
          placeholder="e.g. 2019 paper inventory, ICT spreadsheet, physical inspection"
          maxLength={300}
        />
      </label>
    </FormSection>
  );
}
