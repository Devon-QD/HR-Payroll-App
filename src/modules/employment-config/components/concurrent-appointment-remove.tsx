"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { RemoveInErrorDialog } from "@/src/components/app/overlays/remove-in-error-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { removeConcurrentAppointmentInError } from "@/src/modules/employment-config/actions/concurrent-appointment";

/**
 * "Remove — added in error": deletes an appointment that should never have
 * been recorded. When something hangs off it the dialog says what, and
 * points to "Cancel (recorded in error)", which keeps it on file.
 */
export function ConcurrentAppointmentRemove({
  employeeId,
  recordId,
  reference,
  blockers,
}: {
  employeeId: string;
  recordId: string;
  reference: string;
  blockers: string[];
}) {
  const router = useRouter();
  const deletionAllowed = useRecordDeletionAllowed();
  const [open, setOpen] = useState(false);
  if (!deletionAllowed) return null;
  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Trash2 />
        Remove — added in error
      </Button>
      <RemoveInErrorDialog
        open={open}
        onOpenChange={setOpen}
        title={`Remove ${reference}?`}
        description="It is deleted as if it was never recorded. The audit trail keeps what it said and your reason."
        blockedReasons={blockers.length ? blockers : undefined}
        blockedHint="Use Cancel (recorded in error) instead; it stays on file, marked as cancelled."
        onRemove={async (reason) => {
          const result = await removeConcurrentAppointmentInError({ employeeId, recordId, reason });
          if (result.ok) {
            toast.success(result.message);
            router.push(`/people/employees/${employeeId}/contracts`);
          }
          return result;
        }}
      />
    </>
  );
}
