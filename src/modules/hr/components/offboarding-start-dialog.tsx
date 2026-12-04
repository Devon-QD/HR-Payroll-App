"use client";

import { todayIsoDate } from "@/src/lib/today";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useEffectEvent,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { OverflowMenuItem } from "@/src/components/overflow-menu";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  returnEmployeeAsset,
  type ReturnEmployeeAssetState,
} from "@/src/modules/assets/actions/manage-asset";
import type { EmployeeAssignedAsset } from "@/src/modules/assets/data/get-employee-assigned-assets";
import { employeeAssetsReturnHref } from "@/src/modules/assets/lib/employee-open-custody-policy";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import {
  startEmployeeOffboarding,
  type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { loadOffboardingStartAssets } from "@/src/modules/hr/actions/load-offboarding-start-assets";
import { canProceedOffboarding } from "@/src/modules/hr/lib/can-proceed-offboarding";
import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

/** Stable id for the offboarding start dialog host. */
export const OFFBOARDING_START_DIALOG_ID = "offboarding-start-dialog";

const OFFBOARDING_REASONS = [
  { value: "RESIGNATION", label: "Resignation" },
  { value: "RETIREMENT", label: "Retirement" },
  { value: "END_OF_CONTRACT", label: "End of contract" },
  { value: "TERMINATION", label: "Termination" },
  { value: "REDUNDANCY", label: "Redundancy" },
  { value: "TRANSFER", label: "Transfer" },
  { value: "OTHER", label: "Other" },
] as const;

const idleLifecycle: LifecycleActionState = { status: "idle", message: "" };
const idleReturn: ReturnEmployeeAssetState = { status: "idle", message: "" };

export type OffboardingStartDialogProps = {
  employeeId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Optional initial custody count from chrome. Dialog reloads the live list
   * when opened; this is only a hint until that fetch completes.
   */
  openCustodyCount?: number;
  /** When true (default), navigate to lifecycle#offboarding on success. */
  navigateOnSuccess?: boolean;
};

function todayInputValue(): string {
  return todayIsoDate();
}

function AssignedAssetRow({
  asset,
  employeeId,
  onReturned,
}: {
  asset: EmployeeAssignedAsset;
  employeeId: string;
  onReturned: () => void;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    returnEmployeeAsset,
    idleReturn,
  );
  // Latest callback without re-running the effect or writing refs in render.
  const handleReturned = useEffectEvent(() => onReturned());

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message || "Asset returned.");
      handleReturned();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 py-2 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm font-medium">{asset.tag}</p>
        <p className="truncate text-xs text-muted-foreground">{asset.name}</p>
        <p className="text-xs text-muted-foreground">
          {labelAssetEnum(asset.status)}
        </p>
      </div>
      <form onSubmit={formAction}>
        <input type="hidden" name="assetId" value={asset.id} />
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="returnedAt" value={todayInputValue()} />
        <input type="hidden" name="nextStatus" value="AVAILABLE" />
        <input type="hidden" name="conditionAtReturn" value={asset.condition} />
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Returning…" : "Return"}
        </Button>
      </form>
    </li>
  );
}

