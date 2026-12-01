"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  confirmCopy,
  useConfirmSubmit,
} from "@/src/components/app/overlays/confirm-dialog";
import {
  deleteAllJobDescriptions,
  deleteJobDescription,
  type DeleteJobDescriptionsFormState,
} from "@/src/modules/hr/actions/delete-job-descriptions";

const initialState: DeleteJobDescriptionsFormState = {
  status: "idle",
  message: "",
};

export function DeleteAllJobDescriptionsButton({
  versionCount,
}: {
  versionCount: number;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    deleteAllJobDescriptions,
    initialState,
  );
  const confirmSubmit = useConfirmSubmit();

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [router, state]);

  if (versionCount < 1) {
    return null;
  }

  return (
    <form
      action={action}
      onSubmit={confirmSubmit.handler({
        ...confirmCopy(
          `Permanently delete all ${versionCount} job description${
            versionCount === 1 ? "" : "s"
          }?\n\nContracts keep their job titles, but the documents are removed from the catalog, employee profiles, and assignments. This cannot be undone.`,
        ),
        confirmLabel: "Delete all",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="confirmed" value="on" />
      <Button type="submit" variant="destructive" disabled={pending}>
        <Trash2 />
        {pending ? "Deleting…" : "Delete all"}
      </Button>
      {confirmSubmit.dialog}
    </form>
  );
}

export function DeleteJobDescriptionButton({
  jobDescriptionId,
  title,
}: {
  jobDescriptionId: string;
  title: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    deleteJobDescription,
    initialState,
  );
  const confirmSubmit = useConfirmSubmit();

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [router, state]);

  return (
    <form
      action={action}
      onSubmit={confirmSubmit.handler({
        ...confirmCopy(
          `Permanently delete “${title}”?\n\nContracts keep their job titles, but this document is removed from the catalog and employee profiles. This cannot be undone.`,
        ),
        confirmLabel: "Delete",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="id" value={jobDescriptionId} />
      <input type="hidden" name="confirmed" value="on" />
      <Button
        type="submit"
        variant="destructive"
        size="sm"
        disabled={pending}
      >
        <Trash2 />
        {pending ? "Deleting…" : "Delete"}
      </Button>
      {confirmSubmit.dialog}
    </form>
  );
}
