"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { SaveIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import { saveCelebrations, type SaveCelebrationsState } from "@/src/modules/appearance/actions/save-celebrations";

const idle: SaveCelebrationsState = { status: "idle", message: "" };

/** Settings → Branding: the organisation's switch. Each person also has their own, on Thanks. */
export function CelebrationsForm({ enabled, canEdit }: { enabled: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(enabled);
  const [run, pending] = useToastAction(saveCelebrations, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} data-testid="celebrations-form">
      <section aria-labelledby="celebrations-heading" className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-card">
        <div className="max-w-2xl space-y-1">
          <h2 id="celebrations-heading" className="text-base font-semibold text-heading">Small celebrations and thanks</h2>
          <p className="text-sm text-muted-foreground">
            Private thank-you notes, a work anniversary on the person&apos;s own page, and a line when something is finished well. Nothing about pay, sick leave or discipline is ever marked, and nobody is ranked.
          </p>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="enabled" checked={value} onChange={(event) => setValue(event.target.checked)} disabled={!canEdit || pending} className="mt-0.5 size-4" />
          <span>
            <span className="font-medium text-heading">Show them in this organisation</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">When this is on, anyone can still turn them off for themselves in My Profile → Say thanks.</span>
          </span>
        </label>
        {canEdit ? (
          <div className="flex justify-end">
            <Button type="submit" disabled={pending || value === enabled}>
              <SaveIcon />
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        ) : null}
      </section>
    </form>
  );
}