function OffboardingStartForm({
  employeeId,
  assets,
  assetsLoading,
  onAssetsRefresh,
  onSuccess,
}: {
  employeeId: string;
  assets: EmployeeAssignedAsset[];
  assetsLoading: boolean;
  onAssetsRefresh: () => void;
  onSuccess: () => void;
}) {
  const formId = useId();
  const [reasonCode, setReasonCode] = useState<string>("RESIGNATION");
  const [assetExceptionReason, setAssetExceptionReason] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(
    startEmployeeOffboarding,
    idleLifecycle,
  );

  const assetCount = assets.length;
  const canConfirm = canProceedOffboarding({
    assetCount,
    reason: reasonCode,
    assetExceptionReason,
  });

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message || "Offboarding case opened.");
      onSuccess();
    }
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, onSuccess]);

  const assetsHeadingId = `${formId}-assets-heading`;

  return (
    <div className="space-y-4">
      {/* Offboarding fields only — asset returns are a sibling section below. */}
      <form id={formId} onSubmit={formAction} className="space-y-4">
        <input type="hidden" name="employeeId" value={employeeId} />

        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
          >
            {state.message}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <FieldLabel htmlFor={`${formId}-reasonCode`}>
              Offboarding reason
            </FieldLabel>
            <select
              id={`${formId}-reasonCode`}
              name="reasonCode"
              value={reasonCode}
              onChange={(event) => setReasonCode(event.target.value)}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              required
            >
              {OFFBOARDING_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor={`${formId}-lastWorkingDate`}>
              Last working day
            </FieldLabel>
            <Input
              id={`${formId}-lastWorkingDate`}
              name="lastWorkingDate"
              type="date"
              className="mt-2"
            />
          </div>
        </div>
      </form>

      <section className="space-y-2" aria-labelledby={assetsHeadingId}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p id={assetsHeadingId} className="text-sm font-medium">
            Assigned assets
          </p>
          {!assetsLoading ? (
            <span className="text-xs text-muted-foreground">
              {assetCount === 0
                ? "None assigned"
                : `${assetCount} assigned`}
            </span>
          ) : null}
        </div>

        {assetsLoading ? (
          <p className="text-sm text-muted-foreground">Loading assets…</p>
        ) : assetCount === 0 ? (
          <p className="text-sm text-muted-foreground">
            No assets currently assigned. You can open offboarding with the
            reason above.
          </p>
        ) : (
          <>
            <ul className="max-h-48 overflow-y-auto rounded-xl border border-border/70 px-3">
              {assets.map((asset) => (
                <AssignedAssetRow
                  key={asset.id}
                  asset={asset}
                  employeeId={employeeId}
                  onReturned={onAssetsRefresh}
                />
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              Return assets here to clear custody on the register, or{" "}
              <Link
                href={employeeAssetsReturnHref(employeeId)}
                className="underline underline-offset-2 hover:text-foreground"
              >
                open the assets tab
              </Link>
              . To proceed while items remain assigned, add an exception reason
              below.
            </p>
          </>
        )}
      </section>

      {assetCount > 0 ? (
        <div>
          <FieldLabel htmlFor={`${formId}-assetExceptionReason`}>
            Asset exception reason
          </FieldLabel>
          <Textarea
            id={`${formId}-assetExceptionReason`}
            form={formId}
            name="assetExceptionReason"
            rows={2}
            className="mt-2"
            value={assetExceptionReason}
            onChange={(event) => setAssetExceptionReason(event.target.value)}
            placeholder="Why offboarding may start while assets remain assigned…"
            required
          />
          <FieldHint>
            Required while any assets are still assigned. Confirm stays disabled
            until this is filled in (or all assets are returned).
          </FieldHint>
        </div>
      ) : null}

      <DialogFooter className="-mx-6 -mb-6 mt-1">
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          form={formId}
          type="submit"
          disabled={pending || !canConfirm}
        >
          {pending ? "Opening…" : "Start offboarding"}
        </Button>
      </DialogFooter>
    </div>
  );
}

/**
 * Host for starting employee offboarding from identity-row More.
 * Loads assigned assets, allows inline return via `returnEmployeeAsset`,
 * gates confirm with `canProceedOffboarding`, then calls
 * `startEmployeeOffboarding`.
 */
export function OffboardingStartDialog({
  employeeId,
  open,
  onOpenChange,
  openCustodyCount = 0,
  navigateOnSuccess = true,
}: OffboardingStartDialogProps) {
  const router = useRouter();
  const [assets, setAssets] = useState<EmployeeAssignedAsset[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }

    setLoadError(null);
    startLoad(async () => {
      try {
        const next = await loadOffboardingStartAssets(employeeId);
        setAssets(next);
      } catch {
        setLoadError("Unable to load assigned assets.");
        setAssets([]);
      }
    });
  }, [open, employeeId, refreshKey]);

  function handleSuccess() {
    onOpenChange(false);
    if (navigateOnSuccess) {
      router.push(employeeLifecycleHref(employeeId, "offboarding"));
    }
  }

  const custodyHint =
    loading && assets.length === 0 ? openCustodyCount : assets.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        id={OFFBOARDING_START_DIALOG_ID}
        className="gap-5 p-6 sm:max-w-lg"
        showCloseButton
        data-employee-id={employeeId}
        data-open-custody-count={custodyHint}
      >
        <DialogHeader>
          <DialogTitle className="text-lg">Start offboarding</DialogTitle>
          <DialogDescription>
            Choose a reason and clear assigned assets, or record an exception if
            custody must remain open.
          </DialogDescription>
        </DialogHeader>

        {loadError ? (
          <div className="space-y-4">
            <p className="text-sm text-destructive">{loadError}</p>
            <DialogFooter className="-mx-6 -mb-6 mt-1">
              <DialogClose render={<Button type="button" variant="outline" />}>
                Close
              </DialogClose>
            </DialogFooter>
          </div>
        ) : open ? (
          <OffboardingStartForm
            key={employeeId}
            employeeId={employeeId}
            assets={assets}
            assetsLoading={loading && assets.length === 0}
            onAssetsRefresh={() => setRefreshKey((value) => value + 1)}
            onSuccess={handleSuccess}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * OverflowMenu item factory — label is always "Offboarding".
 * Pass `onOffboardingClick` from the chrome host that owns dialog open state.
 */
export function OffboardingStartMenuItem(input: {
  onOffboardingClick: () => void;
  separatorBefore?: boolean;
  disabled?: boolean;
}): OverflowMenuItem {
  return {
    key: "offboarding",
    label: "Offboarding",
    onSelect: input.onOffboardingClick,
    separatorBefore: input.separatorBefore,
    disabled: input.disabled,
  };
}
