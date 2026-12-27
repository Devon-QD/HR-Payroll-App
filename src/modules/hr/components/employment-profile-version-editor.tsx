"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CircleAlert, Save } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  activateEmploymentProfileVersion,
  discardEmploymentProfileDraft,
  saveEmploymentProfileDraft,
  type EmploymentProfileState,
} from "@/src/modules/hr/actions/manage-employment-profiles";
import { ProfileImpactList } from "@/src/modules/hr/components/employment-profile-forms";
import { emptyAmount, ProfileAmountRows, readAmountDraft, toAmountDraft, type AmountDraft } from "@/src/modules/hr/components/profile-amount-rows";
import type { ProfileJobClass, ProfileLeaveType } from "@/src/modules/hr/data/get-employment-profiles";
import { checkProfileLeave, PROFILE_LIMITS, profileImpact, type ProfileLeaveRow, type ProfilePersonLeave } from "@/src/modules/hr/lib/employment-profile";
import { sourceProblem, type CitedSource } from "@/src/modules/hr/lib/policy-source";
import { checkProfileAmounts, type ProfileAmount } from "@/src/modules/hr/lib/profile-amount";

const idle: EmploymentProfileState = { status: "idle", message: "" };

/** The version's rows in order, then any leave type it says nothing about yet (not offered). */
function startingRows(initial: readonly ProfileLeaveRow[], leaveTypes: readonly ProfileLeaveType[]): ProfileLeaveRow[] {
  const known = new Set(leaveTypes.map((type) => type.id));
  const rows = initial.filter((row) => known.has(row.leaveTypeId));
  const listed = new Set(rows.map((row) => row.leaveTypeId));
  return [
    ...rows,
    ...leaveTypes.filter((type) => type.isActive && !listed.has(type.id)).map((type) => ({ leaveTypeId: type.id, isOffered: false, displayName: null, helpText: null, sortOrder: 0 })),
  ];
}

