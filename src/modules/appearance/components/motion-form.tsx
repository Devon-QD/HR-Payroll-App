"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SaveIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { MOTION_MODE_LABELS, MOTION_MODES, type MotionMode } from "@/src/lib/theme/motion";
import { saveMotionMode, type SaveMotionModeState } from "@/src/modules/appearance/actions/save-motion-mode";

const idle: SaveMotionModeState = { status: "idle" };

const HINTS: Record<MotionMode, string> = {
  on: "Pages and tabs fade in, the sidebar glides. Plays even on PCs where Windows' \"Animation effects\" is off (common on office and remote-desktop PCs).",
  device: "Plays only where the device allows animation; PCs with reduce motion or Windows' \"Animation effects\" off see none.",
};

/** Settings → Appearance → Animations (site-wide). People can still turn them off for themselves. */
export function MotionForm({ mode, canEdit }: { mode: MotionMode; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<MotionMode>(mode);
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveMotionMode, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message ?? "Saved.");
      router.refresh();
    } else if (state.status === "error") toast.error(state.message ?? "Could not save.");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  return (
    <form onSubmit={onSubmit} data-testid="motion-form">
      <section aria-labelledby="motion-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
        <div className="max-w-2xl space-y-1">
          <h2 id="motion-heading" className="text-base font-semibold text-heading">
            Animations
          </h2>
          <p className="text-sm text-muted-foreground">
            Subtle fades when moving between pages and tabs, and a smooth sidebar. Anyone can turn them off for themselves from their account menu.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="motion-heading">
          {MOTION_MODES.map((option) => (
            <label key={option} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-tint">
              <input
                type="radio"
                name="mode"
                value={option}
                checked={value === option}
                onChange={() => setValue(option)}
                disabled={!canEdit || pending}
                className="mt-0.5 size-4"
                data-testid={`motion-mode-${option}`}
              />
              <span>
                <span className="font-medium text-heading">{MOTION_MODE_LABELS[option]}</span>
                {option === "device" ? <span className="ml-1 text-xs text-muted-foreground">(default)</span> : null}
                <span className="mt-0.5 block text-xs text-muted-foreground">{HINTS[option]}</span>
              </span>
            </label>
          ))}
        </div>
        {canEdit ? (
          <div className="flex justify-end">
            <Button type="submit" disabled={pending || value === mode} data-testid="motion-save">
              <SaveIcon />
              {pending ? "Saving…" : "Save animations"}
            </Button>
          </div>
        ) : null}
      </section>
    </form>
  );
}
