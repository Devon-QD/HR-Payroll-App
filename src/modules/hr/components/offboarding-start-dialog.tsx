"use client";

import { todayIsoDate } from "@/src/lib/today";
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
import type { OverflowMenuItem } from "@/src/components/overflow-menu";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  returnEmployeeAsset,
  type ReturnEmployeeAssetState,
} from "@/src/modules/assets/actions/manage-asset";
import type { EmployeeAssignedAsset } from "@/src/modules/assets/data/get-employee-assigned-assets";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import {
  startEmployeeOffboarding,
  type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { loadOffboardingStartAssets } from "@/src/modules/hr/actions/load-offboarding-start-assets";
import { EXIT_REASONS } from "@/src/modules/hr/lib/exit-reasons";
import { leaverDatesProblem } from "@/src/modules/hr/lib/leaver-dates";
import { employeeLifecycleHref } from "@/src/modules/hr/lib/employee-lifecycle-href";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

/** Stable id for the offboarding start dialog host. */
export const OFFBOARDING_START_DIALOG_ID = "offboarding-start-dialog";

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
  /** Exit templates to choose from. Without them the matching one is used. */
  templates?: { id: string; name: string }[];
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
  templates,
}: {
  templates: { id: string; name: string }[];
  employeeId: string;
  assets: EmployeeAssignedAsset[];
  assetsLoading: boolean;
  onAssetsRefresh: () => void;
  onSuccess: () => void;
}) {
  const formId = useId();
  const [reasonCode, setReasonCode] = useState<string>("RESIGNATION");
  const [notice, setNotice] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [loginCloses, setLoginCloses] = useState("LAST_DAY");
  const [state, formAction, pending] = useKeepValuesFormAction(
    startEmployeeOffboarding,
    idleLifecycle,
  );

  const assetCount = assets.length;
  const canConfirm =
    Boolean(reasonCode) && (loginCloses !== "LAST_DAY" || Boolean(lastDay));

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
        <UnsavedFormGuard state={state} />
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
              {EXIT_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel htmlFor={`${formId}-noticeDate`}>Notice given on</FieldLabel>
            <Input
              id={`${formId}-noticeDate`}
              name="noticeDate"
              type="date"
              className="mt-2"
              aria-describedby={`${formId}-noticeDate-hint`}
              value={notice}
              onChange={(event) => setNotice(event.target.value)}
            />
            <FieldHint id={`${formId}-noticeDate-hint`}>The day they, or you, gave notice.</FieldHint>
          </div>
          <div>
            <FieldLabel htmlFor={`${formId}-lastWorkingDate`}>Last working day</FieldLabel>
            <Input
              id={`${formId}-lastWorkingDate`}
              name="lastWorkingDate"
              type="date"
              className="mt-2"
              aria-describedby={`${formId}-lastWorkingDate-hint`}
              value={lastDay}
              onChange={(event) => setLastDay(event.target.value)}
            />
            <FieldHint id={`${formId}-lastWorkingDate-hint`}>The last day they come to work.</FieldHint>
          </div>
          <div>
            <FieldLabel htmlFor={`${formId}-separationDate`}>Employment ends on</FieldLabel>
            <Input
              id={`${formId}-separationDate`}
              name="separationDate"
              type="date"
              className="mt-2"
              aria-describedby={`${formId}-separationDate-hint`}
              value={endsOn}
              onChange={(event) => setEndsOn(event.target.value)}
            />
            <FieldHint id={`${formId}-separationDate-hint`}>Often the same day. Later if they are on leave until the end. Kept for the record: pay follows the contract.</FieldHint>
          </div>
          <div>
            <FieldLabel htmlFor={`${formId}-loginCloses`}>
              Their login closes
            </FieldLabel>
            <select
              id={`${formId}-loginCloses`}
              name="loginCloses"
              value={loginCloses}
              onChange={(event) => setLoginCloses(event.target.value)}
              className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
            >
              <option value="LAST_DAY">After their last working day</option>
              <option value="DAY">After another day</option>
              <option value="BY_HAND">When somebody closes it</option>
            </select>
          </div>
          {loginCloses === "DAY" ? (
            <div>
              <FieldLabel htmlFor={`${formId}-accessEndsOn`}>
                Last day it works
              </FieldLabel>
              <Input
                id={`${formId}-accessEndsOn`}
                name="accessEndsOn"
                type="date"
                min={todayInputValue()}
                className="mt-2"
                required
              />
            </div>
          ) : null}
          {templates.length > 0 ? (
            <div>
              <FieldLabel htmlFor={`${formId}-templateId`}>Template</FieldLabel>
              <select
                id={`${formId}-templateId`}
                name="templateId"
                defaultValue=""
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">The one that matches</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        {leaverDatesProblem({ notice, lastDay, endsOn }) ? (
          <p role="status" className="text-sm text-warning-ink" data-testid="leaver-dates-check">
            {leaverDatesProblem({ notice, lastDay, endsOn })}
          </p>
        ) : null}
        <FieldHint>
          {loginCloses === "LAST_DAY" && !lastDay
            ? "Enter their last working day, or choose another time for their login to close."
            : loginCloses === "BY_HAND"
              ? "Their login stays open until somebody closes it."
              : "Their login closes at the end of that day, even if equipment is still out. People with no login are not affected."}
        </FieldHint>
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
            No assets currently assigned.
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
              These go on their exit list. You can start now and settle each one
              later.
            </p>
          </>
        )}
      </section>

      <DialogFooter className="-mx-6 -mb-6 mt-1">
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          form={formId}
          type="submit"
          disabled={pending || !canConfirm}
        >
          {pending ? "Opening…" : "Start leaving process"}
        </Button>
      </DialogFooter>
    </div>
  );
}

/**
 * Host for starting employee offboarding from identity-row More.
 * Loads assigned assets, allows inline return via `returnEmployeeAsset`, then
 * calls `startEmployeeOffboarding`.
 */
export function OffboardingStartDialog({
  employeeId,
  open,
  onOpenChange,
  openCustodyCount = 0,
  navigateOnSuccess = true,
  templates = [],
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
        setLoadError("The assets given to this person couldn't be loaded. Refresh the page.");
        setAssets([]);
      }
    });
  }, [open, employeeId, refreshKey]);

  function handleSuccess() {
    onOpenChange(false);
    router.refresh();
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
          <DialogTitle className="text-lg">Start leaving process</DialogTitle>
          <DialogDescription>
            Their tasks, equipment, login and hand-over are then listed on Joining
            and leaving. Pay and leave do not change.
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
            templates={templates}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * OverflowMenu item factory — label is always "Start leaving process".
 * Pass `onOffboardingClick` from the chrome host that owns dialog open state.
 */
export function OffboardingStartMenuItem(input: {
  onOffboardingClick: () => void;
  separatorBefore?: boolean;
  disabled?: boolean;
}): OverflowMenuItem {
  return {
    key: "offboarding",
    label: "Start leaving process",
    onSelect: input.onOffboardingClick,
    separatorBefore: input.separatorBefore,
    disabled: input.disabled,
  };
}
