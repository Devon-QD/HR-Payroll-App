"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SaveIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  ROTATING_KIND_LABELS,
  ROTATING_KINDS,
  ROTATION_WINDOWS,
  rotationWindowLabel,
  type AlertRotation,
  type RotatingKind,
} from "@/src/core/dashboard/alert-rotation";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveAlertRotation, type SaveAlertRotationState } from "@/src/modules/appearance/actions/save-alert-rotation";

const idle: SaveAlertRotationState = { status: "idle" };

const HINTS: Record<RotatingKind, string> = {
  probation: "People whose probation ends within the warning window (Settings → Employment setup), or has ended without a decision.",
  contracts: "Contracts that have ended or end soon.",
  leave: "Requests waiting for the person signed in.",
  lifecycle: "Onboarding and offboarding tasks given to the person signed in.",
};

const OPTION =
  "flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-tint";

/** Settings → Branding & sign-in page → Rotating alerts on Home (site-wide). */
export function AlertRotationForm({ rotation, canEdit }: { rotation: AlertRotation; canEdit: boolean }) {
  const router = useRouter();
  const [kinds, setKinds] = useState<RotatingKind[]>(rotation.kinds);
  const [withinDays, setWithinDays] = useState(rotation.withinDays);
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveAlertRotation, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message ?? "Saved.");
      router.refresh();
    } else if (state.status === "error") toast.error(state.message ?? "Could not save.");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);

  const locked = !canEdit || pending;
  const unchanged =
    withinDays === rotation.withinDays &&
    ROTATING_KINDS.every((kind) => kinds.includes(kind) === rotation.kinds.includes(kind));

  return (
    <form onSubmit={onSubmit} data-testid="alert-rotation-form">
      <section aria-labelledby="alert-rotation-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
        <div className="max-w-2xl space-y-1">
          <h2 id="alert-rotation-heading" className="text-base font-semibold text-heading">
            Rotating alerts on Home
          </h2>
          <p className="text-sm text-muted-foreground">
            When several alerts of the same kind are waiting, the Needs you card shows them in turn. Choose which kinds do. The rest stay still and are still listed, so nothing is missed.
          </p>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-heading">Alerts that take turns</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROTATING_KINDS.map((kind) => (
              <label key={kind} className={OPTION}>
                <input
                  type="checkbox"
                  name="kinds"
                  value={kind}
                  checked={kinds.includes(kind)}
                  onChange={(event) =>
                    setKinds(event.target.checked ? [...kinds, kind] : kinds.filter((other) => other !== kind))
                  }
                  disabled={locked}
                  className="mt-0.5 size-4"
                  data-testid={`rotate-${kind}`}
                />
                <span>
                  <span className="font-medium text-heading">{ROTATING_KIND_LABELS[kind]}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{HINTS[kind]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-heading">How close the date must be</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ROTATION_WINDOWS.map((days) => (
              <label key={days ?? "any"} className={OPTION}>
                <input
                  type="radio"
                  name="withinDays"
                  value={days ?? ""}
                  checked={withinDays === days}
                  onChange={() => setWithinDays(days)}
                  disabled={locked}
                  className="mt-0.5 size-4"
                  data-testid={`rotate-within-${days ?? "any"}`}
                />
                <span className="font-medium text-heading">{rotationWindowLabel(days)}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            For leave, this is the day it starts. Overdue alerts always count as close. Tasks with no date take turns only with Any date.
          </p>
        </fieldset>
        {canEdit ? (
          <div className="flex justify-end">
            <Button type="submit" disabled={pending || unchanged} data-testid="alert-rotation-save">
              <SaveIcon />
              {pending ? "Saving…" : "Save rotating alerts"}
            </Button>
          </div>
        ) : null}
      </section>
    </form>
  );
}
