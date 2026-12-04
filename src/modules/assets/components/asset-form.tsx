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
}: {
  asset?: AssetDetail | null;
  locations: AssetLocationOption[];
  /** Resubmitting a returned draft (new asset only). */
  draftId?: string;
}) {
  // A new asset is entered for review; a second person approves it, which
  // creates the record (owner decision, 3 Dec 2026).
  const action = asset ? updateAsset : (submitRecordDraft as unknown as typeof updateAsset);
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [assetType, setAssetType] = useState<AssetTypeValue>(
    asset?.assetType ?? "LAPTOP",
  );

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
    </form>
  );
}
