/**
 * Employment terms profiles (Leave Policy Studio, step 1): which leave a
 * person is offered on a day, what it is called, and what a change would
 * touch. Pure and client-safe. Names here are for showing only; every rule
 * uses the leave type's id.
 */
import type { ProfileAmount } from "@/src/modules/hr/lib/profile-amount";

export const PROFILE_LIMITS = { name: 120, description: 500, displayName: 80, helpText: 300, note: 500, reason: 500 } as const;

export type ProfileLeaveRow = {
  leaveTypeId: string;
  isOffered: boolean;
  displayName: string | null;
  helpText: string | null;
  sortOrder: number;
};

/** An activated version. Days are yyyy-mm-dd. */
export type ProfileVersionInUse = { id: string; version: number; effectiveFrom: string; leave: ProfileLeaveRow[]; amounts?: ProfileAmount[] };

export type ProfileAssignmentInUse = {
  profileId: string;
  profileName: string;
  startsOn: string;
  endsOn: string | null;
  versions: ProfileVersionInUse[];
  /** Leave this person may have although the profile does not offer it. */
  exceptions?: LeaveOfferException[];
};

/** An approved exception for one person. Days are yyyy-mm-dd, both included. */
export type LeaveOfferException = { leaveTypeId: string; from: string | null; to: string | null };

export type LeaveTerms = {
  profileId: string;
  profileName: string;
  versionId: string;
  version: number;
  /** Offered leave only, by leave type id. */
  offered: Map<string, ProfileLeaveRow>;
  /** Days a year, by who they fit. */
  amounts: ProfileAmount[];
};

/** The activated version with the latest start on or before the day. */
export function versionOn<T extends { effectiveFrom: string }>(versions: readonly T[], on: string): T | null {
  let best: T | null = null;
  for (const version of versions) {
    if (version.effectiveFrom <= on && (!best || version.effectiveFrom > best.effectiveFrom)) best = version;
  }
  return best;
}

/**
 * The terms a person is under on a day. Null: no profile (or none in force
 * yet), so the organisation's leave types apply as they always did.
 */
