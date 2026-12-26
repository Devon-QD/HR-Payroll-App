"use client";

import { humanizeEnum } from "@/src/lib/format";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  runGratuityMonthlyAccrualPost,
  type GratuityAccrualFormState,
} from "@/src/modules/payroll/actions/manage-gratuity-accruals";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  approveGratuitySettlement,
  correctGratuityTaxRemittance,
  markGratuityTaxRemitted,
  recalculateGratuitySettlement,
  scheduleGratuitySettlement,
  undoGratuityTaxRemitted,
  voidGratuitySettlement,
  type GratuitySettlementFormState,
} from "@/src/modules/payroll/actions/manage-gratuity-settlement";
import { EarlyExitGratuityForm } from "@/src/modules/payroll/components/early-exit-gratuity-form";
import { canUndoGratuityApproval } from "@/src/modules/payroll/lib/gratuity-undo";
import { UndoGratuityApproval } from "@/src/modules/payroll/components/undo-gratuity-approval";
import type { EarlyExitGratuity } from "@/src/modules/payroll/lib/gratuity-early-exit";
import type { DraftPayRunForGratuity } from "@/src/modules/payroll/data/get-gratuity-settlements";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: GratuitySettlementFormState = {
  status: "idle",
  message: "",
};

const accrualIdle: GratuityAccrualFormState = {
  status: "idle",
  message: "",
};

export function SettlementActionForm({
  action,
  children,
  hidden,
  className,
}: {
  action: (
    prev: GratuitySettlementFormState,
    formData: FormData,
  ) => Promise<GratuitySettlementFormState>;
  children: React.ReactNode;
  hidden: Record<string, string>;
  className?: string;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(action, idle, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    } else if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction} className={className ?? "inline-flex"}>
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}

