"use client";

import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  createSickPolicy,
  deleteSickPolicy,
  newSickPolicyDraft,
  updateSickPolicy,
  type SickPolicyState,
} from "@/src/modules/hr/actions/manage-sick-policies";

const idle: SickPolicyState = { status: "idle", message: "" };

/** Add a policy; opens it once created. */
export function CreateSickPolicyForm() {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(createSickPolicy, idle, (result) => {
    if (result.policyId) router.push(`/people/leave/sick-policies/${result.policyId}`);
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="sick-policy-create">
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" maxLength={120} required className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description (optional)</span>
        <Input name="description" maxLength={500} disabled={busy} />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        <Plus />
        Add policy
      </Button>
    </form>
  );
}

/** Name, description and archive switch; delete only before first activation. */
export function SickPolicyDetailsForm({
  policy,
  everActivated,
}: {
  policy: { id: string; name: string; description: string | null; isArchived: boolean };
  everActivated: boolean;
}) {
  const router = useRouter();
  const [onSubmit, saving] = useToastFormAction(updateSickPolicy, idle, () => router.refresh());
  const [remove, removing] = useToastAction(deleteSickPolicy, idle, () => router.push("/people/leave/sick-policies"));
  const [confirm, dialog] = useConfirm();
  const busy = saving || removing;
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="policyId" value={policy.id} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" defaultValue={policy.name} maxLength={120} required className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description</span>
        <Input name="description" defaultValue={policy.description ?? ""} maxLength={500} disabled={busy} />
      </label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="isArchived" defaultChecked={policy.isArchived} className="size-4" disabled={busy} />
        Archived (covers nobody)
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        Save
      </Button>
      {!everActivated ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Delete "${policy.name}"?`, description: "It was never activated, so nothing depends on it.", confirmLabel: "Delete", tone: "destructive" }))) return;
            const data = new FormData();
            data.set("policyId", policy.id);
            remove(data);
          }}
        >
          <Trash2 />
          Delete
        </Button>
      ) : null}
      {dialog}
    </form>
  );
}

/** Start a new draft copied from the latest version. */
export function NewSickPolicyDraftButton({ policyId, label }: { policyId: string; label: string }) {
  const router = useRouter();
  const [run, busy] = useToastAction(newSickPolicyDraft, idle, () => router.refresh());
  return (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      onClick={() => {
        const data = new FormData();
        data.set("policyId", policyId);
        run(data);
      }}
    >
      <Plus />
      {label}
    </Button>
  );
}
