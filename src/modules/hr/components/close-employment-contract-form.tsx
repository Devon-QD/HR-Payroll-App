"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CircleStop } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  closeEmploymentContract,
  type CloseContractFormState,
} from "@/src/modules/hr/actions/close-employment-contract";
import type { EmploymentContractProfile } from "@/src/modules/hr/data/get-employment-contracts";
import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import { formatDisplayDate } from "@/src/lib/format";
import { isNonEmployeePayee } from "@/src/modules/hr/lib/workforce-category";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: CloseContractFormState = {
  status: "idle",
  message: "",
};

export function CloseEmploymentContractForm({
  contract,
  probationWarningDays,
}: {
  contract: EmploymentContractProfile;
  /** The organisation's probation warning window (Settings → Employment setup). */
  probationWarningDays: number;
}) {
  const nonEmployeePayee = isNonEmployeePayee(
    contract.employee.workforceCategory,
  );
  const probationStatus = resolveProbationStatus(
    contract.probationEndDate,
    undefined,
    contract.probationConfirmedOn !== null,
    probationWarningDays,
  );
  const closingAfterProbation =
    probationStatus.phase === "ended" || probationStatus.phase === "upcoming";
  const defaultEffectiveDate =
    closingAfterProbation && contract.probationEndDate
      ? contract.probationEndDate
      : (contract.endDate ?? "");
  const defaultClosureStatus = closingAfterProbation
    ? "TERMINATED"
    : "EXPIRED";
  const [state, action, pending] = useKeepValuesFormAction(
    closeEmploymentContract,
    initialState,
  );

  // Closing a payee engagement should mark them inactive so they leave payroll
  // (payroll only includes ACTIVE / ON_LEAVE with a current ACTIVE contract).
  const [updateEmployeeStatus, setUpdateEmployeeStatus] =
    useState(nonEmployeePayee || closingAfterProbation);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={action}>
      <PageShell>
      <input type="hidden" name="employeeId" value={contract.employee.id} />

      <input type="hidden" name="contractId" value={contract.id} />

      <input type="hidden" name="updatedAt" value={contract.updatedAt} />

      <PeoplePageHeader
        title="Close employment contract"
        description={`${contract.employee.firstName} ${contract.employee.lastName} · ${contract.employee.employeeNumber}`}
        actions={
          <FormPageActions
            cancelHref={`/people/employees/${contract.employee.id}/contracts/${contract.id}`}
          >
            <Button type="submit" variant="destructive" disabled={pending}>
              <CircleStop />
              {pending ? "Closing…" : "Close contract"}
            </Button>
          </FormPageActions>
        }
      />

      {state.status !== "idle" && (
        <div
          role="alert"
          className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {state.message}
        </div>
      )}

      <section>
        <h2 className="mb-4 text-[0.9375rem] font-semibold text-heading">
          Closure information
        </h2>

        {closingAfterProbation && contract.probationEndDate ? (
          <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-muted-foreground">
            Probation
            {probationStatus.phase === "ended" ? " ended" : " ends"}{" "}
            {formatDisplayDate(contract.probationEndDate)}. Effective date
            defaults to the probation end — change it if needed. The contract
            closes as soon as you save, even if the date is later. To keep the
            person until their last day, use{" "}
            <Link
              href={probationDecisionHref(contract.employee.id, contract.id)}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Probation decision
            </Link>{" "}
            instead.
          </p>
        ) : null}

        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="closureStatus" className="text-sm font-medium">
              Closure type
            </label>

            <select
              id="closureStatus"
              name="closureStatus"
              defaultValue={defaultClosureStatus}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              required
            >
              <option value="EXPIRED">Contract completed or expired</option>
              <option value="TERMINATED">Contract terminated</option>
              <option value="CANCELLED">Contract cancelled</option>
            </select>
          </div>

          <div>
            <label htmlFor="effectiveDate" className="text-sm font-medium">
              Effective date
            </label>

            <Input
              id="effectiveDate"
              name="effectiveDate"
              type="date"
              min={contract.startDate}
              defaultValue={defaultEffectiveDate}
              className="mt-2"
              required
            />
          </div>

          <div>
            <label htmlFor="documentReference" className="text-sm font-medium">
              Document reference
            </label>

            <Input
              id="documentReference"
              name="documentReference"
              defaultValue={contract.documentReference ?? ""}
              className="mt-2"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="terminationReason" className="text-sm font-medium">
              Closure or termination reason
            </label>

            <Textarea
              id="terminationReason"
              name="terminationReason"
              rows={4}
              className="mt-2"
            />
          </div>

          <label className="flex items-center gap-3 md:col-span-2">
            <input
              type="checkbox"
              name="updateEmployeeStatus"
              checked={updateEmployeeStatus}
              onChange={(event) =>
                setUpdateEmployeeStatus(event.target.checked)
              }
              className="size-4"
            />

            <span className="text-sm font-medium">
              Update employment status
              {nonEmployeePayee
                ? " (recommended — marks the payee inactive)"
                : ""}
            </span>
          </label>

          {nonEmployeePayee ? (
            <p className="md:col-span-2 text-xs text-muted-foreground">
              Closing the contract already removes the current ACTIVE engagement
              from payroll. Setting status to Inactive also excludes them from
              active workforce lists.
            </p>
          ) : null}

          {updateEmployeeStatus && (
            <div>
              <label htmlFor="employeeStatus" className="text-sm font-medium">
                New status
              </label>

              <select
                id="employeeStatus"
                name="employeeStatus"
                defaultValue="INACTIVE"
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                required
              >
                <option value="INACTIVE">Inactive</option>
                <option value="TERMINATED">Terminated</option>
                <option value="RETIRED">Retired</option>
                <option value="ON_LEAVE">On leave</option>
              </select>
            </div>
          )}

          <label className="flex items-start gap-3 border-t border-border pt-5 md:col-span-2">
            <input
              type="checkbox"
              name="confirmed"
              className="mt-0.5 size-4"
              required
            />

            <span className="text-sm">
              I confirm that this contract should be closed. This record will
              remain in contract history and will no longer be marked as
              current.
            </span>
          </label>
        </div>
      </section>
      </PageShell>
    </form>
  );
}