export function UnpaidRowActions({
  row,
  draftPayRuns,
}: {
  row: {
    contractId: string;
    settlementId: string | null;
    status: string;
    employeeName: string;
    onPayRun: boolean;
    taxRemittance: { reference: string | null; remittedAt: string | null } | null;
    earlyExit: { choice: EarlyExitGratuity | null } | null;
  };
  draftPayRuns: DraftPayRunForGratuity[];
}) {
  const canApprove =
    row.settlementId != null &&
    (!row.earlyExit || row.earlyExit.choice === "TIME_WORKED") &&
    (row.status === "CALCULATED" || row.status === "ESTIMATED");
  const canSchedule =
    row.settlementId != null && row.status === "APPROVED";
  const canVoid =
    row.settlementId != null &&
            row.status !== "PAID" &&
            row.status !== "VOID" &&
            row.status !== "PENDING_ESTIMATE";

  return (
    <div className="flex flex-col gap-1.5">
      {canUndoGratuityApproval(row.status) && row.settlementId ? (
        <>
          <UndoGratuityApproval settlementId={row.settlementId} employeeName={row.employeeName} onPayRun={row.onPayRun} />
          {/* Tax paid over before the pay run was deleted: undo that first. */}
          {row.taxRemittance ? <RemittedCorrectForm settlementId={row.settlementId} {...row.taxRemittance} /> : null}
        </>
      ) : row.earlyExit ? (
        <EarlyExitGratuityForm
          key={row.earlyExit.choice ?? "none-yet"}
          contractId={row.contractId}
          choice={row.earlyExit.choice}
          compact
        />
      ) : (
        <SettlementActionForm
          action={recalculateGratuitySettlement}
          hidden={{ contractId: row.contractId }}
        >
          <Button type="submit" size="sm" variant="outline">
            Recalc
          </Button>
        </SettlementActionForm>
      )}

      {canApprove && row.settlementId ? (
        <SettlementActionForm
          action={approveGratuitySettlement}
          hidden={{ settlementId: row.settlementId }}
        >
          <Button type="submit" size="sm">
            Approve
          </Button>
        </SettlementActionForm>
      ) : null}

      {canSchedule && row.settlementId ? (
        <SettlementActionForm
          action={scheduleGratuitySettlement}
          hidden={{ settlementId: row.settlementId }}
          className="flex flex-col gap-1"
        >
          <select
            name="payRunId"
            required
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            defaultValue=""
          >
            <option value="" disabled>
              Draft pay run…
            </option>
            {draftPayRuns.map((run) => (
              <option key={run.id} value={run.id}>
                {run.runNumber} · {humanizeEnum(run.runKind)} · {run.periodName}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" variant="secondary">
            Schedule
          </Button>
        </SettlementActionForm>
      ) : null}

      {canVoid && row.settlementId ? (
        <SettlementActionForm
          action={voidGratuitySettlement}
          hidden={{ settlementId: row.settlementId }}
          className="flex flex-col gap-1"
        >
          <Input
            name="reason"
            placeholder="Void reason"
            required
            className="h-8 text-xs"
          />
          <Button type="submit" size="sm" variant="destructive">
            Void
          </Button>
        </SettlementActionForm>
      ) : null}
    </div>
  );
}

export function PaidRemitForm({ settlementId }: { settlementId: string }) {
  return (
    <SettlementActionForm
      action={markGratuityTaxRemitted}
      hidden={{ settlementId }}
      className="flex flex-col gap-1"
    >
      <Input
        name="reference"
        placeholder="Remittance ref"
        required
        className="h-8 text-xs"
      />
      <Button type="submit" size="sm" variant="outline">
        Mark remitted
      </Button>
    </SettlementActionForm>
  );
}

/** Toast from the action result: these forms can vanish on success. */
function useToastingAction(
  action: (
    prev: GratuitySettlementFormState,
    formData: FormData,
  ) => Promise<GratuitySettlementFormState>,
  onSuccess?: () => void,
) {
  return useActionState(
    async (previous: GratuitySettlementFormState, formData: FormData) => {
      const result = await action(previous, formData);
      if (result.status === "success") {
        toast.success(result.message);
        onSuccess?.();
      } else if (result.status === "error") {
        toast.error(result.message);
      }
      return result;
    },
    idle,
  );
}

/** Correct the reference/date of remitted gratuity tax, or undo the mark. */
export function RemittedCorrectForm({
  settlementId,
  reference,
  remittedAt,
}: {
  settlementId: string;
  reference: string | null;
  remittedAt: string | null;
}) {
  const [open, setOpen] = useState(false);
  const confirmSubmit = useConfirmSubmit();
  const [, correctAction, correctPending] = useToastingAction(
    correctGratuityTaxRemittance,
    () => setOpen(false),
  );
  const [, undoAction, undoPending] = useToastingAction(
    undoGratuityTaxRemitted,
    () => setOpen(false),
  );

  return (
    <div className="flex flex-col gap-1">
      {reference ? (
        <span className="text-xs text-muted-foreground">Ref: {reference}</span>
      ) : null}
      {!open ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 justify-start px-2 text-xs"
          onClick={() => setOpen(true)}
        >
          Correct or undo
        </Button>
      ) : (
        <div className="flex flex-col gap-2 rounded-md border border-border/70 p-2">
          <form action={correctAction} className="flex flex-col gap-1">
            <input type="hidden" name="settlementId" value={settlementId} />
            <Input
              name="reference"
              required
              defaultValue={reference ?? ""}
              aria-label="Remittance reference"
              className="h-8 text-xs"
            />
            <Input
              type="date"
              name="remittedOn"
              defaultValue={remittedAt ? remittedAt.slice(0, 10) : ""}
              aria-label="Remitted on"
              className="h-8 text-xs"
            />
            <Input
              name="reason"
              required
              placeholder="Why are you correcting it?"
              className="h-8 text-xs"
            />
            <Button type="submit" size="sm" disabled={correctPending}>
              {correctPending ? "Saving…" : "Save correction"}
            </Button>
          </form>
          <form
            action={undoAction}
            onSubmit={confirmSubmit.handler({
              title: "Undo \"remitted\" for this gratuity tax?",
              description:
                "It goes back to Pending so you can mark it again. The reference is kept, and this is recorded in the audit log.",
              confirmLabel: "Undo remitted",
              tone: "destructive",
            })}
            className="flex flex-col gap-1 border-t border-border/60 pt-2"
          >
            <input type="hidden" name="settlementId" value={settlementId} />
            <Input
              name="reason"
              required
              placeholder="Why are you undoing it?"
              className="h-8 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={undoPending}
            >
              {undoPending ? "Saving…" : "Undo remitted"}
            </Button>
          </form>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          {confirmSubmit.dialog}
        </div>
      )}
    </div>
  );
}

export function AccrualPostForm({ canManage }: { canManage: boolean }) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    runGratuityMonthlyAccrualPost,
    accrualIdle, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    } else if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  if (!canManage) {
    return null;
  }

  return (
    <form onSubmit={formAction}>
      <fieldset disabled={pending} className="contents">
        <Button type="submit" size="sm">
          Post this month&apos;s accruals
        </Button>
      </fieldset>
    </form>
  );
}
