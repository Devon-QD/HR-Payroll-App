"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getProfileJobClasses, getProfileLeaveTypes } from "@/src/modules/hr/data/get-employment-profiles";
import { toProfileAmount } from "@/src/modules/hr/data/get-leave-terms";
import { getCitableSources } from "@/src/modules/hr/data/get-policy-sources";
import { checkProfileLeave, PROFILE_LIMITS, planAssignment, versionOn, type ProfileLeaveRow } from "@/src/modules/hr/lib/employment-profile";
import { checkProfileAmounts, PROFILE_AMOUNT_LIMITS, type ProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { POLICY_SOURCE_LIMITS, sourceProblem } from "@/src/modules/hr/lib/policy-source";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { liveEmploymentContractWhere } from "@/src/modules/hr/services/expire-ended-employment-contracts";
import { missingPolicyCheck } from "@/src/modules/hr/services/policy-checks";
import { applyProfileBalances, ProfileBalancesChanged } from "@/src/modules/hr/services/profile-balances";

export type EmploymentProfileState = { status: "idle" | "error" | "success"; message: string; profileId?: string };

const NO_ORG =
  "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.";
const GONE = "We couldn't find this profile. It may have been deleted. Refresh the page.";

/** A refusal found inside a transaction, in plain words. */
class Refused extends Error {}

const fail = (message: string): EmploymentProfileState => ({ status: "error", message });
const done = (message: string, profileId?: string): EmploymentProfileState => ({ status: "success", message, profileId });

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function readDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

const iso = (value: Date) => value.toISOString().slice(0, 10);

async function context() {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: NO_ORG } as const;
  return { userId: actor.actor.userId, organizationId } as const;
}

function revalidate(profileId?: string) {
  revalidatePath("/people/leave/profiles");
  if (profileId) revalidatePath(`/people/leave/profiles/${profileId}`);
  revalidatePath("/me/leave");
  revalidatePath("/me/leave/new");
  revalidatePath("/people/leave/new");
}

/** Runs a change, turning a refusal or a lost race into a message. */
async function attempt(run: () => Promise<EmploymentProfileState>): Promise<EmploymentProfileState> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refused) return fail(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("Someone else saved the same change first. Refresh the page and try again.");
    }
    if (error instanceof Error && error.message.includes("employee_profile_assignments_no_overlap")) {
      return fail("Someone else changed this person's profile first. Refresh the page and try again.");
    }
    throw error;
  }
}

function readDetails(formData: FormData): { name: string; description: string | null } | string {
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  if (name.length < 2 || name.length > PROFILE_LIMITS.name) return `Give the profile a name of 2 to ${PROFILE_LIMITS.name} characters.`;
  if (description && description.length > PROFILE_LIMITS.description) return `Keep the description under ${PROFILE_LIMITS.description} characters.`;
  return { name, description };
}

