"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import type { DidStep } from "@/src/lib/who-did-what";
import { useActionState, useEffect } from "react";
import { Check, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  decideStatutoryOverride,
  deleteStatutoryOverride,
  requestStatutoryOverride,
  submitStatutoryOverrideForApproval,
  type StatutoryOverrideFormState,
} from "@/src/modules/payroll/actions/manage-statutory-overrides";
import { MoneyAmount } from "@/src/components/money-amount";

const requestInitial: StatutoryOverrideFormState = {
  status: "idle",
  message: "",
};

const decideInitial: StatutoryOverrideFormState = {
  status: "idle",
  message: "",
};

type OverrideRow = {
  id: string;
  taxYear: number;
  periodEnd: string;
  payeAmount: string | null;
  nisEmployeeAmount: string | null;
  healthSurchargeAmount: string | null;
  reason: string;
  applyScope?: string;
  status: string;
  rejectedReason: string | null;
  people: DidStep[];
  updatedAt: string;
};

function statusVariant(
  status: string,
): "secondary" | "warning" | "success" | "destructive" | "outline" {
  switch (status) {
    case "APPROVED":
    case "APPLIED":
      return "success";
    case "PENDING_APPROVAL":
      return "warning";
    case "REJECTED":
    case "CANCELLED":
      return "destructive";
    default:
      return "secondary";
  }
}

function applyScopeLabel(scope: string | undefined): string {
  switch (scope) {
    case "THROUGH_YEAR_END":
      return "Through year end";
    case "THROUGH_CONTRACT_END":
      return "Through contract end";
    case "THIS_PERIOD":
    default:
      return "This month";
  }
}

