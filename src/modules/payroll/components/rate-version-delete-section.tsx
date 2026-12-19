"use client";

import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useDeleteRunner } from "@/src/components/app/collection/delete-menu-item";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { deleteRateVersion } from "@/src/modules/payroll/actions/manage-rate-version-deletes";

/**
 * "Delete this version" for a dated rate setting (NIS, Class Z, eligibility,
 * Health Surcharge, Gratuity policy). When a posted pay run used the version
 * the button shows greyed with the reason, so people know to add a new
 * version instead. Hidden while deleting is switched off for the organisation.
 */
export function RateVersionDeleteSection({
  kind,
  versionKey,
  label,
  blockedReason,
}: {
  kind: "nisClasses" | "nisClassZ" | "nisEligibility" | "health" | "gratuityPolicy";
  versionKey: string;
  label: string;
  blockedReason: string | null;
}) {
  const [runDelete, dialog, pending] = useDeleteRunner();
  const deletionAllowed = useRecordDeletionAllowed();

  if (!deletionAllowed) return null;

  function run() {
    // The one shared Delete window (v0.215.0).
    void runDelete({
      name: label,
      detail:
        "Use this when the version was saved by mistake. Open pay runs from that date are worked out again with the rates still in force. The audit log keeps a record.",
      onConfirm: () => deleteRateVersion({ kind, key: versionKey }),
    });
  }

  return (
    <section
      className="mt-8 rounded-lg border border-border/70 p-4"
      data-testid="rate-version-delete"
    >
      <h2 className="text-sm font-medium">Delete this version</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {blockedReason ??
          "Saved with the wrong date or figures? Delete it and add the right one."}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive"
        disabled={Boolean(blockedReason) || pending}
        title={blockedReason ?? undefined}
        onClick={run}
      >
        <Trash2 />
        {pending ? "Deleting…" : "Delete version"}
      </Button>
      {dialog}
    </section>
  );
}