async function nameTaken(organizationId: string, name: string, exceptId?: string) {
  const row = await prisma.employmentProfile.findFirst({
    where: { organizationId, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  return row != null;
}

/** New profile. Its first draft offers every leave type in use, as everyone has now. */
export async function createEmploymentProfile(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const details = readDetails(formData);
  if (typeof details === "string") return fail(details);
  if (await nameTaken(ctx.organizationId, details.name)) return fail(`There is already a profile called "${details.name}".`);
  const types = (await getProfileLeaveTypes(ctx.organizationId)).filter((type) => type.isActive);
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const profile = await prisma.$transaction(async (tx) => {
      const created = await tx.employmentProfile.create({
        data: {
          organizationId: ctx.organizationId,
          ...details,
          createdByUserId: ctx.userId,
          versions: {
            create: {
              version: 1,
              createdByUserId: ctx.userId,
              leave: { create: types.map((type, index) => ({ leaveTypeId: type.id, isOffered: true, sortOrder: index })) },
            },
          },
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "EmploymentProfile", entityId: created.id, description: `Added the employment profile "${details.name}" (draft).`, newValues: details, ...metadata });
      return created;
    });
    revalidate(profile.id);
    return done(`"${details.name}" added as a draft. Choose its leave, then activate it.`, profile.id);
  });
}

/** An approval route set for this profile has to be ended first. */
async function refuseWhileRouted(tx: Prisma.TransactionClient, organizationId: string, profileId: string, what: string) {
  const rules = await tx.governanceRule.count({ where: { organizationId, scopeType: "PROFILE", scopeId: profileId, endedAt: null } });
  if (rules > 0) throw new Refused(`An approval workflow is set for this profile. End that in Workflow Studio first, then ${what} it.`);
}

/** Rename, describe, archive or bring back. Archiving is refused while anyone is under it. */
export async function updateEmploymentProfile(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const id = text(formData, "profileId");
  const details = readDetails(formData);
  if (typeof details === "string") return fail(details);
  const isArchived = formData.get("isArchived") === "on";
  if (await nameTaken(ctx.organizationId, details.name, id)) return fail(`There is already a profile called "${details.name}".`);
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const archivedNow = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "employment-profile", id);
      const before = await tx.employmentProfile.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { name: true, description: true, isArchived: true } });
      if (!before) throw new Refused(GONE);
      if (isArchived && !before.isArchived) {
        const people = await tx.employeeProfileAssignment.count({ where: { profileId: id, OR: [{ endsOn: null }, { endsOn: { gte: new Date(`${todayIsoDate()}T00:00:00.000Z`) } }] } });
        if (people > 0) throw new Refused(`${people} ${people === 1 ? "person is" : "people are"} under this profile now or later. Give them another one first, then archive it.`);
      }
      if (isArchived && !before.isArchived) await refuseWhileRouted(tx, ctx.organizationId, id, "archive");
      await tx.employmentProfile.update({ where: { id }, data: { ...details, isArchived } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "EmploymentProfile", entityId: id, description: `${isArchived && !before.isArchived ? "Archived" : "Changed"} the employment profile "${before.name}".`, oldValues: before, newValues: { ...details, isArchived }, ...metadata });
      return isArchived && !before.isArchived;
    });
    revalidate(id);
    return done(archivedNow ? "Archived. It can't be given to anyone now." : "Saved.");
  });
}

/** Delete a profile that was never activated and never given to anyone. */
export async function deleteEmploymentProfile(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const id = text(formData, "profileId");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const name = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "employment-profile", id);
      const row = await tx.employmentProfile.findFirst({
        where: { id, organizationId: ctx.organizationId },
        select: { name: true, _count: { select: { assignments: true, versions: { where: { status: "ACTIVATED" } } } } },
      });
      if (!row) return null;
      if (row._count.versions > 0 || row._count.assignments > 0) throw new Refused(`"${row.name}" has been activated, so it is kept for history. Archive it instead.`);
      await refuseWhileRouted(tx, ctx.organizationId, id, "delete");
      await tx.employmentProfile.delete({ where: { id } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "DELETE", entityType: "EmploymentProfile", entityId: id, description: `Deleted the employment profile "${row.name}" (never activated).`, oldValues: { name: row.name }, ...metadata });
      return row.name;
    });
    revalidate();
    return done(name ? `"${name}" deleted.` : "Already deleted.");
  });
}

/** The leave rows sent by the editor, tidied. Null: unreadable. */
function readLeave(raw: string): ProfileLeaveRow[] | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data.length > 500) return null;
  const words = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  const rows = new Map<string, ProfileLeaveRow>();
  for (const item of data as Record<string, unknown>[]) {
    if (!item || typeof item.leaveTypeId !== "string" || rows.has(item.leaveTypeId)) return null;
    rows.set(item.leaveTypeId, {
      leaveTypeId: item.leaveTypeId,
      isOffered: item.isOffered === true,
      displayName: words(item.displayName, PROFILE_LIMITS.displayName),
      helpText: words(item.helpText, PROFILE_LIMITS.helpText),
      sortOrder: rows.size,
    });
  }
  return [...rows.values()];
}

