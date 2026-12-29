"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormSaveBar } from "@/src/components/layout/form-save-bar";
import { PageHeader } from "@/src/components/layout/page-header";
import type { AssetFormState } from "@/src/modules/assets/actions/manage-asset";
import { submitRecordDraft } from "@/src/modules/admin/actions/record-drafts";
import type { bulkReceiveAssets } from "@/src/modules/assets/actions/pair-and-bulk";
import type { AssetLocationOption } from "@/src/modules/assets/data/get-assets";
import type { ModelNameOptions } from "@/src/modules/assets/data/get-model-names";
import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { ModelNameFields } from "@/src/modules/assets/components/model-name-fields";
import { SerialLinesField } from "@/src/modules/assets/components/serial-lines-field";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  ASSET_TYPES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import { pageShellClassName } from "@/src/components/layout/page-shell";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { todayIsoDate } from "@/src/lib/today";

const initialState: AssetFormState = {
  status: "idle",
  message: "",
};

const BULK_MAX = 100;

export function AssetBulkReceiveForm({
  locations,
  draftId,
  initialPairAccessories = false,
  modelNames,
  supplierNames = [],
  like,
  notice,
  orderLineId,
}: {
  locations: AssetLocationOption[];
  /** The register's makes and models, suggested as you type. */
  modelNames: ModelNameOptions;
  /** The shared supplier register's names, suggested as you type. */
  supplierNames?: string[];
  /** "Add several of this model": that machine and the details it shares. */
  like?: { assetId: string; payload: DraftPayload } | null;
  notice?: ReactNode;
  /** Part of an order: what arrives is set against this line. */
  orderLineId?: string;
  /** Resubmitting a returned batch. */
  draftId?: string;
  /** A returned batch that paired accessories reopens with the box ticked. */
  initialPairAccessories?: boolean;
}) {
  // A batch is entered for review like a single asset; a second person on
  // the assets team approves it, which receives it (owner decision, 3 Dec 2026).
  // Values stay in the boxes when the batch comes back with something to fix.
  const [state, formAction, pending] = useKeepValuesFormAction(
    submitRecordDraft as unknown as typeof bulkReceiveAssets,
    initialState,
  );
  const [pairAccessories, setPairAccessories] = useState(initialPairAccessories);
  const [primarySerials, setPrimarySerials] = useState<string[]>([]);
  const today = todayIsoDate();
  const from = (key: string) => {
    const value = like?.payload[key];
    return typeof value === "string" ? value : undefined;
  };

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form
      onSubmit={formAction}
      className={pageShellClassName("md")}
      data-testid="bulk-receive-form"
    >
      <input type="hidden" name="draftKind" value="ASSET" />
      <input type="hidden" name="bulkReceive" value="1" />
      {draftId ? <input type="hidden" name="draftId" value={draftId} /> : null}
      {like ? <input type="hidden" name="likeAssetId" value={like.assetId} /> : null}
      {orderLineId ? <input type="hidden" name="orderLineId" value={orderLineId} /> : null}
      <PageHeader
        title="Bulk receive"
        description="Several of one model at once: enter the shared details once, then one serial number per line. Someone else on the assets team reviews the batch and approves it, which adds each one as Available. Optionally include paired accessories (for example monitors under desktops)."
        
      />

      {state.status === "error" ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {state.message}
        </div>
      ) : null}

      {notice}

      <section className="grid gap-4 md:grid-cols-2">
        <h2 className="text-sm font-semibold tracking-wide uppercase md:col-span-2">
          Primary items
        </h2>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Category</span>
          <select
            name="category"
            required
            defaultValue={from("category") ?? "COMPUTER_EQUIPMENT"}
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
            defaultValue={from("assetType") ?? "DESKTOP"}
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            {ASSET_TYPES.map((value) => (
              <option key={value} value={value}>
                {labelAssetEnum(value)}
              </option>
            ))}
          </select>
        </label>

        <ModelNameFields
          options={modelNames}
          makeLabel="Brand"
          defaultMake={from("manufacturer") ?? ""}
          defaultModel={from("modelName") ?? ""}
          modelPlaceholder="e.g. OptiPlex 7090"
          testIdPrefix="bulk-names"
        />

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Condition</span>
          <select
            name="condition"
            defaultValue="NEW"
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
          <span className="font-medium">Storage location</span>
          <select
            name="locationId"
            defaultValue=""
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

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Purchase date</span>
          <Input type="date" name="purchaseDate" defaultValue={today} />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Received date</span>
          <Input type="date" name="receivedDate" defaultValue={today} />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Warranty ends</span>
          <Input type="date" name="warrantyEndsOn" />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Supplier</span>
          <Input name="supplierName" list="bulk-supplier-names" autoComplete="off" defaultValue={from("supplierName") ?? ""} placeholder="Optional" />
          <datalist id="bulk-supplier-names">
            {supplierNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">PO / reference</span>
          <Input name="purchaseReference" placeholder="Optional" />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Cost mode</span>
          <select
            name="costMode"
            defaultValue="each"
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            <option value="each">Amount is per unit</option>
            <option value="total">Amount is total for the batch</option>
          </select>
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Purchase cost</span>
          <Input
            name="purchaseCost"
            inputMode="decimal"
            defaultValue={from("purchaseCost") ?? ""}
            placeholder="e.g. 0.00"
          />
        </label>

        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Currency</span>
          <Input name="currencyCode" defaultValue={from("currencyCode") ?? "TTD"} maxLength={3} />
        </label>

        <SerialLinesField
          name="serialNumbers"
          label="Serial numbers"
          required
          max={BULK_MAX}
          placeholder={"One serial per line\nABC123\nABC124\n…"}
          hint="Type, paste a column from a spreadsheet, or scan each one. Up to 100; each becomes its own Available asset."
          draftId={draftId}
          onSerialsChange={setPrimarySerials}
          testId="bulk-serials"
        />

        <label className="grid gap-1.5 text-sm md:col-span-2">
          <span className="font-medium">Notes</span>
          <Textarea name="notes" rows={2} />
        </label>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={pairAccessories}
              onChange={(event) => setPairAccessories(event.target.checked)}
            />
            Also receive paired accessories (same count, paired 1:1 in order)
          </label>
          <input
            type="hidden"
            name="pairAccessories"
            value={pairAccessories ? "1" : "0"}
          />
        </div>

        {pairAccessories ? (
          <>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Accessory category</span>
              <select
                name="accessoryCategory"
                defaultValue="COMPUTER_EQUIPMENT"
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
              <span className="font-medium">Accessory type</span>
              <select
                name="accessoryType"
                defaultValue="MONITOR"
                className="h-9 rounded-md border border-input bg-transparent px-3"
              >
                {ASSET_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {labelAssetEnum(value)}
                  </option>
                ))}
              </select>
            </label>

            <ModelNameFields
              options={modelNames}
              makeName="accessoryManufacturer"
              modelName="accessoryModelName"
              makeLabel="Accessory brand"
              modelLabel="Accessory model"
              makePlaceholder="Defaults to primary brand"
              modelPlaceholder="Defaults to primary model"
              testIdPrefix="bulk-accessory-names"
            />

            <SerialLinesField
              name="accessorySerialNumbers"
              label="Accessory serial numbers"
              required={pairAccessories}
              max={BULK_MAX}
              placeholder="Same number of lines as primary serials, matching order"
              otherSerials={primarySerials}
              expectedCount={primarySerials.length}
              draftId={draftId}
              testId="bulk-accessory-serials"
            />
          </>
        ) : null}
      </section>
    <FormSaveBar state={state} cancelHref="/assets">
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Sending…" : "Submit for review"}
            </Button>
          </FormSaveBar>
</form>
  );
}
