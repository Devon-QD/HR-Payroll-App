"use client";

import { useRouter } from "next/navigation";
import { FilePlus2, ShieldOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import {
  addLeaveDocument,
  waiveLeaveDocument,
  type LeaveDocumentFormState,
} from "@/src/modules/hr/actions/manage-leave-documents";
import { DOCUMENT_WAIVER_REASON_MIN } from "@/src/modules/hr/lib/leave-document-rules";

const idle: LeaveDocumentFormState = { status: "idle", message: "" };

/** Add a file to a request that was already sent. */
export function AddLeaveDocumentForm({ leaveRequestId }: { leaveRequestId: string }) {
  const router = useRouter();
  const [onSubmit, pending] = useToastFormAction(addLeaveDocument, idle, () => router.refresh(), { resetOnSuccess: true });
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2" data-testid="leave-document-add">
      <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Add a document</span>
        <Input name="attachment" type="file" accept=".pdf,.doc,.docx,image/*" required disabled={pending} className="max-w-xs" />
      </label>
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        <FilePlus2 />
        {pending ? "Adding…" : "Add"}
      </Button>
    </form>
  );
}

/** HR waives the missing document on this one request, with a reason. */
export function WaiveLeaveDocumentForm({ leaveRequestId }: { leaveRequestId: string }) {
  const router = useRouter();
  const [onSubmit, pending] = useToastFormAction(waiveLeaveDocument, idle, () => router.refresh());
  return (
    <form onSubmit={onSubmit} className="space-y-2" data-testid="leave-document-waive">
      <input type="hidden" name="leaveRequestId" value={leaveRequestId} />
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Waive the document</span>
        <Textarea name="reason" rows={2} required minLength={DOCUMENT_WAIVER_REASON_MIN} disabled={pending} placeholder="Why it is not needed this time" />
      </label>
      <p className="text-xs text-muted-foreground">The reason and your name are kept on the request and in the audit log.</p>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        <ShieldOff />
        Waive
      </Button>
    </form>
  );
}