/** The days a year sent by the editor. Undefined: not sent. Null: unreadable. */
function readAmounts(raw: string): Omit<ProfileAmount, "id">[] | null | undefined {
  if (raw === "") return undefined;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data.length > PROFILE_AMOUNT_LIMITS.rows) return null;
  const number = (value: unknown, max: number) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value * 100) / 100 : NaN);
  const orNull = (value: unknown, max: number) => (value == null ? null : number(value, max));
  const rows = (data as Record<string, unknown>[]).map((item) => ({
    leaveTypeId: typeof item?.leaveTypeId === "string" ? item.leaveTypeId : "",
    daysPerYear: number(item?.daysPerYear, PROFILE_AMOUNT_LIMITS.days),
    minimumServiceMonths: number(item?.minimumServiceMonths, PROFILE_AMOUNT_LIMITS.serviceMonths),
    maximumServiceMonths: orNull(item?.maximumServiceMonths, PROFILE_AMOUNT_LIMITS.serviceMonths),
    minimumSalary: orNull(item?.minimumSalary, PROFILE_AMOUNT_LIMITS.salary),
    maximumSalary: orNull(item?.maximumSalary, PROFILE_AMOUNT_LIMITS.salary),
    jobClassificationId: typeof item?.jobClassificationId === "string" && item.jobClassificationId ? item.jobClassificationId : null,
    prorateFirstYear: item?.prorateFirstYear !== false,
    prorateFinalYear: item?.prorateFinalYear !== false,
    sourceId: typeof item?.sourceId === "string" && item.sourceId ? item.sourceId : null,
    sourceClause: typeof item?.sourceClause === "string" && item.sourceClause.trim() ? item.sourceClause.trim().slice(0, POLICY_SOURCE_LIMITS.clause) : null,
  }));
  return rows.some((row) => !row.leaveTypeId || Object.values(row).some((value) => Number.isNaN(value))) ? null : rows;
}

/** Save the draft's leave and days a year. Checked for activation later. */
export async function saveEmploymentProfileDraft(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const versionId = text(formData, "versionId");
  const leave = readLeave(text(formData, "leave"));
  if (!leave) return fail("The draft could not be read. Refresh the page and try again.");
  const types = await getProfileLeaveTypes(ctx.organizationId);
  const own = new Set(types.map((type) => type.id));
  if (leave.some((row) => !own.has(row.leaveTypeId))) return fail("One of the leave types no longer exists. Refresh the page.");
  const sent = readAmounts(text(formData, "amounts"));
  if (sent === null) return fail("Check the days a year: one of the numbers is missing or too large.");
  // Days only for leave that is offered and has a balance.
  const counted = new Set(types.filter((type) => type.requiresBalance && leave.some((row) => row.leaveTypeId === type.id && row.isOffered)).map((type) => type.id));
  const amounts = sent?.filter((row) => counted.has(row.leaveTypeId));
  if (amounts) {
    const problems = checkProfileAmounts(amounts.map((row, index) => ({ ...row, id: String(index) })), types, await getProfileJobClasses(ctx.organizationId));
    if (problems.length > 0) return fail(problems.join(" "));
    if (amounts.some((row) => row.sourceId)) {
      const sources = new Set((await getCitableSources(ctx.organizationId)).map((row) => row.id));
      if (amounts.some((row) => row.sourceId && !sources.has(row.sourceId))) return fail("One of the sources no longer exists. Refresh the page.");
    }
  }
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const profileId = await prisma.$transaction(async (tx) => {
      const version = await tx.employmentProfileVersion.findFirst({ where: { id: versionId, profile: { organizationId: ctx.organizationId } }, select: { profileId: true, version: true, profile: { select: { name: true } } } });
      if (!version) throw new Refused("We couldn't find this draft. It may have been discarded. Refresh the page.");
      await lockAdvisoryXact(tx, "employment-profile", version.profileId);
      const touched = await tx.employmentProfileVersion.updateMany({ where: { id: versionId, status: "DRAFT" }, data: { updatedAt: new Date() } });
      if (touched.count !== 1) throw new Refused("This version is no longer a draft, so it can't be changed. Start a new version from it.");
      await tx.employmentProfileLeave.deleteMany({ where: { versionId } });
      await tx.employmentProfileLeave.createMany({ data: leave.map((row) => ({ versionId, ...row })) });
      if (amounts) {
        await tx.employmentProfileAmount.deleteMany({ where: { versionId } });
        await tx.employmentProfileAmount.createMany({ data: amounts.map((row, index) => ({ versionId, ...row, sortOrder: index })) });
      }
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "EmploymentProfileVersion", entityId: versionId, description: `Saved the draft of "${version.profile.name}" version ${version.version}.`, newValues: { leave, amounts }, ...metadata });
      return version.profileId;
    });
    revalidate(profileId);
    return done("Draft saved.");
  });
}

