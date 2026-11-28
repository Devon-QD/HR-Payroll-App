"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelVerificationCampaign,
  closeVerificationCampaign,
  createVerificationCampaign,
  reconcileVerificationLine,
  recordVerificationObservation,
  startVerificationCampaign,
  type VerificationFormState,
} from "@/src/modules/assets/actions/manage-verification";
import type { AssetLocationOption } from "@/src/modules/assets/data/get-assets";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  ASSET_TYPES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";

const initialState: VerificationFormState = {
  status: "idle",
  message: "",
};

function useActionToast(state: VerificationFormState) {
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success" && state.message) toast.success(state.message);
  }, [state]);
}

export function CreateVerificationCampaignForm({
  locations,
}: {
  locations: AssetLocationOption[];
}) {
  const [state, formAction, pending] = useActionState(
    createVerificationCampaign,
    initialState,
  );
  useActionToast(state);

  return (
    <form action={formAction} className="grid max-w-lg gap-3">
      <div>
        <label htmlFor="verification-name" className="text-xs text-muted-foreground">
          Campaign name
        </label>
        <Input
          id="verification-name"
          name="name"
          required
          placeholder="e.g. Q4 HQ floor walk"
          className="mt-1"
        />
      </div>
      <div>
        <label
          htmlFor="verification-scope-location"
          className="text-xs text-muted-foreground"
        >
          Scope location (optional)
        </label>
        <select
          id="verification-scope-location"
          name="scopeLocationId"
          className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          defaultValue=""
        >
          <option value="">All locations</option>
          {locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.code} — {location.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="verification-scope-category"
            className="text-xs text-muted-foreground"
          >
            Category (optional)
          </label>
          <select
            id="verification-scope-category"
            name="scopeCategory"
            className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            defaultValue=""
          >
            <option value="">All categories</option>
            {ASSET_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {labelAssetEnum(value)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="verification-scope-type"
            className="text-xs text-muted-foreground"
          >
            Type (optional)
          </label>
          <select
            id="verification-scope-type"
            name="scopeAssetType"
            className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            defaultValue=""
          >
            <option value="">All types</option>
            {ASSET_TYPES.map((value) => (
              <option key={value} value={value}>
                {labelAssetEnum(value)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="verification-notes" className="text-xs text-muted-foreground">
          Notes
        </label>
        <Textarea id="verification-notes" name="notes" rows={2} className="mt-1" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create draft"}
      </Button>
    </form>
  );
}

export function StartVerificationCampaignButton({
  campaignId,
}: {
  campaignId: string;
}) {
  const [state, formAction, pending] = useActionState(
    startVerificationCampaign,
    initialState,
  );
  useActionToast(state);

  return (
    <form action={formAction}>
      <input type="hidden" name="campaignId" value={campaignId} />
      <Button type="submit" disabled={pending}>
        {pending ? "Starting…" : "Start & snapshot"}
      </Button>
    </form>
  );
}

export function CloseVerificationCampaignButton({
  campaignId,
}: {
  campaignId: string;
}) {
  const [state, formAction, pending] = useActionState(
    closeVerificationCampaign,
    initialState,
  );
  useActionToast(state);

  return (
    <form action={formAction}>
      <input type="hidden" name="campaignId" value={campaignId} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Closing…" : "Close campaign"}
      </Button>
    </form>
  );
}

export function CancelVerificationCampaignButton({
  campaignId,
}: {
  campaignId: string;
}) {
  const [state, formAction, pending] = useActionState(
    cancelVerificationCampaign,
    initialState,
  );
  useActionToast(state);

  return (
    <form action={formAction}>
      <input type="hidden" name="campaignId" value={campaignId} />
      <Button type="submit" variant="ghost" disabled={pending}>
        {pending ? "Cancelling…" : "Cancel"}
      </Button>
    </form>
  );
}

export function RecordObservationForm({
  campaignId,
  assetId,
  compact = false,
}: {
  campaignId: string;
  assetId: string;
  compact?: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    recordVerificationObservation,
    initialState,
  );
  useActionToast(state);

  return (
    <form
      action={formAction}
      className={compact ? "grid gap-2" : "grid gap-3 sm:grid-cols-2"}
    >
      <input type="hidden" name="campaignId" value={campaignId} />
      <input type="hidden" name="assetId" value={assetId} />
      <div>
        <label className="text-xs text-muted-foreground" htmlFor={`obs-${assetId}`}>
          Observation
        </label>
        <select
          id={`obs-${assetId}`}
          name="observation"
          required
          defaultValue="OK"
          className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="OK">OK</option>
          <option value="DAMAGED">Damaged</option>
          <option value="MISSING">Missing</option>
          <option value="UNEXPECTED">Unexpected</option>
        </select>
      </div>
      <div>
        <label
          className="text-xs text-muted-foreground"
          htmlFor={`cond-${assetId}`}
        >
          Observed condition (if damaged)
        </label>
        <select
          id={`cond-${assetId}`}
          name="observedCondition"
          defaultValue=""
          className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="">—</option>
          {ASSET_CONDITIONS.map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </div>
      <div className={compact ? undefined : "sm:col-span-2"}>
        <label
          className="text-xs text-muted-foreground"
          htmlFor={`notes-${assetId}`}
        >
          Notes
        </label>
        <Input id={`notes-${assetId}`} name="observedNotes" className="mt-1" />
      </div>
      <div className={compact ? undefined : "sm:col-span-2"}>
        <Button type="submit" disabled={pending} size={compact ? "sm" : "default"}>
          {pending ? "Saving…" : "Save observation"}
        </Button>
        <p className="mt-1 text-xs text-muted-foreground">
          Saves to the campaign only — does not overwrite the register.
        </p>
      </div>
    </form>
  );
}

export function ReconcileLineForm({
  lineId,
  observation,
}: {
  lineId: string;
  observation: string;
}) {
  const [state, formAction, pending] = useActionState(
    reconcileVerificationLine,
    initialState,
  );
  useActionToast(state);

  const options =
    observation === "MISSING"
      ? [
          { value: "NONE", label: "Note only (no register change)" },
          { value: "MARK_LOST", label: "Mark asset LOST" },
        ]
      : observation === "DAMAGED"
        ? [
            { value: "NONE", label: "Note only (no register change)" },
            { value: "UPDATE_CONDITION", label: "Update condition only" },
            { value: "MARK_IN_REPAIR", label: "Mark IN_REPAIR (+ condition)" },
          ]
        : [{ value: "NONE", label: "Acknowledge (no register change)" }];

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="lineId" value={lineId} />
      <div>
        <label className="text-xs text-muted-foreground" htmlFor={`rec-${lineId}`}>
          Reconcile
        </label>
        <select
          id={`rec-${lineId}`}
          name="reconcileAction"
          required
          className="mt-1 flex h-9 min-w-[12rem] rounded-md border border-input bg-transparent px-3 text-sm"
          defaultValue={options[0]?.value}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Applying…" : "Apply"}
      </Button>
    </form>
  );
}
