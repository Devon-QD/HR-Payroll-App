"use client";

import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { assignEmploymentProfile, endEmploymentProfileAssignment, type EmploymentProfileState } from "@/src/modules/hr/actions/manage-employment-profiles";
import { ProfileImpactList } from "@/src/modules/hr/components/employment-profile-forms";
import type { ProfileLeaveType, ProfilePerson } from "@/src/modules/hr/data/get-employment-profiles";
import { PROFILE_LIMITS, profileImpact, versionOn, type ProfileVersionInUse } from "@/src/modules/hr/lib/employment-profile";

const idle: EmploymentProfileState = { status: "idle", message: "" };

/** Who is under the profile, and adding more people from a day. */
export function EmploymentProfilePeople({
  profileId,
  isArchived,
  versions,
  leaveTypes,
  people,
  today,
}: {
  profileId: string;
  isArchived: boolean;
  versions: ProfileVersionInUse[];
  leaveTypes: ProfileLeaveType[];
  people: ProfilePerson[];
  today: string;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [reason, setReason] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [assign, assigning] = useToastAction(assignEmploymentProfile, idle, () => {
    setChosen(new Set());
    setReason("");
    setReviewed(false);
    router.refresh();
  });
  const typeName = useMemo(() => new Map(leaveTypes.map((type) => [type.id, type.name])), [leaveTypes]);

  const under = people.flatMap((person) => person.assignments.filter((row) => row.profileId === profileId && (row.endsOn == null || row.endsOn >= today)).map((row) => ({ person, row })));
  // Someone already under it with no last day has nothing to add.
  const settled = new Set(under.filter(({ row }) => row.endsOn == null).map(({ person }) => person.employeeId));
  const words = query.trim().toLowerCase();
  const listed = people.filter((person) => !settled.has(person.employeeId) && (words === "" || `${person.name} ${person.employeeNumber}`.toLowerCase().includes(words)));
  const version = versionOn(versions, startsOn);
  const picked = people.filter((person) => chosen.has(person.employeeId));
  const impact = version ? profileImpact(picked, new Set(version.leave.filter((row) => row.isOffered).map((row) => row.leaveTypeId))) : [];

  return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-5" data-testid="employment-profile-people">
      <h2 className="text-base font-semibold text-heading">People under this profile</h2>
      {under.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {under.map(({ person, row }) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
              <span className="w-full font-medium sm:w-48">
                {person.name} <span className="font-normal text-muted-foreground">{person.employeeNumber}</span>
              </span>
              <span className="min-w-0 flex-1 text-muted-foreground">
                {row.startsOn > today ? "Starts" : "Since"} {formatDisplayDate(row.startsOn)}
                {row.endsOn ? `, until ${formatDisplayDate(row.endsOn)}` : ""}
                {row.reason ? ` · ${row.reason}` : ""}
              </span>
              <EndAssignment id={row.id} name={person.name} startsLater={row.startsOn > today} today={today} />
            </li>
          ))}
        </ul>
      )}

      {isArchived ? null : (
        <form
          className="space-y-4 border-t border-border pt-4"
          data-testid="employment-profile-assign"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData();
            data.set("profileId", profileId);
            data.set("startsOn", startsOn);
            data.set("reason", reason);
            if (reviewed) data.set("reviewed", "on");
            for (const id of chosen) data.append("employeeId", id);
            assign(data);
          }}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h3 className="text-sm font-semibold text-heading">Add people</h3>
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a person" aria-label="Find a person" className="w-56" />
          </div>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {listed.length === 0 ? <li className="p-3 text-sm text-muted-foreground">No one to add.</li> : null}
            {listed.map((person) => {
              const now = person.assignments.find((row) => row.startsOn <= today && (row.endsOn == null || row.endsOn >= today));
              return (
                <li key={person.employeeId}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={chosen.has(person.employeeId)}
                      disabled={assigning}
                      onChange={(event) => {
                        const next = new Set(chosen);
                        if (event.target.checked) next.add(person.employeeId);
                        else next.delete(person.employeeId);
                        setChosen(next);
                      }}
                    />
                    <span className="flex-1">
                      {person.name} <span className="text-muted-foreground">{person.employeeNumber}</span>
                    </span>
                    <span className="text-muted-foreground">{now ? `Now under ${now.profileName}` : "No profile"}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {version ? (
            <ProfileImpactList impact={impact} typeName={typeName} peopleCount={picked.length} />
          ) : (
            <p className="text-sm text-destructive">No version of this profile is in force on that day.</p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">From</span>
              <Input type="date" min={today} value={startsOn} onChange={(event) => setStartsOn(event.target.value)} disabled={assigning} required />
            </label>
            <label className="grid min-w-56 flex-1 gap-1.5 text-sm">
              <span className="font-medium">Reason</span>
              <Input value={reason} onChange={(event) => setReason(event.target.value)} minLength={5} maxLength={PROFILE_LIMITS.reason} placeholder="Signed contract, letter or decision" disabled={assigning} required />
            </label>
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} disabled={assigning} required />
              I have checked what changes for them
            </label>
            <Button type="submit" size="sm" disabled={assigning || picked.length === 0 || !version}>
              <UserPlus />
              {picked.length > 1 ? `Add ${picked.length} people` : "Add person"}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Choose a last day, or cancel a change that has not started. */
function EndAssignment({ id, name, startsLater, today }: { id: string; name: string; startsLater: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [endsOn, setEndsOn] = useState(today);
  const [run, busy] = useToastAction(endEmploymentProfileAssignment, idle, () => {
    setOpen(false);
    router.refresh();
  });
  const send = () => {
    const data = new FormData();
    data.set("assignmentId", id);
    if (!startsLater) data.set("endsOn", endsOn);
    run(data);
  };
  if (startsLater) {
    return (
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={send} aria-label={`Cancel the change for ${name}`}>
        Cancel
      </Button>
    );
  }
  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`End this profile for ${name}`}>
        End
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <Input type="date" aria-label={`Last day for ${name}`} min={today} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} disabled={busy} className="w-40" />
      <Button type="button" size="sm" disabled={busy || !endsOn} onClick={send}>
        Set last day
      </Button>
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
        Close
      </Button>
    </span>
  );
}