function RequestOverrideForm({
  employeeId,
  canRequest,
  employmentEndDate,
  taxYear,
}: {
  employeeId: string;
  canRequest: boolean;
  employmentEndDate: string | null;
  taxYear: number;
}) {
  const [state, formAction, pending] = useActionState(
    requestStatutoryOverride,
    requestInitial,
  );

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  if (!canRequest) {
    return null;
  }

  const yearEnd = `${taxYear}-12-31`;
  const contractEndsBeforeYearEnd =
    employmentEndDate != null && employmentEndDate < yearEnd;

  return (
    <form
      action={formAction}
      className="grid gap-3 rounded-md border border-border/70 p-4 md:grid-cols-2"
    >
      <input type="hidden" name="employeeId" value={employeeId} />
      <div className="space-y-1.5 md:col-span-2">
        <p className="text-sm font-medium">Request period override</p>
        <p className="text-xs text-muted-foreground">
          Maker-checker: save a draft or submit for approval. Amounts replace
          calculated PAYE / NIS / Health for the selected duration. For a
          prior-month error already paid by bank, set this month&apos;s absolute
          amount to <span className="font-medium">normal ± catch-up</span>{" "}
          (overrides cannot go below 0 — large refunds need a CORRECTION run).
        </p>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground" htmlFor="periodEnd">
          Period end (start month)
        </label>
        <Input id="periodEnd" name="periodEnd" type="date" required />
        {state.fieldErrors?.periodEnd ? (
          <p className="text-xs text-destructive">
            {state.fieldErrors.periodEnd}
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <p className="text-xs text-muted-foreground">Applies to</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 p-3 text-sm has-[:checked]:border-foreground/40 has-[:checked]:bg-muted/40">
            <input
              type="radio"
              name="applyScope"
              value="THIS_PERIOD"
              defaultChecked
              className="mt-1"
            />
            <span>
              <span className="font-medium">This month only</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Only the period end you select.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 p-3 text-sm has-[:checked]:border-foreground/40 has-[:checked]:bg-muted/40">
            <input
              type="radio"
              name="applyScope"
              value="THROUGH_YEAR_END"
              className="mt-1"
            />
            <span>
              <span className="font-medium">Through year end</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Remaining open months through {yearEnd}
                {contractEndsBeforeYearEnd
                  ? " (stops at employment end if earlier)."
                  : "."}
              </span>
            </span>
          </label>
          <label
            className={`flex items-start gap-2 rounded-md border border-border/70 p-3 text-sm has-[:checked]:border-foreground/40 has-[:checked]:bg-muted/40 ${
              employmentEndDate
                ? "cursor-pointer"
                : "cursor-not-allowed opacity-60"
            }`}
          >
            <input
              type="radio"
              name="applyScope"
              value="THROUGH_CONTRACT_END"
              className="mt-1"
              disabled={!employmentEndDate}
            />
            <span>
              <span className="font-medium">Through contract end</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {employmentEndDate
                  ? `Remaining open months through employment end ${employmentEndDate}.`
                  : "Set a contract / employment end date to use this option."}
              </span>
            </span>
          </label>
        </div>
        {state.fieldErrors?.applyScope ? (
          <p className="text-xs text-destructive">
            {state.fieldErrors.applyScope}
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground" htmlFor="payeAmount">
          PAYE amount
        </label>
        <Input
          id="payeAmount"
          name="payeAmount"
          inputMode="decimal"
          placeholder="Optional"
        />
        {state.fieldErrors?.payeAmount ? (
          <p className="text-xs text-destructive">
            {state.fieldErrors.payeAmount}
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <label
          className="text-xs text-muted-foreground"
          htmlFor="nisEmployeeAmount"
        >
          NIS (employee)
        </label>
        <Input
          id="nisEmployeeAmount"
          name="nisEmployeeAmount"
          inputMode="decimal"
          placeholder="Optional"
        />
      </div>
      <div className="space-y-1.5">
        <label
          className="text-xs text-muted-foreground"
          htmlFor="healthSurchargeAmount"
        >
          Health surcharge
        </label>
        <Input
          id="healthSurchargeAmount"
          name="healthSurchargeAmount"
          inputMode="decimal"
          placeholder="Optional"
        />
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <label className="text-xs text-muted-foreground" htmlFor="reason">
          Reason
        </label>
        <Textarea
          id="reason"
          name="reason"
          rows={2}
          required
          placeholder="IRD instruction / correction detail"
        />
        {state.fieldErrors?.reason ? (
          <p className="text-xs text-destructive">{state.fieldErrors.reason}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="submitForApproval" defaultChecked />
          Submit for approval (notifies approvers)
        </label>
        <Button type="submit" disabled={pending} size="sm">
          <Save className="size-4" />
          {pending ? "Saving…" : "Save override"}
        </Button>
      </div>
    </form>
  );
}

function SubmitDraftOverrideForm({
  overrideId,
  canRequest,
}: {
  overrideId: string;
  canRequest: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    submitStatutoryOverrideForApproval,
    decideInitial,
  );

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  if (!canRequest) {
    return null;
  }

  return (
    <form action={formAction} className="mt-2">
      <input type="hidden" name="overrideId" value={overrideId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Submitting…" : "Submit for approval"}
      </Button>
    </form>
  );
}

function DecideOverrideForm({
  overrideId,
  canDecide,
}: {
  overrideId: string;
  canDecide: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    decideStatutoryOverride,
    decideInitial,
  );

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  if (!canDecide) {
    return null;
  }

  return (
    <form action={formAction} className="mt-2 flex flex-wrap items-end gap-2">
      <input type="hidden" name="overrideId" value={overrideId} />
      <div className="min-w-[12rem] flex-1 space-y-1">
        <label
          className="text-xs text-muted-foreground"
          htmlFor={`rejectedReason-${overrideId}`}
        >
          Reject reason (if rejecting)
        </label>
        <Input
          id={`rejectedReason-${overrideId}`}
          name="rejectedReason"
          placeholder="Optional"
        />
      </div>
      <Button
        type="submit"
        name="decision"
        value="approve"
        size="sm"
        disabled={pending}
      >
        <Check className="size-4" />
        Approve
      </Button>
      <Button
        type="submit"
        name="decision"
        value="reject"
        size="sm"
        variant="outline"
        disabled={pending}
      >
        <X className="size-4" />
        Reject
      </Button>
    </form>
  );
}

function DeleteOverrideForm({
  overrideId,
  periodEnd,
  status,
  canDelete,
}: {
  overrideId: string;
  periodEnd: string;
  status: string;
  canDelete: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    deleteStatutoryOverride,
    decideInitial,
  );
  const confirmSubmit = useConfirmSubmit();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  if (!canDelete || !deletionAllowed) {
    return null;
  }

  const isApplied = status === "APPROVED" || status === "APPLIED";

  return (
    <form
      action={formAction}
      className="mt-2"
      onSubmit={confirmSubmit.handler(
        isApplied
          ? {
              title: `Delete the ${status.replaceAll("_", " ").toLowerCase()} override for ${periodEnd}?`,
              description:
                "Open pay runs will recalculate without these amounts.",
              confirmLabel: "Delete override",
              tone: "destructive",
            }
          : {
              title: `Delete the override request for ${periodEnd}?`,
              description: "This cannot be undone.",
              confirmLabel: "Delete request",
              tone: "destructive",
            },
      )}
    >
      <input type="hidden" name="overrideId" value={overrideId} />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending}
        className="text-destructive hover:text-destructive"
      >
        <Trash2 className="size-4" />
        {pending ? "Deleting…" : "Delete"}
      </Button>
      {confirmSubmit.dialog}
    </form>
  );
}

export function EmployeeStatutoryOverridesPanel({
  employeeId,
  overrides,
  canRequest,
  canDecide,
  currency = "TTD",
  employmentEndDate = null,
  taxYear,
}: {
  employeeId: string;
  overrides: OverrideRow[];
  canRequest: boolean;
  canDecide: boolean;
  currency?: string;
  employmentEndDate?: string | null;
  taxYear: number;
}) {
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <SectionHeading>Statutory overrides</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Period-level PAYE / NIS / Health amount overrides with maker-checker
          approval. Choose this month, through year end, or through contract end
          when employment finishes before 31 Dec. Delete a row to remove an
          erroneous request or approved amount.
        </p>
      </div>

      <RequestOverrideForm
        employeeId={employeeId}
        canRequest={canRequest}
        employmentEndDate={employmentEndDate}
        taxYear={taxYear}
      />

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[48rem] text-left text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Period end</th>
              <th className="px-3 py-2 font-medium">Applies</th>
              <th className="px-3 py-2 font-medium">PAYE</th>
              <th className="px-3 py-2 font-medium">NIS</th>
              <th className="px-3 py-2 font-medium">Health</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Reason</th>
              <th className="px-3 py-2 font-medium"> </th>
            </tr>
          </thead>
          <tbody>
            {overrides.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-3 py-8 text-center text-muted-foreground"
                >
                  No overrides for this tax year.
                </td>
              </tr>
            ) : (
              overrides.map((row) => (
                <tr key={row.id} className="border-b align-top">
                  <td className="px-3 py-3 tabular-nums">{row.periodEnd}</td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {applyScopeLabel(row.applyScope)}
                  </td>
                  <td className="px-3 py-3">
                    {row.payeAmount != null ? (
                      <MoneyAmount
                        value={Number(row.payeAmount)}
                        currency={currency}
                        size="sm"
                        align="end"
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {row.nisEmployeeAmount != null ? (
                      <MoneyAmount
                        value={Number(row.nisEmployeeAmount)}
                        currency={currency}
                        size="sm"
                        align="end"
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {row.healthSurchargeAmount != null ? (
                      <MoneyAmount
                        value={Number(row.healthSurchargeAmount)}
                        currency={currency}
                        size="sm"
                        align="end"
                      />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Badge variant={statusVariant(row.status)}>
                      {row.status.replaceAll("_", " ")}
                    </Badge>
                    {row.status === "DRAFT" ? (
                      <SubmitDraftOverrideForm
                        overrideId={row.id}
                        canRequest={canRequest}
                      />
                    ) : null}
                    {row.status === "PENDING_APPROVAL" ? (
                      <DecideOverrideForm
                        overrideId={row.id}
                        canDecide={canDecide}
                      />
                    ) : null}
                    <WhoDidWhat stacked className="mt-1.5" steps={row.people} />
                    {row.rejectedReason ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.rejectedReason}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {row.reason}
                  </td>
                  <td className="px-3 py-3">
                    <DeleteOverrideForm
                      overrideId={row.id}
                      periodEnd={row.periodEnd}
                      status={row.status}
                      canDelete={canRequest}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