/** A new profile with a draft copied from another one: its leave, days and sources. Nobody is put under it. */
export async function copyEmploymentProfile(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const details = readDetails(formData);
  if (typeof details === "string") return fail(details);
  if (await nameTaken(ctx.organizationId, details.name)) return fail(`There is already a profile called "${details.name}".`);
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const created = await prisma.$transaction(async (tx) => {
      const source = await tx.employmentProfile.findFirst({
        where: { id: text(formData, "profileId"), organizationId: ctx.organizationId },
        select: { name: true, versions: { where: { status: { not: "DISCARDED" } }, orderBy: { version: "desc" }, include: { leave: true, amounts: { orderBy: { sortOrder: "asc" } }, sourceLinks: true } } },
      });
      if (!source) throw new Refused(GONE);
      const from = source.versions.find((version) => version.status === "ACTIVATED") ?? source.versions[0];
      if (!from) throw new Refused(`"${source.name}" has no version to copy.`);
      const profile = await tx.employmentProfile.create({
        data: {
          organizationId: ctx.organizationId,
          ...details,
          createdByUserId: ctx.userId,
          versions: {
            create: {
              version: 1,
              createdByUserId: ctx.userId,
              leave: { create: from.leave.map(({ leaveTypeId, isOffered, displayName, helpText, sortOrder }) => ({ leaveTypeId, isOffered, displayName, helpText, sortOrder })) },
              amounts: { create: from.amounts.map(({ id: _id, versionId: _versionId, ...row }) => row) },
              sourceLinks: { create: from.sourceLinks.map(({ sourceId, clause }) => ({ sourceId, clause, createdByUserId: ctx.userId })) },
            },
          },
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "EmploymentProfile", entityId: profile.id, description: `Added the employment profile "${details.name}" (draft), copied from "${source.name}" version ${from.version}.`, newValues: details, ...metadata });
      return profile;
    });
    revalidate(created.id);
    return done(`"${details.name}" added as a draft copy.`, created.id);
  });
}

/** A new draft copied from the latest activated version. */
export async function newEmploymentProfileDraft(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const profileId = text(formData, "profileId");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const message = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "employment-profile", profileId);
      const profile = await tx.employmentProfile.findFirst({
        where: { id: profileId, organizationId: ctx.organizationId },
        select: { name: true, isArchived: true, versions: { orderBy: { version: "desc" }, include: { leave: true, amounts: { orderBy: { sortOrder: "asc" } }, sourceLinks: true } } },
      });
      if (!profile) throw new Refused(GONE);
      if (profile.isArchived) throw new Refused("This profile is archived. Bring it back first.");
      if (profile.versions.some((version) => version.status === "DRAFT")) return "There is already a draft.";
      const from = profile.versions.find((version) => version.status === "ACTIVATED");
      const number = (profile.versions[0]?.version ?? 0) + 1;
      const created = await tx.employmentProfileVersion.create({
        data: {
          profileId,
          version: number,
          createdByUserId: ctx.userId,
          leave: { create: (from?.leave ?? []).map(({ leaveTypeId, isOffered, displayName, helpText, sortOrder }) => ({ leaveTypeId, isOffered, displayName, helpText, sortOrder })) },
          amounts: { create: (from?.amounts ?? []).map(({ id: _id, versionId: _versionId, ...row }) => row) },
          sourceLinks: { create: (from?.sourceLinks ?? []).map(({ sourceId, clause }) => ({ sourceId, clause, createdByUserId: ctx.userId })) },
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "EmploymentProfileVersion", entityId: created.id, description: `Started version ${number} of "${profile.name}"${from ? ` from version ${from.version}` : ""}.`, ...metadata });
      return `Version ${number} started as a draft.`;
    });
    revalidate(profileId);
    return done(message);
  });
}

