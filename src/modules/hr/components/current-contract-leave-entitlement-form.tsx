"use client";

import { useEffect, useMemo, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  updateCurrentContractLeaveEntitlements,
  type ContractLeaveEntitlementFormState,
} from "@/src/modules/hr/actions/update-contract-leave-entitlements";
import {
  ContractLeaveEntitlementSection,
  ContractLeaveMilestoneFields,
} from "@/src/modules/hr/components/contract-leave-entitlement-section";
import {
  ContractLeaveYearGrid,
  type ContractLeaveYearGridRow,
} from "@/src/modules/hr/components/contract-leave-year-grid";
import { formatLeaveOverrideDays } from "@/src/modules/hr/lib/contract-leave-overrides";
import { splitContractIntoLeaveYears } from "@/src/modules/hr/lib/contract-leave-years";
import type { CurrentContractLeaveEntitlementData } from "@/src/modules/hr/data/get-contract-leave-balances";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ContractLeaveEntitlementFormState = {
  status: "idle",
  message: "",
};

function toGridRows(
  contract: CurrentContractLeaveEntitlementData,
): ContractLeaveYearGridRow[] {
  const periods = splitContractIntoLeaveYears(
    new Date(`${contract.startDate}T00:00:00.000Z`),
    contract.endDate
      ? new Date(`${contract.endDate}T00:00:00.000Z`)
      : null,
  );
  const storedByIndex = new Map(
    contract.leaveYears.map((year) => [year.yearIndex, year]),
  );

  return periods.map((period) => {
    const stored = storedByIndex.get(period.yearIndex);
    return {
      yearIndex: period.yearIndex,
      periodStart: period.periodStart.toISOString().slice(0, 10),
      periodEnd: period.periodEnd?.toISOString().slice(0, 10) ?? null,
      vacationDays:
        stored?.vacationDays != null
          ? formatLeaveOverrideDays(stored.vacationDays)
          : "",
      personalDays:
        stored?.personalDays != null
          ? formatLeaveOverrideDays(stored.personalDays)
          : "",
      additionalVacationDays:
        stored?.additionalVacationDays != null
          ? formatLeaveOverrideDays(stored.additionalVacationDays)
          : "",
      sickDays:
        stored?.sickDays != null
          ? formatLeaveOverrideDays(stored.sickDays)
          : "",
    };
  });
}

