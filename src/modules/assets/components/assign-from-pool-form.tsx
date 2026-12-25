"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayIsoDate } from "@/src/lib/today";
import {
  assignAsset,
  type AssetFormState,
} from "@/src/modules/assets/actions/manage-asset";
import type { AvailablePoolAssetOption } from "@/src/modules/assets/data/get-assets";
import {
  ASSET_ASSIGNMENT_TYPES,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const initialState: AssetFormState = {
  status: "idle",
  message: "",
};

/**
 * Onboarding ASSIGN_EQUIPMENT — issue an AVAILABLE pool asset to this employee
 * without only relying on a deep-link into the register. Starts as one
 * "Assign equipment" button; the form opens only when asked for. Give it a
 * `key` that changes after an assignment so it closes again.
 */
export function AssignFromPoolForm({
  employeeId,
  poolAssets,
  redirectTo,
}: {
  employeeId: string;
  poolAssets: AvailablePoolAssetOption[];
  redirectTo: string;
}) {
  const [open, setOpen] = useState(false);
  const [assignmentType, setAssignmentType] = useState("ISSUE");
  const [state, formAction, pending] = useKeepValuesFormAction(assignAsset, initialState, { resetOnSuccess: true });
  const today = todayIsoDate();

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  if (poolAssets.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled>
          <Plus />
          Assign equipment
        </Button>
        <p className="text-sm text-muted-foreground">
          No available pool assets right now. Receive stock on the asset
          register, then return here to assign.
        </p>
      </div>
    );
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        data-testid="assign-equipment-open"
      >
        <Plus />
        Assign equipment
      </Button>
    );
  }

  return (
    <form
      onSubmit={formAction}
      className="grid gap-3 rounded-lg border border-border/70 p-4"
      data-testid="assign-equipment-form"
    >
        <UnsavedFormGuard state={state} />
      <div>
        <h3 className="text-[0.9375rem] font-semibold text-heading">
          Assign from available pool
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Issues stock directly to this employee (onboarding ASSIGN_EQUIPMENT).
        </p>
      </div>
      <input type="hidden" name="assigneeKind" value="employee" />
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="redirectTo" value={redirectTo} />

      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Available asset</span>
        <select
          name="assetId"
          required
          defaultValue=""
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          <option value="" disabled>
            Select asset…
          </option>
          {poolAssets.map((asset) => {
            const label =
              [asset.manufacturer, asset.modelName].filter(Boolean).join(" ") ||
              labelAssetEnum(asset.assetType);
            return (
              <option key={asset.id} value={asset.id}>
                {asset.assetNumber} · {label}
                {asset.serialNumber ? ` · ${asset.serialNumber}` : ""}
              </option>
            );
          })}
        </select>
      </label>

      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Assigned on</span>
        <Input type="date" name="assignedAt" required defaultValue={today} />
      </label>

      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Assignment type</span>
        <select
          name="assignmentType"
          value={assignmentType}
          onChange={(event) => setAssignmentType(event.target.value)}
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          {ASSET_ASSIGNMENT_TYPES.filter(
            (type) =>
              type !== "RETURN" &&
              type !== "OFFBOARDING" &&
              type !== "OFFICE" &&
              type !== "TRANSFER",
          ).map((value) => (
            <option key={value} value={value}>
              {labelAssetEnum(value)}
            </option>
          ))}
        </select>
      </label>

      {assignmentType === "LOAN" ? (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Expected return (required)</span>
          <Input type="date" name="expectedReturnAt" required />
        </label>
      ) : (
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Expected return (optional)</span>
          <Input type="date" name="expectedReturnAt" />
        </label>
      )}

      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Condition at issue</span>
        <select
          name="conditionAtIssue"
          defaultValue="GOOD"
          className="h-9 rounded-md border border-input bg-transparent px-3"
        >
          <option value="NEW">New</option>
          <option value="GOOD">Good</option>
          <option value="FAIR">Fair</option>
          <option value="POOR">Poor</option>
        </select>
      </label>

      {state.status === "error" ? (
        <p className="text-sm text-destructive">{state.message}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Assigning…" : "Assign to employee"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