/** Throw a draft away (kept as Discarded for history). */
export async function discardEmploymentProfileDraft(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const versionId = text(formData, "versionId");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const profileId = await prisma.$transaction(async (tx) => {
      const version = await tx.employmentProfileVersion.findFirst({ where: { id: versionId, profile: { organizationId: ctx.organizationId } }, select: { profileId: true, version: true, profile: { select: { name: true } } } });
      if (!version) return undefined;
      const moved = await tx.employmentProfileVersion.updateMany({ where: { id: versionId, status: "DRAFT" }, data: { status: "DISCARDED" } });
      if (moved.count === 1) await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "EmploymentProfileVersion", entityId: versionId, description: `Discarded the draft of "${version.profile.name}" version ${version.version}.`, ...metadata });
      return version.profileId;
    });
    revalidate(profileId);
    return done("Draft discarded.");
  });
}

/** Activate a checked draft from today or later. Never edited after. */
export async function activateEmploymentProfileVersion(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const versionId = text(formData, "versionId");
  const from = readDay(text(formData, "effectiveFrom"));
  const changeNote = text(formData, "changeNote") || null;
  const today = todayIsoDate();
  if (!from) return fail("Choose the day it starts.");
  if (iso(from) < today) return fail("A version can start today or later, not in the past.");
  if (changeNote && changeNote.length > PROFILE_LIMITS.note) return fail(`Keep the note under ${PROFILE_LIMITS.note} characters.`);
  if (formData.get("reviewed") !== "on") return fail("Tick that you have checked the leave offered and who it affects.");
  const [types, jobClasses] = await Promise.all([getProfileLeaveTypes(ctx.organizationId), getProfileJobClasses(ctx.organizationId)]);
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const result = await prisma.$transaction(async (tx) => {
      const owner = await tx.employmentProfileVersion.findFirst({ where: { id: versionId, profile: { organizationId: ctx.organizationId } }, select: { profileId: true } });
      if (!owner) throw new Refused("We couldn't find this draft. It may have been discarded. Refresh the page.");
      await lockAdvisoryXact(tx, "employment-profile", owner.profileId);
      const version = await tx.employmentProfileVersion.findUniqueOrThrow({ where: { id: versionId }, include: { leave: true, amounts: { orderBy: { sortOrder: "asc" }, include: { source: true } }, sourceLinks: { include: { source: true } }, profile: { select: { name: true, isArchived: true } } } });
      if (version.status !== "DRAFT") throw new Refused("This version is no longer a draft. Refresh the page.");
      if (version.profile.isArchived) throw new Refused("This profile is archived. Bring it back first.");
      const amounts = version.amounts.map(toProfileAmount);
      const cited = [...version.amounts.flatMap((row) => row.source ?? []), ...version.sourceLinks.map((row) => row.source)].map((row) =>
        sourceProblem({ id: row.id, title: row.title, status: row.status, effectiveFrom: row.effectiveFrom && iso(row.effectiveFrom), endsOn: row.endsOn && iso(row.endsOn) }, iso(from)),
      );
      const problems = [...checkProfileLeave(version.leave, types), ...checkProfileAmounts(amounts, types, jobClasses), ...new Set(cited.flatMap((problem) => problem ?? []))];
      if (problems.length > 0) throw new Refused(`Not ready yet: ${problems.join(" ")}`);
      const unchecked = await missingPolicyCheck(tx, { organizationId: ctx.organizationId, kind: "EMPLOYMENT_PROFILE", versionId });
      if (unchecked) throw new Refused(unchecked);
      const later = await tx.employmentProfileVersion.findFirst({ where: { profileId: version.profileId, status: "ACTIVATED", effectiveFrom: { gte: from } }, orderBy: { effectiveFrom: "desc" }, select: { version: true, effectiveFrom: true } });
      if (later) throw new Refused(`Version ${later.version} already starts on ${formatDisplayDate(iso(later.effectiveFrom!))}. A new version must start after it.`);
      await tx.employmentProfileVersion.update({ where: { id: versionId }, data: { status: "ACTIVATED", effectiveFrom: from, changeNote, activatedByUserId: ctx.userId, activatedAt: new Date() } });
      await recordAuditEvent(tx, {
        userId: ctx.userId,
        organizationId: ctx.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmploymentProfileVersion",
        entityId: versionId,
        description: `Activated "${version.profile.name}" version ${version.version} from ${iso(from)}.`,
        newValues: { effectiveFrom: iso(from), changeNote, leave: version.leave.map(({ leaveTypeId, isOffered, displayName, helpText }) => ({ leaveTypeId, isOffered, displayName, helpText })), amounts },
        ...metadata,
      });
      return { profileId: version.profileId, version: version.version };
    });
    revalidate(result.profileId);
    return done(iso(from) === today ? `Version ${result.version} is in force from today.` : `Version ${result.version} starts on ${formatDisplayDate(iso(from))}.`);
  });
}

