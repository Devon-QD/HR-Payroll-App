"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useToastAction } from "@/src/lib/use-toast-action";
import { setRecordDeletion, type RecordDeletionState } from "@/src/modules/admin/actions/record-deletion";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: RecordDeletionState = { status: "idle", message: "" };

export function RecordDeletionForm({ enabled, canChange }: { enabled: boolean; canChange: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [run, pending] = useToastAction(setRecordDeletion, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="record-deletion-form">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          name="enabled"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          disabled={!canChange || pending}
          className="mt-0.5 size-5"
          data-testid="record-deletion-toggle"
        />
        <span>
          <span className="block text-sm font-semibold text-heading">Allow deleting entries made in error</span>
          <span className="block text-sm text-muted-foreground">
            {on
              ? "On: people with the right access can delete with a reason. Use this while you set up and test."
              : "Off: nothing can be deleted and the Delete buttons are hidden, so every record stays for audit."}
          </span>
        </span>
      </label>
      {canChange ? (
        <Button type="submit" disabled={pending || on === enabled}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only administrators can change this.</p>
      )}
    </form>
  );
}
