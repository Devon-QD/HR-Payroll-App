"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { previewRecordRemoval, removeRecord } from "@/src/modules/admin/actions/remove-record";
import type { RemovableKind } from "@/src/modules/admin/lib/removable-kinds";

/**
 * Permanent delete for a record people added (see lib/removable-kinds.ts).
 * Asks the server what would go with it (or why it cannot go), confirms,
 * deletes, and toasts from the result (the row may vanish on refresh).
 * Renders nothing while deleting is switched off (Settings → Security switches).
 */
export function RemoveRecordButton({
  kind,
  id,
  name,
  label = "Delete",
  iconOnly = false,
  size = "sm",
  redirectTo,
  onRemoved,
}: {
  kind: RemovableKind;
  id: string;
  /** For the accessible label: "Delete Christmas Day". */
  name?: string;
  label?: string;
  iconOnly?: boolean;
  size?: "xs" | "sm" | "default";
  /** Overrides where to go afterwards (default: the kind's own, else stay). */
  redirectTo?: string;
  onRemoved?: () => void;
}) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [pending, startTransition] = useTransition();
  const [checking, setChecking] = useState(false);
  const deletionAllowed = useRecordDeletionAllowed();

  async function run() {
    setChecking(true);
    let preview: Awaited<ReturnType<typeof previewRecordRemoval>>;
    try {
      preview = await previewRecordRemoval(kind, id);
    } finally {
      setChecking(false);
    }
    if (!preview.ok) {
      toast.error(preview.message);
      return;
    }
    const ok = await confirm({
      title: `Delete ${preview.noun} “${preview.name}”?`,
      description: (
        <span className="block space-y-2">
          <span className="block">This deletes it permanently. It cannot be undone; the audit log keeps a record that it was deleted.</span>
          {preview.removes.length ? (
            <span className="block">
              Also removed:
              <span className="mt-1 block list-disc space-y-0.5 pl-5">
                {preview.removes.map((item) => (
                  <span key={item} className="list-item">
                    {item}
                  </span>
                ))}
              </span>
            </span>
          ) : null}
        </span>
      ),
      confirmLabel: "Delete permanently",
      tone: "destructive",
    });
    if (!ok) return;
    startTransition(async () => {
      const result = await removeRecord(kind, id);
      if (result.status === "success") {
        toast.success(result.message);
        onRemoved?.();
        const target = redirectTo ?? result.redirectTo;
        if (target) router.push(target);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    });
  }

  if (!deletionAllowed) return null;
  const busy = pending || checking;
  return (
    <>
      <Button
        type="button"
        variant={iconOnly ? "ghost" : "outline"}
        size={iconOnly ? (size === "xs" ? "icon-xs" : "icon-sm") : size}
        className="text-destructive hover:text-destructive"
        disabled={busy}
        onClick={run}
        aria-label={name ? `Delete ${name}` : label}
        title={iconOnly ? (name ? `Delete ${name}` : label) : undefined}
        data-testid={`remove-${kind}`}
        data-remove-id={id}
      >
        <Trash2 />
        {iconOnly ? null : busy ? "Deleting…" : label}
      </Button>
      {dialog}
    </>
  );
}
