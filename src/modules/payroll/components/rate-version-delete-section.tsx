"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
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
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [pending, startTransition] = useTransition();
  const deletionAllowed = useRecordDeletionAllowed();

  if (!deletionAllowed) return null;

  async function run() {
    const ok = await confirm({
      title: `Delete “${label}”?`,
      description:
        "Use this when the version was saved by mistake. It is removed permanently and open pay runs from that date are worked out again with the rates still in force. The audit log keeps a record.",
      confirmLabel: "Delete version",
      tone: "destructive",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await deleteRateVersion({ kind, key: versionKey });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      if (result.redirectTo) router.replace(result.redirectTo);
      router.refresh();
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
        variant="outline"
        size="sm"
        className="mt-3"
        disabled={Boolean(blockedReason) || pending}
        title={blockedReason ?? undefined}
        onClick={() => void run()}
      >
        <Trash2 />
        {pending ? "Deleting…" : "Delete version"}
      </Button>
      {dialog}
    </section>
  );
}
