"use client";

import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  copyEmploymentProfile,
  createEmploymentProfile,
  deleteEmploymentProfile,
  newEmploymentProfileDraft,
  updateEmploymentProfile,
  type EmploymentProfileState,
} from "@/src/modules/hr/actions/manage-employment-profiles";
import { PROFILE_LIMITS, type ProfileImpact } from "@/src/modules/hr/lib/employment-profile";

const idle: EmploymentProfileState = { status: "idle", message: "" };

/** Add a profile; opens it once created. */
export function CreateEmploymentProfileForm() {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(createEmploymentProfile, idle, (result) => {
    if (result.profileId) router.push(`/people/leave/profiles/${result.profileId}`);
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="employment-profile-create">
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" maxLength={PROFILE_LIMITS.name} required placeholder="Contract employees" className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description (optional)</span>
        <Input name="description" maxLength={PROFILE_LIMITS.description} disabled={busy} />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        <Plus />
        Add profile
      </Button>
    </form>
  );
}

/** Name, description and archive switch; delete only before first activation. */
export function EmploymentProfileDetailsForm({
  profile,
  canDelete,
}: {
  profile: { id: string; name: string; description: string | null; isArchived: boolean };
  canDelete: boolean;
}) {
  const router = useRouter();
  const [onSubmit, saving] = useToastFormAction(updateEmploymentProfile, idle, () => router.refresh());
  const [remove, removing] = useToastAction(deleteEmploymentProfile, idle, () => router.push("/people/leave/profiles"));
  const [confirm, dialog] = useConfirm();
  const busy = saving || removing;
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="profileId" value={profile.id} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name</span>
        <Input name="name" defaultValue={profile.name} maxLength={PROFILE_LIMITS.name} required className="w-64" disabled={busy} />
      </label>
      <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
        <span className="text-muted-foreground">Description</span>
        <Input name="description" defaultValue={profile.description ?? ""} maxLength={PROFILE_LIMITS.description} disabled={busy} />
      </label>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="isArchived" defaultChecked={profile.isArchived} className="size-4" disabled={busy} />
        Archived
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        Save
      </Button>
      {canDelete ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Delete "${profile.name}"?`, description: "It was never activated, so nothing depends on it.", confirmLabel: "Delete", tone: "destructive" }))) return;
            const data = new FormData();
            data.set("profileId", profile.id);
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

/** Start a new draft copied from the latest activated version. */
/** A new profile starting from this one's leave and days. */
export function CopyEmploymentProfileForm({ profileId, name }: { profileId: string; name: string }) {
  const router = useRouter();
  const [onSubmit, busy] = useToastFormAction(copyEmploymentProfile, idle, (result) => {
    if (result.profileId) router.push(`/people/leave/profiles/${result.profileId}`);
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="employment-profile-copy">
      <input type="hidden" name="profileId" value={profileId} />
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted-foreground">Name of the copy</span>
        <Input name="name" defaultValue={`${name} copy`.slice(0, PROFILE_LIMITS.name)} maxLength={PROFILE_LIMITS.name} required className="w-64" disabled={busy} />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        <Plus />
        Copy this profile
      </Button>
      <span className="text-xs text-muted-foreground">Copies its leave and days as a draft. Nobody is moved.</span>
    </form>
  );
}

export function NewEmploymentProfileDraftButton({ profileId, label }: { profileId: string; label: string }) {
  const router = useRouter();
  const [run, busy] = useToastAction(newEmploymentProfileDraft, idle, () => router.refresh());
  return (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      onClick={() => {
        const data = new FormData();
        data.set("profileId", profileId);
        run(data);
      }}
    >
      <Plus />
      {label}
    </Button>
  );
}

/** Who holds days or requests in leave they would no longer be offered. */
export function ProfileImpactList({ impact, typeName, peopleCount }: { impact: readonly ProfileImpact[]; typeName: ReadonlyMap<string, string>; peopleCount: number }) {
  if (peopleCount === 0) return null;
  return (
    <div className="space-y-2 text-sm" data-testid="employment-profile-impact">
      {impact.length === 0 ? (
        <p className="text-muted-foreground">
          {peopleCount} {peopleCount === 1 ? "person" : "people"} affected. Nobody holds days or requests in leave this leaves out.
        </p>
      ) : (
        <>
          <p className="font-medium">
            {impact.length} of {peopleCount} {peopleCount === 1 ? "person" : "people"} would no longer be offered leave they have days or requests in:
          </p>
          <ul className="list-disc space-y-0.5 pl-5">
            {impact.map((person) => (
              <li key={person.employeeId}>
                {person.name}:{" "}
                {person.lost
                  .map((row) =>
                    [
                      `${typeName.get(row.leaveTypeId) ?? "Leave"}`,
                      row.daysLeft > 0 ? `${row.daysLeft} ${row.daysLeft === 1 ? "day" : "days"} left` : null,
                      row.openRequests > 0 ? `${row.openRequests} open ${row.openRequests === 1 ? "request" : "requests"}` : null,
                    ]
                      .filter(Boolean)
                      .join(", "),
                  )
                  .join("; ")}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">Their days and requests stay as they are. They just can&apos;t ask for more of that leave.</p>
        </>
      )}
    </div>
  );
}