/** Put people under a profile from a day. All of them or none. */
export async function assignEmploymentProfile(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const profileId = text(formData, "profileId");
  const employeeIds = [...new Set(formData.getAll("employeeId").filter((id): id is string => typeof id === "string" && id.length > 0))].sort();
  const from = readDay(text(formData, "startsOn"));
  const reason = text(formData, "reason");
  if (employeeIds.length === 0) return fail("Choose at least one person.");
  if (!from) return fail("Choose the day it starts.");
  const startsOn = iso(from);
  if (startsOn < todayIsoDate()) return fail("A profile can start today or later, not in the past.");
  if (reason.length < 5 || reason.length > PROFILE_LIMITS.reason) return fail(`Give the reason, in 5 to ${PROFILE_LIMITS.reason} characters.`);
  if (formData.get("reviewed") !== "on") return fail("Tick that you have checked what changes for these people.");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "employment-profile", profileId);
      const profile = await tx.employmentProfile.findFirst({
        where: { id: profileId, organizationId: ctx.organizationId },
        select: { name: true, isArchived: true, versions: { where: { status: "ACTIVATED" }, select: { effectiveFrom: true } } },
      });
      if (!profile) throw new Refused(GONE);
      if (profile.isArchived) throw new Refused("This profile is archived. Bring it back first.");
      if (!versionOn(profile.versions.map((version) => ({ effectiveFrom: iso(version.effectiveFrom!) })), startsOn)) {
        throw new Refused(`"${profile.name}" has no version in force on ${formatDisplayDate(startsOn)}. Activate one that starts on or before that day.`);
      }
      const people = await tx.employee.findMany({
        where: { id: { in: employeeIds }, organizationId: ctx.organizationId, isArchived: false, ...staffOnlyEmployeeWhere(), contracts: { some: liveEmploymentContractWhere } },
        select: { id: true, firstName: true, lastName: true },
      });
      if (people.length !== employeeIds.length) throw new Refused("One of these people no longer has a current contract. Refresh the page and choose again.");
      const nameOf = new Map(people.map((person) => [person.id, `${person.firstName} ${person.lastName}`]));
      // In id order, so two people saving the same group can't block each other.
      for (const employeeId of employeeIds) {
        await lockAdvisoryXact(tx, "employee-profile", employeeId);
        const existing = await tx.employeeProfileAssignment.findMany({ where: { employeeId }, select: { id: true, startsOn: true, endsOn: true, profileId: true } });
        const plan = planAssignment(existing.map((row) => ({ id: row.id, startsOn: iso(row.startsOn), endsOn: row.endsOn ? iso(row.endsOn) : null })), startsOn);
        const name = nameOf.get(employeeId);
        if (!plan.ok) throw new Refused(`${name} already has a profile starting on ${formatDisplayDate(plan.startsOn)}. Cancel or end that one first. Nobody was changed.`);
        if (plan.close) {
          const current = existing.find((row) => row.id === plan.close!.id);
          if (current?.profileId === profileId && current.endsOn == null) throw new Refused(`${name} is already under this profile. Take them out of the list. Nobody was changed.`);
          await tx.employeeProfileAssignment.update({ where: { id: plan.close.id }, data: { endsOn: new Date(`${plan.close.endsOn}T00:00:00.000Z`) } });
        }
        const created = await tx.employeeProfileAssignment.create({ data: { employeeId, profileId, startsOn: from, reason, createdByUserId: ctx.userId }, select: { id: true } });
        await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "EmployeeProfileAssignment", entityId: created.id, description: `Put ${name} under the employment profile "${profile.name}" from ${startsOn}. Reason: ${reason}`, newValues: { employeeId, profileId, startsOn, reason, ended: plan.close }, ...metadata });
      }
    });
    revalidate(profileId);
    return done(`${employeeIds.length} ${employeeIds.length === 1 ? "person" : "people"} added from ${formatDisplayDate(startsOn)}.`);
  });
}

