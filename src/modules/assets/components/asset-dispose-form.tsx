"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/src/components/app/link";
import { todayIsoDate } from "@/src/lib/today";
import { Textarea } from "@/components/ui/textarea";
import {
  disposeAsset,
  type AssetFormState,
} from "@/src/modules/assets/actions/manage-asset";
import { ASSET_DISPOSAL_STATUSES } from "@/src/modules/assets/lib/asset-loan";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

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
  suppliesLeft = [],
}: {
  /** Stocked supplies no other machine takes (consumables). */
  suppliesLeft?: { id: string; name: string; onHand: number }[];
  assetId: string;
  isAssigned: boolean;
  pairedChildCount?: number;
  alwaysOpen?: boolean;
  onCancel?: () => void;
  hideChrome?: boolean;
}) {
  const [open, setOpen] = useState(alwaysOpen);
  const [state, formAction, pending] = useActionState(disposeAsset, initialState);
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
    <form action={formAction} className="grid gap-3">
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
      {suppliesLeft.length ? (
        <div className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2 text-sm" data-testid="dispose-supplies-left">
          <p className="font-medium">No other machine takes these supplies</p>
          <ul className="mt-1 space-y-0.5">
            {suppliesLeft.map((s) => (
              <li key={s.id}>
                <Link href={`/assets/consumables/${s.id}`} className="hover:underline">
                  {s.name}
                </Link>{" "}
                <span className="text-muted-foreground">· {s.onHand} in stock</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-foreground">Link them to another machine, return them to the supplier, or write them off.</p>
        </div>
      ) : null}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirmDispose"
          value="yes"
          required
          className="mt-1"
        />
        <span>
          I confirm this status change. Disposed assets cannot be assigned
          without a separate reactivation path.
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
