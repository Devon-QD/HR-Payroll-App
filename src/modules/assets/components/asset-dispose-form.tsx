"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIsoDate } from "@/src/lib/today";
import { Textarea } from "@/components/ui/textarea";
import {
  disposeAsset,
  reinstateAsset,
  type AssetFormState,
} from "@/src/modules/assets/actions/manage-asset";
import { ASSET_DISPOSAL_STATUSES } from "@/src/modules/assets/lib/asset-loan";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: AssetFormState = {
  status: "idle",
  message: "",
};

/**
 * Guided disposal / lost / stolen — confirmation + audit; preserves movement history.
 */
export function AssetDisposeForm({
  assetId,
  isAssigned,
  pairedChildCount = 0,
  alwaysOpen = false,
  onCancel,
  hideChrome = false,
}: {
  assetId: string;
  isAssigned: boolean;
  pairedChildCount?: number;
  alwaysOpen?: boolean;
  onCancel?: () => void;
  hideChrome?: boolean;
}) {
  const [open, setOpen] = useState(alwaysOpen);
  const [state, formAction, pending] = useKeepValuesFormAction(disposeAsset, initialState, { resetOnSuccess: true });
  const today = todayIsoDate();
  const formOpen = alwaysOpen || open;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  if (!formOpen) {
    return (
      <div className="grid gap-2">
        {!hideChrome ? (
          <>
            <h3 className="text-[0.9375rem] font-semibold text-heading">
              Dispose / lost / stolen
            </h3>
            <p className="text-xs text-muted-foreground">
              Guided confirmation closes open custody and keeps the full
              movement history.
            </p>
          </>
        ) : null}
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Start disposal
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={formAction} className="grid gap-3">
      {!hideChrome ? (
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[0.9375rem] font-semibold text-heading">
            Dispose / lost / stolen
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (alwaysOpen) {
                onCancel?.();
              } else {
                setOpen(false);
              }
            }}
          >
            Cancel
          </Button>
        </div>
      ) : null}
      <input type="hidden" name="assetId" value={assetId} />
      <p className="text-xs text-muted-foreground">
        {isAssigned
          ? "Open custody will be closed on the disposal date. Assignment history stays on the asset."
          : "Marks this asset as terminal stock. History is preserved."}
        {pairedChildCount > 0
          ? ` ${pairedChildCount} paired item${pairedChildCount === 1 ? "" : "s"} will follow.`
          : ""}
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Outcome</span>
        <select
          name="disposalStatus"
          required
          defaultValue="RETIRED"
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          {ASSET_DISPOSAL_STATUSES.map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Effective date</span>
        <Input type="date" name="disposedAt" required defaultValue={today} />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Reason / notes</span>
        <Textarea
          name="notes"
          rows={3}
          required
          placeholder="e.g. End of life recycle · claim #123 · reported missing by…"
        />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirmDispose"
          value="yes"
          required
          className="mt-1"
        />
        <span>
          I confirm this status change. A disposed asset can&apos;t be issued
          until someone reinstates it.
        </span>
      </label>
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Saving…" : "Confirm disposal"}
        </Button>
        {hideChrome ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => onCancel?.()}
            disabled={pending}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * Bring a retired, lost or stolen asset back into stock with a reason.
 * History stays; a "Reinstated" line is added to it.
 */
export function AssetReinstateForm({
  assetId,
  currentStatus,
  pairedChildCount = 0,
  onCancel,
}: {
  assetId: string;
  currentStatus: string;
  pairedChildCount?: number;
  onCancel?: () => void;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(reinstateAsset, initialState, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction} className="grid gap-3" data-testid="asset-reinstate-form">
      <input type="hidden" name="assetId" value={assetId} />
      <p className="text-xs text-muted-foreground">
        This asset is marked {labelAssetEnum(currentStatus).toLowerCase()}. Reinstating puts it back in
        stock. Its custody history and the earlier disposal stay on the record.
        {pairedChildCount > 0
          ? ` ${pairedChildCount} paired item${pairedChildCount === 1 ? "" : "s"} will come back with it.`
          : ""}
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Put it back as</span>
        <select
          name="nextStatus"
          required
          defaultValue="AVAILABLE"
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          <option value="AVAILABLE">Available to issue</option>
          <option value="AWAITING_CHECK">Waiting for a check first</option>
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Why is it back?</span>
        <Textarea
          name="reason"
          rows={3}
          required
          minLength={3}
          placeholder="e.g. Found in the store room · marked retired by mistake"
        />
      </label>
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Reinstate asset"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onCancel?.()} disabled={pending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