/**
 * End a person's profile on a day (today or later), or cancel one that has
 * not started. Cancelling carries on the profile it had cut short.
 */
export async function endEmploymentProfileAssignment(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const id = text(formData, "assignmentId");
  const today = todayIsoDate();
  const lastDay = readDay(text(formData, "endsOn"));
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const result = await prisma.$transaction(async (tx) => {
      const found = await tx.employeeProfileAssignment.findFirst({ where: { id, employee: { organizationId: ctx.organizationId } }, select: { employeeId: true } });
      if (!found) throw new Refused("This has already been cancelled. Refresh the page.");
      await lockAdvisoryXact(tx, "employee-profile", found.employeeId);
      const row = await tx.employeeProfileAssignment.findUnique({ where: { id }, include: { profile: { select: { name: true } }, employee: { select: { firstName: true, lastName: true } } } });
      if (!row) throw new Refused("This has already been cancelled. Refresh the page.");
      const who = `${row.employee.firstName} ${row.employee.lastName}`;
      const audit = { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", entityType: "EmployeeProfileAssignment", entityId: id, oldValues: { profileId: row.profileId, startsOn: iso(row.startsOn), endsOn: row.endsOn ? iso(row.endsOn) : null }, ...metadata };

      if (iso(row.startsOn) > today) {
        await tx.employeeProfileAssignment.delete({ where: { id } });
        const dayBefore = new Date(row.startsOn.getTime() - 86_400_000);
        const cutShort = await tx.employeeProfileAssignment.findFirst({ where: { employeeId: row.employeeId, endsOn: dayBefore }, select: { id: true, profile: { select: { name: true } } } });
        // It carries on for as long as the cancelled one would have.
        if (cutShort) await tx.employeeProfileAssignment.update({ where: { id: cutShort.id }, data: { endsOn: row.endsOn } });
        await recordAuditEvent(tx, { ...audit, action: "DELETE", description: `Cancelled the change of ${who} to the employment profile "${row.profile.name}" on ${iso(row.startsOn)}.${cutShort ? ` "${cutShort.profile.name}" carries on.` : ""}` });
        return { profileId: row.profileId, message: cutShort ? `Cancelled. ${who} stays under "${cutShort.profile.name}".` : `Cancelled. ${who} has no profile from that day.` };
      }

      if (!lastDay) throw new Refused("Choose the last day.");
      if (iso(lastDay) < today) throw new Refused("The last day can be today or later, not in the past.");
      if (row.endsOn && row.endsOn.getTime() < Date.parse(`${today}T00:00:00.000Z`)) throw new Refused("This has already ended.");
      const next = await tx.employeeProfileAssignment.findFirst({ where: { employeeId: row.employeeId, startsOn: { gt: row.startsOn, lte: lastDay } }, orderBy: { startsOn: "asc" }, select: { startsOn: true, profile: { select: { name: true } } } });
      if (next) throw new Refused(`${who} moves to "${next.profile.name}" on ${formatDisplayDate(iso(next.startsOn))}. Choose an earlier last day, or cancel that change first.`);
      await tx.employeeProfileAssignment.update({ where: { id }, data: { endsOn: lastDay } });
      await recordAuditEvent(tx, { ...audit, action: "UPDATE", description: `Ended the employment profile "${row.profile.name}" for ${who} on ${iso(lastDay)}.`, newValues: { endsOn: iso(lastDay) } });
      return { profileId: row.profileId, message: `${who} is under this profile until ${formatDisplayDate(iso(lastDay))}. After that the organisation's leave types apply.` };
    });
    revalidate(result.profileId);
    return done(result.message);
  });
}

