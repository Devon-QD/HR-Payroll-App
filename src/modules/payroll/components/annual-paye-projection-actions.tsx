"use client";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { useEffect } from "react";
import { Check, RefreshCw, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  applyAnnualPayeProjectionToPayroll,
  approveAnnualPayeProjection,
  discardAnnualPayeProjection,
  saveAnnualPayeProjection,
  submitAnnualPayeProjectionForReview,
  type ProjectionActionState,
} from "@/src/modules/payroll/actions/manage-annual-paye-projection";
import { MoneyAmount } from "@/src/components/money-amount";
import type { SavedAnnualProjectionRow } from "@/src/modules/payroll/data/get-annual-paye-projections";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: ProjectionActionState = { status: "idle", message: "" };

function statusVariant(
  status: string,
): "secondary" | "warning" | "success" | "destructive" | "outline" {
  switch (status) {
    case "APPROVED":
      return "success";
    case "REVIEW_REQUIRED":
      return "warning";
    case "SUPERSEDED":
    case "REJECTED":
      return "destructive";
    default:
      return "secondary";
  }
}

function useToastOnState(state: ProjectionActionState) {
  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);
}

export function AnnualPayeProjectionActions({
  employeeId,
  taxYear,
  currency,
  savedProjections,
  canSave,
  canApprove,
  canApply,
}: {
  employeeId: string;
  taxYear: number;
  currency: string;
  savedProjections: SavedAnnualProjectionRow[];
  canSave: boolean;
  canApprove: boolean;
  canApply: boolean;
}) {
  const [saveState, saveAction, savePending] = useKeepValuesFormAction(
    saveAnnualPayeProjection,
    idle, { resetOnSuccess: true },
  );
  const [submitState, submitAction, submitPending] = useKeepValuesFormAction(
    submitAnnualPayeProjectionForReview,
    idle, { resetOnSuccess: true },
  );
  const [approveState, approveAction, approvePending] = useKeepValuesFormAction(
    approveAnnualPayeProjection,
    idle, { resetOnSuccess: true },
  );
  const [applyState, applyAction, applyPending] = useKeepValuesFormAction(
    applyAnnualPayeProjectionToPayroll,
    idle, { resetOnSuccess: true },
  );

  useToastOnState(saveState);
  useToastOnState(submitState);
  useToastOnState(approveState);
  useToastOnState(applyState);

  const confirmDiscard = useConfirmSubmit();
  // The discarded row vanishes on success, so toast from the result.
  const [, discardAction, discardPending] = useKeepValuesFormAction(
    async (previous: ProjectionActionState, formData: FormData) => {
      const result = await discardAnnualPayeProjection(previous, formData);
      if (result.status === "success") toast.success(result.message);
      else if (result.status === "error") toast.error(result.message);
      return result;
    },
    idle, { resetOnSuccess: true },
  );

  const latest = savedProjections[0] ?? null;
  const approved = savedProjections.find((row) => row.status === "APPROVED");

  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <SectionHeading>Projection versions</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Save a versioned worksheet, submit for review, then approve. Approving
          auto-applies the recommended PAYE as approved overrides for all
          remaining open periods (posted payslips are skipped) and recalculates
          draft pay runs. Maker-checker still applies on projection approve.
        </p>
      </div>

      {canSave ? (
        <form onSubmit={saveAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="employeeId" value={employeeId} />
          <input type="hidden" name="taxYear" value={taxYear} />
          <Button type="submit" size="sm" disabled={savePending}>
            <Save className="size-4" />
            {savePending ? "Saving…" : "Save projection version"}
          </Button>
        </form>
      ) : null}

      {savedProjections.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No saved projection versions yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Version</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">
                  Remaining tax
                </th>
                <th className="px-3 py-2 text-right font-medium">
                  PAYE / period
                </th>
                <th className="px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {savedProjections.map((row) => (
                <tr key={row.id} className="border-b align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-medium">v{row.version}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.calculationDate}
                    </p>
                  </td>
                  <td data-label="Status" className="px-3 py-2.5">
                    <Badge variant={statusVariant(row.status)}>
                      {row.status.replaceAll("_", " ")}
                    </Badge>
                    <WhoDidWhat stacked className="mt-1.5" steps={row.people} />
                    {row.appliedToPeriodEnd ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Last applied → {row.appliedToPeriodEnd}
                      </p>
                    ) : null}
                  </td>
                  <td data-label="Remaining tax" className="px-3 py-2.5 text-right">
                    <MoneyAmount
                      value={row.remainingTaxLiability}
                      currency={currency}
                      size="sm"
                      align="end"
                    />
                  </td>
                  <td data-label="PAYE / period" className="px-3 py-2.5 text-right">
                    {row.recommendedPayePerPeriod != null ? (
                      <MoneyAmount
                        value={row.recommendedPayePerPeriod}
                        currency={currency}
                        size="sm"
                        align="end"
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td data-label="Actions" className="px-3 py-2.5">
                    <div className="flex flex-col gap-2">
                      {canSave &&
                      (row.status === "CALCULATED" || row.status === "DRAFT") ? (
                        <form onSubmit={submitAction}>
                          <input type="hidden" name="projectionId" value={row.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={submitPending}
                          >
                            <Send className="size-4" />
                            Submit review
                          </Button>
                        </form>
                      ) : null}
                      {canApprove && row.status === "REVIEW_REQUIRED" ? (
                        <form onSubmit={approveAction}>
                          <input type="hidden" name="projectionId" value={row.id} />
                          <Button
                            type="submit"
                            size="sm"
                            disabled={approvePending}
                          >
                            <Check className="size-4" />
                            Approve
                          </Button>
                        </form>
                      ) : null}
                      {canApply &&
                      row.status === "APPROVED" &&
                      row.recommendedPayePerPeriod != null ? (
                        <form onSubmit={applyAction}>
                          <input type="hidden" name="projectionId" value={row.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={applyPending}
                          >
                            <RefreshCw className="size-4" />
                            {applyPending
                              ? "Re-applying…"
                              : "Re-apply to open periods"}
                          </Button>
                        </form>
                      ) : null}
                      {canSave &&
                      (row.status === "CALCULATED" ||
                        row.status === "DRAFT" ||
                        row.status === "REVIEW_REQUIRED") ? (
                        <form
                          
                          onSubmit={afterChecks(confirmDiscard.handler({
                            title: `Discard projection v${row.version}?`,
                            description:
                              "It has not been approved, so nothing changes in pay. It is removed from the list; the audit log keeps its figures.",
                            confirmLabel: "Discard draft",
                            tone: "destructive",
                          }), discardAction)}
                        >
                          <input type="hidden" name="projectionId" value={row.id} />
                          <Button
                            type="submit"
                            size="sm"
                            variant="ghost"
                            disabled={discardPending}
                          >
                            <Trash2 className="size-4" />
                            Discard draft
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {latest || approved ? (
        <p className="text-xs text-muted-foreground">
          {approved
            ? `Approved v${approved.version} is shown on payslips as projected tax-year position. Use Re-apply if open drafts need the amount again after a refresh.`
            : `Latest saved: v${latest?.version} (${latest?.status}).`}
        </p>
      ) : null}
      {confirmDiscard.dialog}
    </section>
  );
}