export function leaveTermsOn(assignments: readonly ProfileAssignmentInUse[], on: string): LeaveTerms | null {
  const assignment = assignments.find((row) => row.startsOn <= on && (row.endsOn == null || row.endsOn >= on));
  const version = assignment ? versionOn(assignment.versions, on) : null;
  if (!assignment || !version) return null;
  const offered = new Map(version.leave.filter((row) => row.isOffered).map((row) => [row.leaveTypeId, row]));
  for (const row of assignment.exceptions ?? []) {
    if (offered.has(row.leaveTypeId) || (row.from && row.from > on) || (row.to && row.to < on)) continue;
    offered.set(row.leaveTypeId, { leaveTypeId: row.leaveTypeId, isOffered: true, displayName: null, helpText: null, sortOrder: version.leave.length + offered.size });
  }
  return {
    profileId: assignment.profileId,
    profileName: assignment.profileName,
    versionId: version.id,
    version: version.version,
    offered,
    amounts: version.amounts ?? [],
  };
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Today, then every later day the person's terms change. */
export function termChangeDays(assignments: readonly ProfileAssignmentInUse[], today: string): string[] {
  const days = new Set<string>([today]);
  for (const row of assignments) {
    if (row.startsOn > today) days.add(row.startsOn);
    if (row.endsOn && row.endsOn >= today) days.add(nextDay(row.endsOn));
    for (const version of row.versions) if (version.effectiveFrom > today) days.add(version.effectiveFrom);
    for (const extra of row.exceptions ?? []) {
      if (extra.from && extra.from > today) days.add(extra.from);
      if (extra.to && extra.to >= today) days.add(nextDay(extra.to));
    }
  }
  return [...days].sort();
}

export type LeaveChoice = { name: string | null; helpText: string | null; sortOrder: number };

/**
 * How to show one leave type on the request form, or null to leave it out.
 * A type is kept when it is offered today or from a later day already set, so
 * leave after a change can be booked ahead; the server checks the first day.
 */
export function leaveChoiceFrom(assignments: readonly ProfileAssignmentInUse[], leaveTypeId: string, today: string): LeaveChoice | null {
  if (assignments.length === 0) return { name: null, helpText: null, sortOrder: 0 };
  for (const day of termChangeDays(assignments, today)) {
    const terms = leaveTermsOn(assignments, day);
    if (!terms) return { name: null, helpText: null, sortOrder: 0 };
    const row = terms.offered.get(leaveTypeId);
    if (row) return { name: row.displayName, helpText: row.helpText, sortOrder: row.sortOrder };
  }
  return null;
}

/** What the leave is called for someone on a day, for display. */
export function leaveNameOn(assignments: readonly ProfileAssignmentInUse[], leaveType: { id: string; name: string }, on: string): string {
  return leaveTermsOn(assignments, on)?.offered.get(leaveType.id)?.displayName ?? leaveType.name;
}

/** The name on a request: what it was called when asked for, else the type's name now. */
export function leaveRequestTypeName(request: { leaveTypeLabel?: string | null; leaveType: { name: string } }): string {
  return request.leaveTypeLabel || request.leaveType.name;
}

/** Problems that stop a draft being activated. Empty: ready. */
export function checkProfileLeave(rows: readonly ProfileLeaveRow[], leaveTypes: readonly { id: string; name: string; isActive: boolean }[]): string[] {
  const problems: string[] = [];
  const types = new Map(leaveTypes.map((type) => [type.id, type]));
  const offered = rows.filter((row) => row.isOffered);
  if (offered.length === 0) problems.push("Offer at least one kind of leave.");
  const names = new Map<string, string>();
  for (const row of offered) {
    const type = types.get(row.leaveTypeId);
    if (!type) {
      problems.push("One of the leave types no longer exists. Refresh the page.");
      continue;
    }
    if (!type.isActive) problems.push(`${type.name} is switched off in Leave types, so it can't be offered.`);
    const shown = (row.displayName ?? type.name).trim();
    if (shown.length > PROFILE_LIMITS.displayName) problems.push(`"${shown.slice(0, 40)}…" is too long. Use up to ${PROFILE_LIMITS.displayName} characters.`);
    const key = shown.toLowerCase();
    const other = names.get(key);
    if (other) problems.push(`${other} and ${type.name} would both be called "${shown}". Give them different names.`);
    else names.set(key, type.name);
  }
  return [...new Set(problems)];
}

/** What a person has in each leave type now, to warn before a change. */
export type ProfilePersonLeave = {
  employeeId: string;
  name: string;
  /** Days left on open balances, by leave type id. */
  daysLeft: Record<string, number>;
  /** Requests not decided, or approved and not over yet, by leave type id. */
  openRequests: Record<string, number>;
};

export type ProfileImpact = { employeeId: string; name: string; lost: { leaveTypeId: string; daysLeft: number; openRequests: number }[] };

/**
 * People who hold days or requests in leave they would no longer be offered.
 * Nothing is taken from them: balances and requests stay as they are.
 */
export function profileImpact(people: readonly ProfilePersonLeave[], offeredIds: ReadonlySet<string>): ProfileImpact[] {
  return people.flatMap((person) => {
    const ids = new Set([...Object.keys(person.daysLeft), ...Object.keys(person.openRequests)]);
    const lost = [...ids]
      .filter((id) => !offeredIds.has(id))
      .map((leaveTypeId) => ({ leaveTypeId, daysLeft: person.daysLeft[leaveTypeId] ?? 0, openRequests: person.openRequests[leaveTypeId] ?? 0 }))
      .filter((row) => row.daysLeft > 0 || row.openRequests > 0);
    return lost.length > 0 ? [{ employeeId: person.employeeId, name: person.name, lost }] : [];
  });
}

export type AssignmentSpan = { id: string; startsOn: string; endsOn: string | null };

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Giving someone a profile from a day: what happens to the one they have.
 * An open or later-ending one is closed the day before; one already set to
 * start on or after that day has to be cancelled first.
 */
export function planAssignment(existing: readonly AssignmentSpan[], startsOn: string): { ok: true; close: { id: string; endsOn: string } | null } | { ok: false; reason: "later"; startsOn: string } {
  const later = existing.filter((row) => row.startsOn >= startsOn).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
  if (later) return { ok: false, reason: "later", startsOn: later.startsOn };
  const current = existing.find((row) => row.endsOn == null || row.endsOn >= startsOn);
  return { ok: true, close: current ? { id: current.id, endsOn: previousDay(startsOn) } : null };
}

export type ProfileVersionState = "DRAFT" | "DISCARDED" | "SCHEDULED" | "IN_FORCE" | "SUPERSEDED";
export const PROFILE_VERSION_STATE_LABELS: Record<ProfileVersionState, string> = {
  DRAFT: "Draft",
  DISCARDED: "Discarded",
  SCHEDULED: "Starts later",
  IN_FORCE: "In force",
  SUPERSEDED: "Replaced",
};

type VersionStatus = { id: string; status: "DRAFT" | "ACTIVATED" | "DISCARDED"; effectiveFrom: string | null };

export function profileVersionState(version: VersionStatus, all: readonly VersionStatus[], today: string): ProfileVersionState {
  if (version.status !== "ACTIVATED") return version.status;
  if (!version.effectiveFrom || version.effectiveFrom > today) return "SCHEDULED";
  const activated = all.filter((row): row is VersionStatus & { effectiveFrom: string } => row.status === "ACTIVATED" && row.effectiveFrom != null);
  return versionOn(activated, today)?.id === version.id ? "IN_FORCE" : "SUPERSEDED";
}
