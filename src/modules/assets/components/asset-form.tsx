"use client";

import { useEffect, useState } from "react";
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
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { pageShellClassName } from "@/src/components/layout/page-shell";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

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
}) {
  // A new asset is entered for review; a second person approves it, which
  // creates the record (owner decision, 3 Dec 2026).
  const action = asset ? updateAsset : (submitRecordDraft as unknown as typeof updateAsset);
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [assetType, setAssetType] = useState<AssetTypeValue>(
    asset?.assetType ?? "LAPTOP",
  );
  const useDefinitions = categories.length > 0;
  const [categoryId, setCategoryId] = useState<string>(
    asset?.categoryDefinitionId ?? "",
  );
  const selectedCategory = categories.find((category) => category.id === categoryId) ?? null;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form
      onSubmit={formAction}
      className={pageShellClassName("md")}
      data-testid="asset-form"
    >
      {asset ? <input type="hidden" name="id" value={asset.id} /> : <input type="hidden" name="draftKind" value="ASSET" />}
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
          <FormPageActions
            cancelHref={asset ? `/assets/${asset.id}` : "/assets"}
          >
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Saving…" : asset ? "Save asset" : "Submit for review"}
            </Button>
          </FormPageActions>
        }
      />

      {state.status === "error" ? (
        <div
          role="alert"
          className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {state.message}
        </div>
      ) : null}

      <section className="grid gap-5 md:grid-cols-2">
        {useDefinitions ? (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Category</span>
            <select
              name="categoryDefinitionId"
              required={!asset || Boolean(asset.categoryDefinitionId)}
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="h-9 rounded-md border border-input bg-transparent px-3"
            >
              <option value="" disabled={!asset || Boolean(asset.categoryDefinitionId)}>
                {asset && !asset.categoryDefinitionId
                  ? `${labelAssetEnum(asset.category)} (not yet in a category)`
                  : "Choose a category"}
              </option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {"\u00a0\u00a0".repeat(category.depth)}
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
                Managed by {selectedCategory.groupName}
              </span>
            ) : null}
          </label>
        ) : (
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Category</span>
            <select
              name="category"
              required
              defaultValue={asset?.category ?? "COMPUTER_EQUIPMENT"}
              className="h-9 rounded-md border border-input bg-transparent px-3"
            >
              {ASSET_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {labelAssetEnum(value)}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Type</span>
          <select
            name="assetType"
            required
            value={assetType}
            onChange={(event) =>
              setAssetType(event.target.value as AssetTypeValue)
            }
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            {ASSET_TYPES.map((value) => (
              <option key={value} value={value}>
                {labelAssetEnum(value)}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Status</span>
          <select
            name="status"
            required
            defaultValue={
              asset?.assignedEmployeeId || asset?.status === "ASSIGNED"
                ? "ASSIGNED"
                : (asset?.status ?? "AVAILABLE")
            }
            disabled={Boolean(
              asset?.assignedEmployeeId || asset?.status === "ASSIGNED",
            )}
            className="h-9 rounded-md border border-input bg-transparent px-3 disabled:opacity-70"
          >
            {ASSET_STATUSES.filter((value) => !isAssetDisposalStatus(value)).map(
              (value) => (
                <option key={value} value={value}>
                  {labelAssetEnum(value)}
                </option>
              ),
            )}
          </select>
          {asset?.assignedEmployeeId || asset?.status === "ASSIGNED" ? (
            <>
              <input type="hidden" name="status" value="ASSIGNED" />
              <span className="text-xs text-muted-foreground">
                Status stays Assigned while this asset is in custody. Use
                Return on the asset page to change it.
              </span>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              Retired / lost / stolen use Dispose on the asset page (guided
              audit).
            </span>
          )}
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Condition</span>
          <select
            name="condition"
            required
            defaultValue={asset?.condition ?? "GOOD"}
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            {ASSET_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {labelAssetEnum(value)}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Manufacturer / brand</span>
          <Input
            name="manufacturer"
            defaultValue={asset?.manufacturer ?? ""}
            placeholder="e.g. Dell"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Model</span>
          <Input
            name="modelName"
            defaultValue={asset?.modelName ?? ""}
            placeholder="e.g. Latitude 5540"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Asset tag</span>
          <Input
            name="assetTag"
            defaultValue={asset?.assetTag ?? ""}
            placeholder="Physical sticker / inventory tag"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Serial / service tag</span>
          <Input
            name="serialNumber"
            defaultValue={asset?.serialNumber ?? ""}
            placeholder="Unique device identifier"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Device name</span>
          <Input
            name="computerName"
            defaultValue={asset?.computerName ?? ""}
            placeholder="e.g. OFFICE-PRINTER-01"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Purchase date</span>
          <Input
            type="date"
            name="purchaseDate"
            defaultValue={asset?.purchaseDate ?? ""}
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Received date</span>
          <Input
            type="date"
            name="receivedDate"
            defaultValue={asset?.receivedDate ?? ""}
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Warranty ends</span>
          <Input
            type="date"
            name="warrantyEndsOn"
            defaultValue={asset?.warrantyEndsOn ?? ""}
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Supplier</span>
          <Input
            name="supplierName"
            defaultValue={asset?.supplierName ?? ""}
            placeholder="Vendor / reseller name"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Supplier ref</span>
          <Input
            name="supplierRef"
            defaultValue={asset?.supplierRef ?? ""}
            placeholder="PO / invoice / claim #"
          />
        </label>

        {canEditCost ? (
          <>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Purchase cost</span>
              <Input
                name="purchaseCost"
                inputMode="decimal"
                defaultValue={asset?.purchaseCost ?? ""}
                placeholder="0.00"
              />
            </label>

            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Currency</span>
              <Input
                name="currencyCode"
                defaultValue={asset?.currencyCode ?? "TTD"}
                maxLength={3}
              />
            </label>
          </>
        ) : null}

        <label className="grid gap-1.5 text-sm md:col-span-2">
          <span className="font-medium">Storage location</span>
          <select
            name="locationId"
            defaultValue={asset?.locationId ?? ""}
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            <option value="">Not set</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name} ({location.code})
              </option>
            ))}
          </select>
        </label>

        {departments.length > 0 ? (
          <label className="grid gap-1.5 text-sm md:col-span-2">
            <span className="font-medium">Responsible department</span>
            <select
              name="responsibleDepartmentId"
              defaultValue={asset?.responsibleDepartmentId ?? ""}
              className="h-9 rounded-md border border-input bg-transparent px-3"
            >
              <option value="">Not set</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">
              The department accountable for this asset. Moving it to another department is checked
              against your access on both sides.
            </span>
          </label>
        ) : null}

        <label className="grid gap-1.5 text-sm md:col-span-2">
          <span className="font-medium">Description</span>
          <Textarea
            name="description"
            defaultValue={asset?.description ?? ""}
            rows={2}
          />
        </label>

        <label className="grid gap-1.5 text-sm md:col-span-2">
          <span className="font-medium">Notes</span>
          <Textarea name="notes" defaultValue={asset?.notes ?? ""} rows={3} />
        </label>
      </section>

      {selectedCategory && selectedCategory.fields.length > 0 ? (
        <section className="mt-6 grid gap-5 md:grid-cols-2" data-testid="asset-category-fields">
          <h2 className="text-sm font-semibold md:col-span-2">
            {selectedCategory.name} details
          </h2>
          {selectedCategory.fields.map((field) => (
            <AttributeInput
              // Remount when the category changes so values don't carry over.
              key={`${selectedCategory.id}:${field.key}`}
              field={field}
              value={asset?.attributes?.[field.key]}
            />
          ))}
        </section>
      ) : null}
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