/**
 * Give chosen people the profile's days on the balances they hold now. Only
 * the lines ticked, only as they were shown, and all of them or none.
 */
export async function applyEmploymentProfileDays(_previous: EmploymentProfileState, formData: FormData): Promise<EmploymentProfileState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? NO_ORG);
  const profileId = text(formData, "profileId");
  const reason = text(formData, "reason");
  let chosen: { key: string; employeeId: string; from: number | null; to: number }[];
  try {
    const raw = JSON.parse(text(formData, "chosen")) as Record<string, unknown>[];
    chosen = raw.map((row) => {
      if (typeof row.key !== "string" || typeof row.employeeId !== "string" || typeof row.to !== "number" || (row.from !== null && typeof row.from !== "number")) throw new Error("unreadable");
      return { key: row.key, employeeId: row.employeeId, from: row.from, to: row.to };
    });
  } catch {
    return fail("The choices could not be read. Refresh the page and try again.");
  }
  if (chosen.length === 0) return fail("Tick at least one balance to change.");
  if (chosen.length > 2000 || new Set(chosen.map((row) => row.key)).size !== chosen.length) return fail("The choices could not be read. Refresh the page and try again.");
  if (reason.length < 5 || reason.length > PROFILE_LIMITS.reason) return fail(`Give the reason, in 5 to ${PROFILE_LIMITS.reason} characters.`);
  const metadata = await getAuditRequestMetadata(formData);
  try {
    return await attempt(async () => {
      await prisma.$transaction(
        async (tx) => {
          await lockAdvisoryXact(tx, "employment-profile", profileId);
          const profile = await tx.employmentProfile.findFirst({ where: { id: profileId, organizationId: ctx.organizationId }, select: { name: true } });
          if (!profile) throw new Refused(GONE);
          const applied = await applyProfileBalances(tx, { organizationId: ctx.organizationId, profileId, profileName: profile.name, today: todayIsoDate(), actorUserId: ctx.userId, chosen });
          for (const row of applied) {
            await recordAuditEvent(tx, {
              userId: ctx.userId,
              organizationId: ctx.organizationId,
              moduleKey: "hr",
              action: "UPDATE",
              entityType: "EmploymentContract",
              entityId: row.contractId,
              description: `Set ${row.employeeName}'s ${row.leaveName} to ${row.to} days for ${row.cycleStart} to ${row.cycleEnd} from the employment profile "${profile.name}". Reason: ${reason}`,
              oldValues: { entitlement: row.from },
              newValues: { entitlement: row.to, leaveTypeId: row.leaveTypeId, cycleStart: row.cycleStart, cycleEnd: row.cycleEnd, profileId, profileAmountId: row.amountId, reason },
              ...metadata,
            });
          }
        },
        { timeout: 60_000 },
      );
      revalidate(profileId);
      revalidatePath("/people/leave/balances");
      revalidatePath("/people/leave");
      return done(`${chosen.length} ${chosen.length === 1 ? "balance" : "balances"} changed.`);
    });
  } catch (error) {
    if (error instanceof ProfileBalancesChanged) return fail(`${error.message} Nothing was changed. Refresh the page and check again.`);
    throw error;
  }
}
