"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDateTime } from "@/src/lib/format";
import {
  acknowledgeAssetReceipt,
  reportAssetDamage,
  type EssAssetFormState,
} from "@/src/modules/assets/actions/ess-asset-actions";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ESS_DAMAGE_CONDITIONS } from "@/src/modules/assets/lib/ess-asset-actions-policy";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idleState: EssAssetFormState = {
  status: "idle",
  message: "",
};

export function EssAssetActionsPanel({
  assetId,
  receiptAcknowledgedAt,
  canAcknowledge,
  canReportDamage,
  currentCondition,
}: {
  assetId: string;
  receiptAcknowledgedAt: string | null;
  canAcknowledge: boolean;
  canReportDamage: boolean;
  currentCondition: string;
}) {
  const [damageOpen, setDamageOpen] = useState(false);
  const [ackState, ackAction, ackPending] = useKeepValuesFormAction(
    acknowledgeAssetReceipt,
    idleState, { resetOnSuccess: true },
  );
  const [damageState, damageAction, damagePending] = useKeepValuesFormAction(
    reportAssetDamage,
    idleState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (ackState.status === "success") {
      toast.success(ackState.message);
    } else if (ackState.status === "error" && ackState.message) {
      toast.error(ackState.message);
    }
  }, [ackState]);

  useEffect(() => {
    if (damageState.status === "success") {
      toast.success(damageState.message);
      setDamageOpen(false);
    } else if (damageState.status === "error" && damageState.message) {
      toast.error(damageState.message);
    }
  }, [damageState]);

  if (!canAcknowledge && !canReportDamage && !receiptAcknowledgedAt) {
    return null;
  }

  return (
    <section className="space-y-4 rounded-xl border border-border/70 bg-background/60 p-5">
      <div className="space-y-1">
        <SectionHeading>Your custody actions</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Confirm you received this equipment, or report damage while it is
          assigned to you.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {receiptAcknowledgedAt ? (
          <p className="text-sm text-muted-foreground">
            Receipt acknowledged{" "}
            <span className="font-medium text-foreground">
              {formatDisplayDateTime(receiptAcknowledgedAt)}
            </span>
          </p>
        ) : canAcknowledge ? (
          <form onSubmit={ackAction}>
            <input type="hidden" name="assetId" value={assetId} />
            <Button type="submit" disabled={ackPending}>
              {ackPending ? "Acknowledging…" : "Acknowledge receipt"}
            </Button>
          </form>
        ) : null}

        {canReportDamage ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setDamageOpen(true)}
          >
            Report damage
          </Button>
        ) : null}
      </div>

      <Dialog open={damageOpen} onOpenChange={setDamageOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Report damage</DialogTitle>
            <DialogDescription>
              Updates the asset condition for IT/HR. Custody stays with you
              unless they process a return.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={damageAction} className="space-y-4">
            <input type="hidden" name="assetId" value={assetId} />

            <div className="space-y-1.5">
              <label
                htmlFor="ess-damage-condition"
                className="text-sm font-medium"
              >
                Current condition
              </label>
              <select
                id="ess-damage-condition"
                name="condition"
                required
                defaultValue={
                  (ESS_DAMAGE_CONDITIONS as readonly string[]).includes(
                    currentCondition,
                  )
                    ? currentCondition
                    : "FAIR"
                }
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {ESS_DAMAGE_CONDITIONS.map((value) => (
                  <option key={value} value={value}>
                    {labelAssetEnum(value)}
                  </option>
                ))}
              </select>
              {damageState.fieldErrors?.condition ? (
                <p className="text-xs text-destructive">
                  {damageState.fieldErrors.condition}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="ess-damage-notes" className="text-sm font-medium">
                What happened?
              </label>
              <Textarea
                id="ess-damage-notes"
                name="notes"
                required
                minLength={8}
                rows={4}
                placeholder="Describe the damage, when you noticed it, and anything IT should know."
              />
              {damageState.fieldErrors?.notes ? (
                <p className="text-xs text-destructive">
                  {damageState.fieldErrors.notes}
                </p>
              ) : null}
            </div>

            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="markInRepair"
                className="mt-1 size-4 rounded border border-input"
              />
              <span>
                Mark as in repair
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Keeps the asset assigned to you and sets status to In repair
                  for IT.
                </span>
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDamageOpen(false)}
                disabled={damagePending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={damagePending}>
                {damagePending ? "Submitting…" : "Submit report"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