export function CurrentContractLeaveEntitlementForm({
  contract,
}: {
  contract: CurrentContractLeaveEntitlementData;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    updateCurrentContractLeaveEntitlements,
    initialState, { resetOnSuccess: true },
  );

  const initialVacation =
    contract.vacationLeaveDaysOverride != null
      ? formatLeaveOverrideDays(contract.vacationLeaveDaysOverride)
      : "";
  const initialVacationEnabled =
    contract.vacationLeaveDaysOverride == null
      ? true
      : Number(contract.vacationLeaveDaysOverride) > 0;

  const initialSick =
    contract.sickLeaveDaysOverride != null
      ? formatLeaveOverrideDays(contract.sickLeaveDaysOverride)
      : "";
  const initialSickEnabled =
    contract.sickLeaveDaysOverride == null
      ? true
      : Number(contract.sickLeaveDaysOverride) > 0;

  const [vacationLeaveEnabled, setVacationLeaveEnabled] = useState(
    initialVacationEnabled,
  );
  const [vacationLeaveDays, setVacationLeaveDays] = useState(initialVacation);
  const [sickLeaveEnabled, setSickLeaveEnabled] = useState(initialSickEnabled);
  const [sickLeaveDays, setSickLeaveDays] = useState(initialSick);
  const [leaveYears, setLeaveYears] = useState(() => toGridRows(contract));
  const [milestoneCompletedYears, setMilestoneCompletedYears] = useState(
    contract.leaveMilestoneCompletedYears != null
      ? String(contract.leaveMilestoneCompletedYears)
      : "",
  );
  const [milestoneAdditionalDays, setMilestoneAdditionalDays] = useState(
    contract.leaveMilestoneAdditionalDays != null
      ? formatLeaveOverrideDays(contract.leaveMilestoneAdditionalDays)
      : "",
  );

  const openEnded = contract.endDate == null;

  const periodKey = useMemo(
    () => `${contract.startDate}:${contract.endDate ?? ""}`,
    [contract.startDate, contract.endDate],
  );

  useEffect(() => {
    setLeaveYears(toGridRows(contract));
    // Re-sync year grid when the contract period identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- periodKey captures start/end
  }, [periodKey, contract.contractId]);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <ContractLeaveEntitlementSection
      description={
        <p>
          Updates the current contract
          {contract.contractNumber ? ` (${contract.contractNumber})` : ""}
          {openEnded
            ? ". Open-ended contracts can save year figures; leave balances are generated only when an end date exists."
            : " and recalculates leave balances. Taken and reserved days are preserved."}
        </p>
      }
    >
      <form onSubmit={formAction} className="grid max-w-4xl gap-4">
        <input type="hidden" name="employeeId" value={contract.employeeId} />
        <input type="hidden" name="contractId" value={contract.contractId} />

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="vacationLeaveEnabled"
            checked={vacationLeaveEnabled}
            onChange={(event) => setVacationLeaveEnabled(event.target.checked)}
            className="mt-0.5 size-4"
          />
          <span>
            <span className="block text-sm font-medium">
              Include vacation leave
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Contract-wide fallback when year vacation/additional cells are
              blank.
            </span>
          </span>
        </label>

        {vacationLeaveEnabled ? (
          <div>
            <FieldLabel htmlFor="vacationLeaveDays">
              Vacation leave (days)
            </FieldLabel>
            <Input
              id="vacationLeaveDays"
              name="vacationLeaveDays"
              type="number"
              min="0"
              step="0.01"
              className="mt-2 max-w-xs"
              value={vacationLeaveDays}
              onChange={(event) => setVacationLeaveDays(event.target.value)}
              required
            />
            {state.fieldErrors?.vacationLeaveDays ? (
              <FieldError>{state.fieldErrors.vacationLeaveDays}</FieldError>
            ) : (
              <FieldHint>
                Whole-contract override when year cells are blank.
              </FieldHint>
            )}
          </div>
        ) : (
          <input type="hidden" name="vacationLeaveDays" value="0" />
        )}

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="sickLeaveEnabled"
            checked={sickLeaveEnabled}
            onChange={(event) => setSickLeaveEnabled(event.target.checked)}
            className="mt-0.5 size-4"
          />
          <span>
            <span className="block text-sm font-medium">Include sick leave</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              Contract-wide fallback when year sick cells are blank.
            </span>
          </span>
        </label>

        {sickLeaveEnabled ? (
          <div>
            <FieldLabel htmlFor="sickLeaveDays">Sick leave (days)</FieldLabel>
            <Input
              id="sickLeaveDays"
              name="sickLeaveDays"
              type="number"
              min="0"
              step="0.01"
              className="mt-2 max-w-xs"
              value={sickLeaveDays}
              onChange={(event) => setSickLeaveDays(event.target.value)}
              required
            />
            {state.fieldErrors?.sickLeaveDays ? (
              <FieldError>{state.fieldErrors.sickLeaveDays}</FieldError>
            ) : (
              <FieldHint>
                Whole-contract override when year cells are blank.
              </FieldHint>
            )}
          </div>
        ) : (
          <input type="hidden" name="sickLeaveDays" value="0" />
        )}

        <ContractLeaveMilestoneFields>
          <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
            <div>
              <FieldLabel htmlFor="leaveMilestoneCompletedYears">
                After completed years
              </FieldLabel>
              <Input
                id="leaveMilestoneCompletedYears"
                name="leaveMilestoneCompletedYears"
                type="number"
                min="0"
                step="1"
                className="mt-2"
                value={milestoneCompletedYears}
                onChange={(event) =>
                  setMilestoneCompletedYears(event.target.value)
                }
              />
              {state.fieldErrors?.leaveMilestoneCompletedYears ? (
                <FieldError>
                  {state.fieldErrors.leaveMilestoneCompletedYears}
                </FieldError>
              ) : null}
            </div>
            <div>
              <FieldLabel htmlFor="leaveMilestoneAdditionalDays">
                Add additional days
              </FieldLabel>
              <Input
                id="leaveMilestoneAdditionalDays"
                name="leaveMilestoneAdditionalDays"
                type="number"
                min="0"
                step="0.01"
                className="mt-2"
                value={milestoneAdditionalDays}
                onChange={(event) =>
                  setMilestoneAdditionalDays(event.target.value)
                }
              />
              {state.fieldErrors?.leaveMilestoneAdditionalDays ? (
                <FieldError>
                  {state.fieldErrors.leaveMilestoneAdditionalDays}
                </FieldError>
              ) : null}
            </div>
          </div>
        </ContractLeaveMilestoneFields>

        <ContractLeaveYearGrid
          rows={leaveYears}
          onChange={setLeaveYears}
          hireDate={contract.hireDate}
          milestoneCompletedYears={milestoneCompletedYears}
          milestoneAdditionalDays={milestoneAdditionalDays}
          fieldErrors={state.fieldErrors}
        />

        <div>
          <Button type="submit" disabled={pending}>
            <Save />
            {pending ? "Saving…" : "Save entitlements"}
          </Button>
        </div>
      </form>
    </ContractLeaveEntitlementSection>
  );
}
