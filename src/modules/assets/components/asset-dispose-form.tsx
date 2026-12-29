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
import { DISPOSAL_OUTCOME_LABELS, DISPOSAL_OUTCOMES, DISPOSAL_REASON_LABELS, DISPOSAL_REASONS } from "@/src/modules/assets/lib/asset-lifetime";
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
  const [reason, setReason] = useState("");
  const [outcome, setOutcome] = useState("");
  const gone = reason === "LOST" || reason === "STOLEN";
  const needsNote = gone || reason === "OTHER";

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
              No longer used
            </h3>
            <p className="text-xs text-muted-foreground">
              Retired, lost or stolen. Its history stays.
            </p>
          </>
        ) : null}
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Mark as no longer used
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={formAction} className="grid gap-3">
      {!hideChrome ? (
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[0.9375rem] font-semibold text-heading">
            No longer used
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
          ? "It comes off the person who has it, on the date below. Its history stays."
          : "Its history stays on the record."}
        {pairedChildCount > 0
          ? ` ${pairedChildCount} paired item${pairedChildCount === 1 ? "" : "s"} will follow.`
          : ""}
      </p>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Why is it no longer used?</span>
        <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 rounded-md border border-input bg-transparent px-3">
          <option value="" disabled>
            Choose a reason
          </option>
          {DISPOSAL_REASONS.map((value) => (
            <option key={value} value={value}>
              {DISPOSAL_REASON_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      {gone ? null : (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">What happened to it?</span>
          <select name="outcome" required value={outcome} onChange={(e) => setOutcome(e.target.value)} className="h-9 rounded-md border border-input bg-transparent px-3">
            <option value="" disabled>
              Choose one
            </option>
            {DISPOSAL_OUTCOMES.map((value) => (
              <option key={value} value={value}>
                {DISPOSAL_OUTCOME_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      )}
      {!gone && outcome === "SOLD" ? (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">
            Money received <span className="font-normal text-muted-foreground">(if known)</span>
          </span>
          <Input name="proceeds" inputMode="decimal" placeholder="0.00" autoComplete="off" />
        </label>
      ) : null}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">{gone ? "When was it found to be missing?" : "Last day of use"}</span>
        <Input type="date" name="disposedAt" required defaultValue={today} max={today} />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Note {needsNote ? null : <span className="font-normal text-muted-foreground">(optional)</span>}
        </span>
        <Textarea name="notes" rows={2} required={needsNote} minLength={needsNote ? 3 : undefined} placeholder={gone ? "e.g. Police report number, who reported it" : undefined} />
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
          This is right. It can&apos;t be given out again unless someone puts it
          back in use.
        </span>
      </label>
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Saving…" : "Save"}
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