/** One draft: which leave is offered, what it is called, and in what order. */
export function EmploymentProfileVersionEditor({
  versionId,
  version,
  initial,
  initialAmounts,
  jobClasses,
  sources,
  versionSourceIds,
  leaveTypes,
  people,
  today,
}: {
  versionId: string;
  version: number;
  initial: ProfileLeaveRow[];
  initialAmounts: ProfileAmount[];
  jobClasses: ProfileJobClass[];
  sources: CitedSource[];
  /** Sources the whole version relies on. */
  versionSourceIds: string[];
  leaveTypes: ProfileLeaveType[];
  /** People under the profile now or later. */
  people: ProfilePersonLeave[];
  today: string;
}) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [rows, setRows] = useState(() => startingRows(initial, leaveTypes));
  const [amounts, setAmounts] = useState<AmountDraft[]>(() => initialAmounts.map(toAmountDraft));
  const [saved, setSaved] = useState(() => JSON.stringify([startingRows(initial, leaveTypes), initialAmounts.map(toAmountDraft)]));
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const current = JSON.stringify([rows, amounts]);
  const [save, saving] = useToastAction(saveEmploymentProfileDraft, idle, () => {
    setSaved(current);
    router.refresh();
  });
  const [activate, activating] = useToastAction(activateEmploymentProfileVersion, idle, () => router.refresh());
  const [discard, discarding] = useToastAction(discardEmploymentProfileDraft, idle, () => router.refresh());
  const busy = saving || activating || discarding;
  const dirty = current !== saved;
  const types = useMemo(() => new Map(leaveTypes.map((type) => [type.id, type])), [leaveTypes]);
  const typeName = useMemo(() => new Map(leaveTypes.map((type) => [type.id, type.name])), [leaveTypes]);
  // Only leave that is offered and has a balance keeps its days.
  const counted = new Set(rows.filter((row) => row.isOffered && types.get(row.leaveTypeId)?.requiresBalance).map((row) => row.leaveTypeId));
  const days = amounts.filter((row) => counted.has(row.leaveTypeId)).map(readAmountDraft);
  const dayProblems = checkProfileAmounts(days, leaveTypes, jobClasses);
  const problems = [...checkProfileLeave(rows, leaveTypes), ...dayProblems];
  const cited = new Set([...versionSourceIds, ...days.flatMap((row) => row.sourceId ?? [])]);
  const unready = sources.flatMap((source) => {
    const problem = cited.has(source.id) ? sourceProblem(source, effectiveFrom || today) : null;
    return problem ? [{ id: source.id, problem }] : [];
  });
  const impact = profileImpact(people, new Set(rows.filter((row) => row.isOffered).map((row) => row.leaveTypeId)));

  const change = (index: number, values: Partial<ProfileLeaveRow>) => setRows((list) => list.map((row, at) => (at === index ? { ...row, ...values } : row)));
  const move = (index: number, by: number) =>
    setRows((list) => {
      const next = [...list];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row!);
      return next;
    });

  return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-5" data-testid="employment-profile-draft">
      <div>
        <h2 className="text-base font-semibold text-heading">Draft: version {version}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tick the leave this group is offered. A name here only changes what these people see; the rules stay with the leave type.</p>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((row, index) => {
          const type = types.get(row.leaveTypeId)!;
          return (
            <li key={row.leaveTypeId} className="grid items-center gap-3 py-3 md:grid-cols-[14rem_14rem_1fr_auto]">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="size-4" checked={row.isOffered} disabled={busy} onChange={(event) => change(index, { isOffered: event.target.checked })} />
                {type.name}
                {!type.isActive ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal">Switched off</span> : null}
              </label>
              <Input
                aria-label={`Name shown for ${type.name}`}
                placeholder={type.name}
                maxLength={PROFILE_LIMITS.displayName}
                value={row.displayName ?? ""}
                disabled={busy || !row.isOffered}
                onChange={(event) => change(index, { displayName: event.target.value || null })}
              />
              <Input
                aria-label={`Note for ${type.name}`}
                placeholder="Note for the employee (optional)"
                maxLength={PROFILE_LIMITS.helpText}
                value={row.helpText ?? ""}
                disabled={busy || !row.isOffered}
                onChange={(event) => change(index, { helpText: event.target.value || null })}
              />
              <span className="flex">
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${type.name} up`} disabled={busy || index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp />
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${type.name} down`} disabled={busy || index === rows.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown />
                </Button>
              </span>
              {row.isOffered && !type.requiresBalance ? (
                <p className="text-xs text-muted-foreground md:col-span-4">{type.linkedLeaveType ? `Its days come from ${type.linkedLeaveType.name}.` : "No balance: people can ask for it, and no days are taken from them."}</p>
              ) : null}
              {counted.has(row.leaveTypeId) ? (
                <ProfileAmountRows
                  leaveName={type.name}
                  amounts={amounts}
                  leaveTypeId={row.leaveTypeId}
                  jobClasses={jobClasses}
                  sources={sources}
                  disabled={busy}
                  onAdd={() => setAmounts((list) => [...list, emptyAmount(row.leaveTypeId)])}
                  onChange={(key, values) => setAmounts((list) => list.map((item) => (item.key === key ? { ...item, ...values } : item)))}
                  onRemove={(key) => setAmounts((list) => list.filter((item) => item.key !== key))}
                />
              ) : null}
            </li>
          );
        })}
      </ul>

      {problems.length > 0 ? (
        <ul className="space-y-1 text-sm text-destructive">
          {problems.map((problem) => (
            <li key={problem} className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {problem}
            </li>
          ))}
        </ul>
      ) : null}

      {unready.length > 0 ? (
        <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-4 text-sm" data-testid="profile-unchecked-sources">
          <p className="font-medium">You can save this draft, but not activate it yet</p>
          <ul className="list-disc space-y-1 pl-5">
            {unready.map((row) => (
              <li key={row.id}>
                {row.problem}{" "}
                <Link href={`/people/leave/sources/${row.id}`} className="text-primary hover:underline">Open it</Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ProfileImpactList impact={impact} typeName={typeName} peopleCount={people.length} />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={busy || !dirty || dayProblems.length > 0}
          onClick={() => {
            const data = new FormData();
            data.set("versionId", versionId);
            data.set("leave", JSON.stringify(rows));
            data.set("amounts", JSON.stringify(days));
            save(data);
          }}
        >
          <Save />
          Save draft
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Discard version ${version}?`, description: "The draft is kept in the history as discarded.", confirmLabel: "Discard", tone: "destructive" }))) return;
            const data = new FormData();
            data.set("versionId", versionId);
            discard(data);
          }}
        >
          Discard draft
        </Button>
        {dirty ? <span className="text-sm text-muted-foreground">Unsaved changes. Save before activating.</span> : null}
      </div>

      <form
        className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
        data-testid="employment-profile-activate"
        onSubmit={(event) => {
          event.preventDefault();
          activate(new FormData(event.currentTarget));
        }}
      >
        <input type="hidden" name="versionId" value={versionId} />
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Starts on</span>
          <Input type="date" name="effectiveFrom" min={today} value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} disabled={busy || dirty} required />
        </label>
        <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
          <span className="font-medium">What changed (optional)</span>
          <Input name="changeNote" maxLength={PROFILE_LIMITS.note} disabled={busy || dirty} />
        </label>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="reviewed" className="size-4" disabled={busy || dirty} required />
          I have checked the leave offered and who it affects
        </label>
        <Button type="submit" size="sm" disabled={busy || dirty || problems.length > 0 || unready.length > 0}>
          Activate version {version}
        </Button>
      </form>
      {dialog}
    </section>
  );
}
