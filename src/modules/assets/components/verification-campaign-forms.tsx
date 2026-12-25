"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelVerificationCampaign,
  closeVerificationCampaign,
  createVerificationCampaign,
  reconcileVerificationLine,
  recordVerificationObservation,
  startVerificationCampaign,
  updateVerificationCampaign,
  type VerificationFormState,
} from "@/src/modules/assets/actions/manage-verification";
import type { AssetLocationOption } from "@/src/modules/assets/data/get-assets";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITIONS,
  ASSET_TYPES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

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
  const [state, formAction, pending] = useKeepValuesFormAction(
    createVerificationCampaign,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={formAction} className="grid max-w-lg gap-3">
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    startVerificationCampaign,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={formAction}>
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    closeVerificationCampaign,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={formAction}>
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    cancelVerificationCampaign,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form onSubmit={formAction}>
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    recordVerificationObservation,
    initialState, { resetOnSuccess: true },
  );
  useActionToast(state);

  return (
    <form
      onSubmit={formAction}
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    reconcileVerificationLine,
    initialState, { resetOnSuccess: true },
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
    <form onSubmit={formAction} className="flex flex-wrap items-end gap-2">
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

const SELECT_CLASS = "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";

/** Fix the name, notes or (before it starts) the scope of a campaign that has not finished. */
export function EditVerificationCampaignButton({
  campaign,
  locations,
}: {
  campaign: {
    id: string;
    name: string;
    notes: string | null;
    status: string;
    scopeLocationId: string | null;
    scopeCategory: string | null;
    scopeAssetType: string | null;
  };
  locations: AssetLocationOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useKeepValuesFormAction(async (previous: VerificationFormState, formData: FormData) => {
    const result = await updateVerificationCampaign(previous, formData);
    if (result.status === "success") {
      setOpen(false);
      router.refresh();
    }
    return result;
  }, initialState, { resetOnSuccess: true });
  useActionToast(state);
  const isDraft = campaign.status === "DRAFT";

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="verification-edit">
        <Pencil />
        Edit
      </Button>
      <Dialog open={open} onOpenChange={(next) => { if (!pending) setOpen(next); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit campaign</DialogTitle>
            <DialogDescription>
              {isDraft
                ? "Change anything set when it was created. The list of assets is taken when you start it."
                : "It has started, so the list of assets is fixed. You can still change the name and notes."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={formAction} className="grid gap-3">
            <input type="hidden" name="campaignId" value={campaign.id} />
            <div>
              <label htmlFor="verification-edit-name" className="text-xs text-muted-foreground">
                Campaign name
              </label>
              <Input id="verification-edit-name" name="name" required defaultValue={campaign.name} className="mt-1" />
            </div>
            {isDraft ? (
              <>
                <div>
                  <label htmlFor="verification-edit-location" className="text-xs text-muted-foreground">
                    Scope location (optional)
                  </label>
                  <select id="verification-edit-location" name="scopeLocationId" className={SELECT_CLASS} defaultValue={campaign.scopeLocationId ?? ""}>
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
                    <label htmlFor="verification-edit-category" className="text-xs text-muted-foreground">
                      Category (optional)
                    </label>
                    <select id="verification-edit-category" name="scopeCategory" className={SELECT_CLASS} defaultValue={campaign.scopeCategory ?? ""}>
                      <option value="">All categories</option>
                      {ASSET_CATEGORIES.map((value) => (
                        <option key={value} value={value}>
                          {labelAssetEnum(value)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="verification-edit-type" className="text-xs text-muted-foreground">
                      Type (optional)
                    </label>
                    <select id="verification-edit-type" name="scopeAssetType" className={SELECT_CLASS} defaultValue={campaign.scopeAssetType ?? ""}>
                      <option value="">All types</option>
                      {ASSET_TYPES.map((value) => (
                        <option key={value} value={value}>
                          {labelAssetEnum(value)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            ) : null}
            <div>
              <label htmlFor="verification-edit-notes" className="text-xs text-muted-foreground">
                Notes
              </label>
              <Textarea id="verification-edit-notes" name="notes" rows={2} defaultValue={campaign.notes ?? ""} className="mt-1" />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
