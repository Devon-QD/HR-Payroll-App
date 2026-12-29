"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIsoDate } from "@/src/lib/today";
import { Textarea } from "@/components/ui/textarea";
import {
  assignAsset,
  loadAssetAssignEmployees,
  returnAsset,
  updateAssetAssignment,
  type AssetFormState,
} from "@/src/modules/assets/actions/manage-asset";
import type {
  AssetEmployeeOption,
  AssetFormOptions,
} from "@/src/modules/assets/data/get-assets";
import {
  ASSET_ASSIGNMENT_TYPES,
  ASSET_CONDITIONS,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import {
  assigneeOptionLabel,
  filterAssigneeOptions,
} from "@/src/modules/assets/lib/employee-label";
import { isBoardHolder } from "@/src/modules/assets/lib/asset-holder";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";
import { HistoricalDateField } from "@/src/modules/assets/components/asset-entry-inputs";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const initialState: AssetFormState = {
  status: "idle",
  message: "",
};

export function AssetAssignForm({
  assetId,
  options,
  currentEmployeeId,
  isAssigned = Boolean(currentEmployeeId),
  condition = "GOOD",
  pairedChildCount = 0,
  /** Prefill employee (onboarding assign-from-pool). */
  lockedEmployeeId,
  redirectTo,
  /** When true, always show the form (e.g. inside a dialog). */
  alwaysOpen = false,
  onCancel,
  hideChrome = false,
}: {
  assetId: string;
  options: AssetFormOptions;
  currentEmployeeId: string | null;
  /** True when currently with an employee or office/location. */
  isAssigned?: boolean;
  /** How it is now: what the form starts from, so giving it out never improves it. */
  condition?: string;
  pairedChildCount?: number;
  lockedEmployeeId?: string | null;
  redirectTo?: string | null;
  alwaysOpen?: boolean;
  onCancel?: () => void;
  hideChrome?: boolean;
}) {
  const [open, setOpen] = useState(alwaysOpen);
  const [assigneeKind, setAssigneeKind] = useState<"employee" | "location">(
    "employee",
  );
  const [assignmentType, setAssignmentType] = useState(
    isAssigned ? "TRANSFER" : "ISSUE",
  );
  const [employees, setEmployees] = useState<AssetEmployeeOption[]>(
    options.employees,
  );
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [employeesError, setEmployeesError] = useState<string | null>(null);
  const [employeeQuery, setEmployeeQuery] = useState("");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const formId = useId();
  const filteredEmployees = useMemo(
    () => filterAssigneeOptions(employees, employeeQuery, selectedEmployeeId),
    [employees, employeeQuery, selectedEmployeeId],
  );
  const selectedEmployee =
    employees.find((employee) => employee.id === selectedEmployeeId) ?? null;
  const [state, formAction, pending] = useKeepValuesFormAction(assignAsset, initialState, { resetOnSuccess: true });
  const today = todayIsoDate();
  const title = isAssigned ? "Give to someone else" : "Give out";
  const formOpen = alwaysOpen || open;
  const showExpectedReturn = assignmentType === "LOAN" || !isAssigned;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  useEffect(() => {
    if (!formOpen) {
      return;
    }
    // Already loaded (e.g. reopened after a successful fetch).
    if (employees.length > 0) {
      return;
    }

    let cancelled = false;
    setEmployeesLoading(true);
    setEmployeesError(null);

    void loadAssetAssignEmployees()
      .then((rows) => {
        if (cancelled) return;
        setEmployees(rows);
        if (rows.length === 0) {
          setEmployeesError("No employees found to assign to.");
        }
      })
      .catch(() => {
        if (cancelled) return;
        setEmployeesError("Could not load employees. Try again.");
        toast.error("Could not load employees.");
      })
      .finally(() => {
        if (!cancelled) {
          setEmployeesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // Only refetch when the form is opened; do not depend on loading flags.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [formOpen]);

  if (!formOpen) {
    return (
      <div className="grid gap-2">
        {!hideChrome ? (
          <>
            <h3 className="text-[0.9375rem] font-semibold text-heading">
              {title}
            </h3>
            <p className="text-xs text-muted-foreground">
              {isAssigned
                ? "Move this asset to another employee or office location."
                : "Issue this asset to an employee or place it at an office location."}
              {pairedChildCount > 0
                ? ` ${pairedChildCount} paired item${pairedChildCount === 1 ? "" : "s"} will move with it.`
                : ""}
            </p>
          </>
        ) : null}
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {title}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={formAction} className="grid gap-3">
        <UnsavedFormGuard state={state} />
      {!hideChrome ? (
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[0.9375rem] font-semibold text-heading">
            {title}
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
      <input
        type="hidden"
        name="assigneeKind"
        value={lockedEmployeeId ? "employee" : assigneeKind}
      />
      {redirectTo ? (
        <input type="hidden" name="redirectTo" value={redirectTo} />
      ) : null}
      {lockedEmployeeId ? (
        <input type="hidden" name="employeeId" value={lockedEmployeeId} />
      ) : null}

      {lockedEmployeeId ? null : (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Who gets it?</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="assigneeKindChoice"
              checked={assigneeKind === "employee"}
              onChange={() => {
                setAssigneeKind("employee");
                setAssignmentType(isAssigned ? "TRANSFER" : "ISSUE");
              }}
            />
            A person
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="assigneeKindChoice"
              checked={assigneeKind === "location"}
              onChange={() => {
                setAssigneeKind("location");
                setAssignmentType(isAssigned ? "TRANSFER" : "OFFICE");
              }}
            />
            An office or place
          </label>
        </fieldset>
      )}

      {lockedEmployeeId ? null : assigneeKind === "employee" ? (
        <div className="grid gap-1.5 text-sm">
          <label htmlFor={`${formId}-employee`} className="font-medium">
            Person
          </label>
          <input
            type="search"
            value={employeeQuery}
            onChange={(event) => setEmployeeQuery(event.target.value)}
            placeholder="Search name, number or “board”"
            aria-label="Search people to assign to"
            data-testid="asset-assignee-search"
            disabled={employeesLoading}
            className="h-9 rounded-md border border-input bg-transparent px-3"
          />
          <select
            id={`${formId}-employee`}
            name="employeeId"
            required
            value={selectedEmployeeId}
            onChange={(event) => setSelectedEmployeeId(event.target.value)}
            disabled={employeesLoading}
            data-testid="asset-assignee-select"
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            <option value="" disabled>
              {employeesLoading
                ? "Loading people…"
                : filteredEmployees.length === 0 && employees.length > 0
                  ? "No match"
                  : "Select person…"}
            </option>
            {filteredEmployees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {assigneeOptionLabel(employee)}
              </option>
            ))}
          </select>
          {selectedEmployee && isBoardHolder(selectedEmployee) ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <BoardHolderChip holder={selectedEmployee} />
              Board member: no app login, so no receipt acknowledgement.
            </span>
          ) : null}
          {employeesError ? (
            <span className="text-xs text-destructive">{employeesError}</span>
          ) : null}
        </div>
      ) : (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Location</span>
          <select
            name="locationId"
            required
            defaultValue=""
            className="h-9 rounded-md border border-input bg-transparent px-3"
          >
            <option value="" disabled>
              Select location…
            </option>
            {options.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name} ({location.code})
              </option>
            ))}
          </select>
          {options.locations.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              No active locations found. Add one under Administration first.
            </span>
          ) : null}
        </label>
      )}

      {showExpectedReturn ? (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">
            Due back
            {assignmentType === "LOAN" ? " (needed for a loan)" : " (optional)"}
          </span>
          <Input
            type="date"
            name="expectedReturnAt"
            required={assignmentType === "LOAN"}
            defaultValue=""
          />
          <span className="text-xs text-muted-foreground">
            You will be reminded if it is not back by this date.
          </span>
        </label>
      ) : null}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Notes</span>
        <Textarea name="notes" rows={2} />
      </label>
      <details className="rounded-md border border-border/60 px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium">Date, condition and type</summary>
        <div className="grid gap-3 pt-3">
      {/* Historical custody (phase C): an older handover can be a month, a year, an estimate or unknown. */}
      <HistoricalDateField name="assignedAt" label="Given on" defaultDate={today} defaultPrecision="EXACT" required />
      {isAssigned ? (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Taken back from the last holder on</span>
          <Input
            type="date"
            name="previousReturnedAt"
            defaultValue={today}
          />
        </label>
      ) : null}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Type</span>
        <select
          key={assigneeKind}
          name="assignmentType"
          value={assignmentType}
          onChange={(event) => setAssignmentType(event.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          {ASSET_ASSIGNMENT_TYPES.filter(
            (type) => type !== "RETURN" && type !== "OFFBOARDING",
          ).map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Condition now</span>
        <select
          name="conditionAtIssue"
          defaultValue={condition}
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          {ASSET_CONDITIONS.map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </label>
        </div>
      </details>
      {pairedChildCount > 0 ? (
        <p className="text-xs text-muted-foreground">
          {pairedChildCount} paired item
          {pairedChildCount === 1 ? "" : "s"} will move with this asset.
        </p>
      ) : null}
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending
            ? "Saving…"
            : isAssigned
              ? "Give to them"
              : "Give out"}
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

export function AssetReturnForm({
  assetId,
  alwaysOpen = false,
  onCancel,
  hideChrome = false,
  redirectTo,
  locations,
  place = null,
  condition = "GOOD",
  atRepairer = false,
}: {
  assetId: string;
  locations: AssetFormOptions["locations"];
  /** Where it stays recorded when no place is chosen. */
  place?: string | null;
  /** How it is now. */
  condition?: string;
  /** A repairer has it: it stays in repair until it is back. */
  atRepairer?: boolean;
  /** Where to go after the return (an in-app path); the asset's page when unset. */
  redirectTo?: string | null;
  alwaysOpen?: boolean;
  onCancel?: () => void;
  hideChrome?: boolean;
}) {
  const [open, setOpen] = useState(alwaysOpen);
  const [state, formAction, pending] = useKeepValuesFormAction(returnAsset, initialState, { resetOnSuccess: true });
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
              Take back
            </h3>
            <p className="text-xs text-muted-foreground">
              Record when this asset came back into stock.
            </p>
          </>
        ) : null}
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Take back
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={formAction} className="grid gap-3">
      {!hideChrome ? (
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[0.9375rem] font-semibold text-heading">
            Take back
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
      {redirectTo ? <input type="hidden" name="redirectTo" value={redirectTo} /> : null}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Taken back on</span>
        <Input type="date" name="returnedAt" required defaultValue={today} />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Where is it going?</span>
        <select name="toLocationId" defaultValue="" className="h-9 rounded-md border border-input bg-transparent px-3" data-testid="asset-return-place">
          <option value="">{place ? `Where it was kept: ${place}` : "Not decided yet"}</option>
          {locations.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Condition now</span>
        <select
          name="conditionAtReturn"
          defaultValue={condition}
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          {ASSET_CONDITIONS.map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </label>
      {atRepairer ? (
        <>
          <input type="hidden" name="nextStatus" value="AVAILABLE" />
          <p className="text-xs text-muted-foreground">It stays in repair until it is recorded back.</p>
        </>
      ) : (
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">What next?</span>
        <select
          name="nextStatus"
          defaultValue="AVAILABLE"
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          <option value="AVAILABLE">Ready to give out</option>
          <option value="AWAITING_CHECK">Needs checking or its data removed</option>
          <option value="IN_REPAIR">Needs repair</option>
          <option value="RETIRED">No longer used</option>
        </select>
      </label>
      )}
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Note on its return</span>
        <Textarea name="notes" rows={2} />
      </label>
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Take back"}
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

export function AssetAssignmentDatesForm({
  assetId,
  assignmentId,
  assignedAt,
  expectedReturnAt,
  returnedAt,
}: {
  assetId: string;
  assignmentId: string;
  assignedAt: string;
  expectedReturnAt?: string | null;
  returnedAt: string | null;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    updateAssetAssignment,
    initialState, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form
      onSubmit={formAction}
      className="mt-3 grid gap-2 rounded-md border border-border/70 p-3"
    >
      <input type="hidden" name="assetId" value={assetId} />
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Correct dates
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Assigned on</span>
          <Input
            type="date"
            name="assignedAt"
            required
            defaultValue={assignedAt}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Expected return</span>
          <Input
            type="date"
            name="expectedReturnAt"
            defaultValue={expectedReturnAt ?? ""}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Returned on</span>
          <Input
            type="date"
            name="returnedAt"
            defaultValue={returnedAt ?? ""}
          />
        </label>
      </div>
      {returnedAt ? null : (
        <p className="text-xs text-muted-foreground">
          Leave returned blank while the asset is still out. Saving only updates
          these dates — it does not create a new movement.
        </p>
      )}
      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save date changes"}
      </Button>
    </form>
  );
}
