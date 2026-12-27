"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getActivatedSickPolicyVersions, getSickPolicyFileLookups, getSickPolicyPeople } from "@/src/modules/hr/data/get-sick-policies";
import {
  checkSickPolicyVersion,
  SICK_POLICY_LIMITS,
  SICK_POLICY_SCOPE_KINDS,
  sameRankOverlaps,
  type SickPolicyScope,
  type SickPolicyStageDraft,
  type SickPolicyVersionDraft,
} from "@/src/modules/hr/lib/sick-policy";
import {
  buildSickPolicyFile,
  parseSickPolicyFile,
  SICK_POLICY_FILE_MAX_CHARS,
  SICK_POLICY_REVIEW_SECTIONS,
  sickPolicyFileMissing,
  sickPolicyFileName,
  sickPolicyFileToDraft,
  type SickPolicyFile,
} from "@/src/modules/hr/lib/sick-policy-file";
import { findSickPolicyTemplate } from "@/src/modules/hr/lib/sick-policy-templates";
import { missingPolicyCheck } from "@/src/modules/hr/services/policy-checks";

export type SickPolicyState = { status: "idle" | "error" | "success"; message: string; policyId?: string };

const NO_ORG =
  "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function context() {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: NO_ORG } as const;
  return { userId: actor.actor.userId, organizationId } as const;
}

function revalidate(policyId?: string) {
  revalidatePath("/people/leave/sick-policies");
  if (policyId) revalidatePath(`/people/leave/sick-policies/${policyId}`);
  revalidatePath("/people/leave/sick-pay-classes");
}

const MODELS = ["STRUCTURED", "DISCRETIONARY", "HYBRID"] as const;
const COUNTINGS = ["CONTINUOUS", "CUMULATIVE"] as const;
const UNITS = ["DAYS", "WEEKS", "MONTHS"] as const;
const BASES = ["WORKING", "CALENDAR"] as const;

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

/** The draft as sent by the editor (JSON), read into its shape. Values are checked later. */
function readDraft(raw: string): SickPolicyVersionDraft | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : []);
  const scopes: SickPolicyScope[] = (Array.isArray(data.scopes) ? data.scopes : [])
    .map((scope) => scope as { kind?: unknown; value?: unknown })
    .filter((scope) => SICK_POLICY_SCOPE_KINDS.includes(scope.kind as never) && typeof scope.value === "string" && scope.value.length > 0)
    .map((scope) => ({ kind: scope.kind as SickPolicyScope["kind"], value: scope.value as string }));
  const stages: SickPolicyStageDraft[] = (Array.isArray(data.stages) ? data.stages : []).slice(0, SICK_POLICY_LIMITS.stages + 1).map((item) => {
    const stage = (item ?? {}) as Record<string, unknown>;
    return {
      name: typeof stage.name === "string" && stage.name.trim() ? stage.name.trim().slice(0, 80) : null,
      length: Number(stage.length),
      unit: pick(stage.unit, UNITS, "DAYS"),
      dayBasis: pick(stage.dayBasis, BASES, "WORKING"),
      payClassId: typeof stage.payClassId === "string" ? stage.payClassId : "",
      decisionNeeded: stage.decisionNeeded !== false,
      reviewEveryDays: numberOrNull(stage.reviewEveryDays),
      documentKindIds: strings(stage.documentKindIds),
    };
  });
  return {
    rank: Number(data.rank ?? 0),
    model: pick(data.model, MODELS, "STRUCTURED"),
    counting: pick(data.counting, COUNTINGS, "CONTINUOUS"),
    windowMonths: numberOrNull(data.windowMonths),
    minimumServiceMonths: numberOrNull(data.minimumServiceMonths),
    maxPeriodDays: numberOrNull(data.maxPeriodDays),
    allowedPayClassIds: strings(data.allowedPayClassIds),
    officerMayChange: data.officerMayChange !== false,
    allowsExceptions: data.allowsExceptions !== false,
    scopes,
    stages,
  };
}

/** Values the database can hold (NaN and out-of-range numbers kept out); the activation check reports the rest. */
function storable(draft: SickPolicyVersionDraft) {
  const whole = (value: number | null, max: number) => (value != null && Number.isInteger(value) && value >= 0 && value <= max ? value : null);
  return {
    rank: whole(draft.rank, SICK_POLICY_LIMITS.rank) ?? 0,
    model: draft.model,
    counting: draft.counting,
    windowMonths: whole(draft.windowMonths, SICK_POLICY_LIMITS.windowMonths),
    minimumServiceMonths: whole(draft.minimumServiceMonths, SICK_POLICY_LIMITS.serviceMonths),
    maxPeriodDays: whole(draft.maxPeriodDays, SICK_POLICY_LIMITS.periodDays),
    allowedPayClassIds: [...new Set(draft.allowedPayClassIds)],
    officerMayChange: draft.officerMayChange,
    allowsExceptions: draft.allowsExceptions,
  };
}

async function writeDraftParts(tx: Prisma.TransactionClient, versionId: string, organizationId: string, draft: SickPolicyVersionDraft) {
  const classes = new Set(
    (await tx.sickPayClass.findMany({ where: { organizationId }, select: { id: true } })).map((row) => row.id),
  );
  await tx.sickPolicyScope.deleteMany({ where: { versionId } });
  await tx.sickPolicyStage.deleteMany({ where: { versionId } });
  const scopes = [...new Map(draft.scopes.map((scope) => [`${scope.kind}:${scope.value}`, scope])).values()];
  if (scopes.length > 0) await tx.sickPolicyScope.createMany({ data: scopes.map((scope) => ({ versionId, ...scope })) });
  // Stages need a real pay class (foreign key); one without stays out until chosen.
  const stages = draft.stages.filter((stage) => classes.has(stage.payClassId)).slice(0, SICK_POLICY_LIMITS.stages);
  if (stages.length > 0) {
    await tx.sickPolicyStage.createMany({
      data: stages.map((stage, index) => ({
        versionId,
        sortOrder: index,
        name: stage.name,
        // Not filled in yet (or not a usable length): kept empty; the activation check asks for it.
        length: Number.isFinite(stage.length) && stage.length > 0 && stage.length <= SICK_POLICY_LIMITS.stageLength ? new Prisma.Decimal(stage.length) : null,
        unit: stage.unit,
        dayBasis: stage.dayBasis,
        payClassId: stage.payClassId,
        decisionNeeded: stage.decisionNeeded,
        reviewEveryDays:
          stage.reviewEveryDays != null && Number.isInteger(stage.reviewEveryDays) && stage.reviewEveryDays >= 1 && stage.reviewEveryDays <= SICK_POLICY_LIMITS.reviewDays
            ? stage.reviewEveryDays
            : null,
        documentKindIds: [...new Set(stage.documentKindIds)],
      })),
    });
  }
  return { droppedStages: draft.stages.length - stages.length };
}

/** New policy, with an empty first draft. */
export async function createSickPolicy(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  if (name.length < 2 || name.length > 120) return { status: "error", message: "Give the policy a name of 2 to 120 characters." };
  const clash = await prisma.sickPolicy.findFirst({ where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (clash) return { status: "error", message: `There is already a policy called "${name}".` };
  const metadata = await getAuditRequestMetadata(formData);
  const policy = await prisma.$transaction(async (tx) => {
    const created = await tx.sickPolicy.create({
      data: { organizationId: ctx.organizationId, name, description, createdByUserId: ctx.userId, versions: { create: { version: 1, createdByUserId: ctx.userId } } },
      select: { id: true },
    });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "SickPolicy", entityId: created.id, description: `Added the sick leave policy "${name}" (draft).`, newValues: { name, description }, ...metadata });
    return created;
  });
  revalidate(policy.id);
  return { status: "success", message: `"${name}" added as a draft. Set it up, then activate it.`, policyId: policy.id };
}

/** Rename, describe, archive or bring back a policy. */
export async function updateSickPolicy(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const id = text(formData, "policyId");
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  const isArchived = formData.get("isArchived") === "on";
  if (name.length < 2 || name.length > 120) return { status: "error", message: "Give the policy a name of 2 to 120 characters." };
  const before = await prisma.sickPolicy.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { name: true, description: true, isArchived: true } });
  if (!before) return { status: "error", message: "We couldn't find this policy. It may have been deleted — refresh the page." };
  const clash = await prisma.sickPolicy.findFirst({ where: { organizationId: ctx.organizationId, id: { not: id }, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (clash) return { status: "error", message: `There is already a policy called "${name}".` };
  if (!isArchived && before.isArchived) {
    // Bringing it back must not make two same-rank policies cover the same person.
    const latest = await prisma.sickPolicyVersion.findFirst({ where: { policyId: id, status: "ACTIVATED" }, orderBy: { version: "desc" }, select: { id: true } });
    if (latest) {
      const clashMessage = await overlapMessage(ctx.organizationId, id, latest.id);
      if (clashMessage) return { status: "error", message: clashMessage };
    }
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.sickPolicy.update({ where: { id }, data: { name, description, isArchived } });
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "SickPolicy",
      entityId: id,
      description: isArchived && !before.isArchived ? `Archived the sick leave policy "${before.name}".` : `Changed the sick leave policy "${before.name}".`,
      oldValues: before,
      newValues: { name, description, isArchived },
      ...metadata,
    });
  });
  revalidate(id);
  return { status: "success", message: isArchived && !before.isArchived ? "Archived: it covers nobody now." : "Saved." };
}

/** Save the draft's settings, scopes and stages (nothing is checked for activation here). */
export async function saveSickPolicyDraft(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const versionId = text(formData, "versionId");
  const draft = readDraft(text(formData, "draft"));
  if (!draft) return { status: "error", message: "The draft could not be read. Refresh the page and try again." };
  const version = await prisma.sickPolicyVersion.findFirst({
    where: { id: versionId, policy: { organizationId: ctx.organizationId } },
    select: { id: true, status: true, version: true, policyId: true, policy: { select: { name: true } } },
  });
  if (!version) return { status: "error", message: "We couldn't find this draft. It may have been discarded — refresh the page." };
  if (version.status !== "DRAFT") return { status: "error", message: "This version is activated and can't be changed. Start a new draft from it." };
  const metadata = await getAuditRequestMetadata(formData);
  const result = await prisma.$transaction(async (tx) => {
    await tx.sickPolicyVersion.update({ where: { id: versionId }, data: storable(draft) });
    const written = await writeDraftParts(tx, versionId, ctx.organizationId, draft);
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "SickPolicyVersion",
      entityId: versionId,
      description: `Saved the draft of "${version.policy.name}" version ${version.version}.`,
      newValues: { ...storable(draft), scopes: draft.scopes, stages: draft.stages },
      ...metadata,
    });
    return written;
  });
  revalidate(version.policyId);
  return {
    status: "success",
    message: result.droppedStages > 0 ? `Draft saved. ${result.droppedStages} stage${result.droppedStages === 1 ? "" : "s"} without a pay class ${result.droppedStages === 1 ? "was" : "were"} left out.` : "Draft saved.",
  };
}

/** A new draft, copied from the latest version. One draft at a time. */
export async function newSickPolicyDraft(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const policyId = text(formData, "policyId");
  const policy = await prisma.sickPolicy.findFirst({
    where: { id: policyId, organizationId: ctx.organizationId },
    select: {
      name: true,
      versions: {
        where: { status: { in: ["DRAFT", "ACTIVATED"] } },
        orderBy: { version: "desc" },
        take: 1,
        include: { scopes: true, stages: { orderBy: { sortOrder: "asc" } } },
      },
    },
  });
  if (!policy) return { status: "error", message: "We couldn't find this policy. It may have been deleted — refresh the page." };
  const from = policy.versions[0];
  if (from?.status === "DRAFT") return { status: "success", message: "There is already a draft." };
  const last = await prisma.sickPolicyVersion.aggregate({ where: { policyId }, _max: { version: true } });
  const nextNumber = (last._max.version ?? 0) + 1;
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const created = await tx.sickPolicyVersion.create({
      data: {
        policyId,
        version: nextNumber,
        createdByUserId: ctx.userId,
        ...(from
          ? {
              rank: from.rank,
              model: from.model,
              counting: from.counting,
              windowMonths: from.windowMonths,
              minimumServiceMonths: from.minimumServiceMonths,
              maxPeriodDays: from.maxPeriodDays,
              allowedPayClassIds: from.allowedPayClassIds,
              officerMayChange: from.officerMayChange,
              allowsExceptions: from.allowsExceptions,
              scopes: { create: from.scopes.map((scope) => ({ kind: scope.kind, value: scope.value })) },
              stages: {
                create: from.stages.map((stage) => ({
                  sortOrder: stage.sortOrder,
                  name: stage.name,
                  length: stage.length,
                  unit: stage.unit,
                  dayBasis: stage.dayBasis,
                  payClassId: stage.payClassId,
                  decisionNeeded: stage.decisionNeeded,
                  reviewEveryDays: stage.reviewEveryDays,
                  documentKindIds: stage.documentKindIds,
                })),
              },
            }
          : {}),
      },
      select: { id: true },
    });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "SickPolicyVersion", entityId: created.id, description: `Started version ${nextNumber} of "${policy.name}"${from ? ` from version ${from.version}` : ""}.`, ...metadata });
  });
  revalidate(policyId);
  return { status: "success", message: `Version ${nextNumber} started as a draft.` };
}

/** Throw a draft away (kept as Discarded for history). */
export async function discardSickPolicyDraft(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const versionId = text(formData, "versionId");
  const version = await prisma.sickPolicyVersion.findFirst({ where: { id: versionId, policy: { organizationId: ctx.organizationId } }, select: { status: true, version: true, policyId: true, policy: { select: { name: true } } } });
  if (!version || version.status !== "DRAFT") return { status: "success", message: "No draft to discard." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.sickPolicyVersion.update({ where: { id: versionId }, data: { status: "DISCARDED" } });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "SickPolicyVersion", entityId: versionId, description: `Discarded the draft of "${version.policy.name}" version ${version.version}.`, ...metadata });
  });
  revalidate(version.policyId);
  return { status: "success", message: "Draft discarded." };
}

/** Plain-words refusal when activating `versionId` would overlap a same-rank policy; null when clear. */
async function overlapMessage(organizationId: string, policyId: string, versionId: string, override?: { rank: number; effectiveFrom: string; scopes: SickPolicyScope[] }) {
  const [activated, people, row] = await Promise.all([
    getActivatedSickPolicyVersions(organizationId),
    getSickPolicyPeople(organizationId),
    prisma.sickPolicyVersion.findUnique({ where: { id: versionId }, select: { version: true, rank: true, effectiveFrom: true, scopes: { select: { kind: true, value: true } }, policy: { select: { name: true } } } }),
  ]);
  if (!row) return null;
  const candidate = {
    versionId,
    policyId,
    policyName: row.policy.name,
    version: row.version,
    rank: override?.rank ?? row.rank,
    effectiveFrom: override?.effectiveFrom ?? row.effectiveFrom?.toISOString().slice(0, 10) ?? todayIsoDate(),
    scopes: override?.scopes ?? (row.scopes as SickPolicyScope[]),
  };
  const clashes = sameRankOverlaps(candidate, activated, people);
  if (clashes.length === 0) return null;
  const first = clashes[0]!;
  const names = first.people.slice(0, 5).join(", ") + (first.people.length > 5 ? ` and ${first.people.length - 5} more` : "");
  return `"${first.policyName}" has the same rank (${candidate.rank}) and also covers ${names}. Give one of them a different rank, or narrow who they cover.${clashes.length > 1 ? ` ${clashes.length - 1} other polic${clashes.length === 2 ? "y clashes" : "ies clash"} too.` : ""}`;
}

/** Activate a checked draft from a date (today or later). Never edited after. */
export async function activateSickPolicyVersion(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const versionId = text(formData, "versionId");
  const effectiveFrom = text(formData, "effectiveFrom");
  const changeNote = text(formData, "changeNote") || null;
  const today = todayIsoDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) || Number.isNaN(Date.parse(`${effectiveFrom}T00:00:00Z`))) return { status: "error", message: "Choose the day it starts." };
  if (effectiveFrom < today) return { status: "error", message: "A policy can start today or later, not in the past." };
  if (changeNote && changeNote.length > 500) return { status: "error", message: "Keep the note under 500 characters." };

  const version = await prisma.sickPolicyVersion.findFirst({
    where: { id: versionId, policy: { organizationId: ctx.organizationId } },
    select: {
      id: true,
      version: true,
      status: true,
      updatedAt: true,
      policyId: true,
      rank: true,
      model: true,
      counting: true,
      windowMonths: true,
      minimumServiceMonths: true,
      maxPeriodDays: true,
      allowedPayClassIds: true,
      officerMayChange: true,
      allowsExceptions: true,
      origin: true,
      policy: { select: { name: true, isArchived: true } },
      scopes: { select: { kind: true, value: true } },
      stages: { orderBy: { sortOrder: "asc" }, select: { name: true, length: true, unit: true, dayBasis: true, payClassId: true, decisionNeeded: true, reviewEveryDays: true, documentKindIds: true } },
    },
  });
  if (!version) return { status: "error", message: "We couldn't find this draft. It may have been discarded — refresh the page." };
  if (version.status !== "DRAFT") return { status: "success", message: "This version is already activated." };
  // A draft from a template or file is ticked section by section; one typed in, once for all.
  if (version.origin) {
    const unticked = SICK_POLICY_REVIEW_SECTIONS.filter((section) => formData.get(section.key) !== "on");
    if (unticked.length > 0) return { status: "error", message: `This draft came from ${version.origin.startsWith("Template") ? "a template" : "a file"}. Tick each section as reviewed: ${unticked.map((section) => section.label).join(", ")}.` };
  } else if (formData.get("reviewed") !== "on") {
    return { status: "error", message: "Tick that you have checked the stages, who it covers and the worked example." };
  }
  if (version.policy.isArchived) return { status: "error", message: "This policy is archived. Bring it back first." };
  const activePayClasses = new Set((await prisma.sickPayClass.findMany({ where: { organizationId: ctx.organizationId, isActive: true }, select: { id: true } })).map((row) => row.id));
  const problems = checkSickPolicyVersion(
    {
      ...version,
      scopes: version.scopes as SickPolicyScope[],
      stages: version.stages.map((stage) => ({ ...stage, length: stage.length == null ? Number.NaN : Number(stage.length) })),
    },
    activePayClasses,
  );
  if (problems.length > 0) return { status: "error", message: `Not ready yet: ${problems.join(" ")}` };
  const later = await prisma.sickPolicyVersion.findFirst({
    where: { policyId: version.policyId, status: "ACTIVATED", effectiveFrom: { gte: new Date(`${effectiveFrom}T00:00:00Z`) } },
    select: { version: true, effectiveFrom: true },
  });
  if (later) return { status: "error", message: `Version ${later.version} already starts on ${later.effectiveFrom!.toISOString().slice(0, 10)}. A new version must start after it.` };
  const clash = await overlapMessage(ctx.organizationId, version.policyId, versionId, { rank: version.rank, effectiveFrom, scopes: version.scopes as SickPolicyScope[] });
  if (clash) return { status: "error", message: clash };
  const unchecked = await missingPolicyCheck(prisma, { organizationId: ctx.organizationId, kind: "SICK_POLICY", versionId });
  if (unchecked) return { status: "error", message: unchecked };

  const metadata = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    const moved = await tx.sickPolicyVersion.updateMany({
      // Exactly the draft that was read above, so a change in between is never activated unseen.
      where: { id: versionId, status: "DRAFT", updatedAt: version.updatedAt },
      data: { status: "ACTIVATED", effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`), changeNote, activatedByUserId: ctx.userId, activatedAt: new Date() },
    });
    if (moved.count !== 1) return false;
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "SickPolicyVersion",
      entityId: versionId,
      description: `Activated "${version.policy.name}" version ${version.version} from ${effectiveFrom}.`,
      newValues: { effectiveFrom, changeNote, rank: version.rank, model: version.model, counting: version.counting, scopes: version.scopes, stages: version.stages.map((stage) => ({ ...stage, length: Number(stage.length) })) },
      ...metadata,
    });
    return true;
  });
  if (!done) return { status: "error", message: "This draft changed while you were activating it. Refresh the page and check it again." };
  revalidate(version.policyId);
  return {
    status: "success",
    message: effectiveFrom === today ? `Version ${version.version} is in force from today.` : `Version ${version.version} starts on ${effectiveFrom}.`,
  };
}

/** Delete a policy that was never activated. One that was is archived instead. */
export async function deleteSickPolicy(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const policyId = text(formData, "policyId");
  const policy = await prisma.sickPolicy.findFirst({
    where: { id: policyId, organizationId: ctx.organizationId },
    select: { name: true, versions: { where: { status: "ACTIVATED" }, select: { id: true } } },
  });
  if (!policy) return { status: "success", message: "Already deleted." };
  if (policy.versions.length > 0) return { status: "error", message: `"${policy.name}" has been activated, so it is kept for history. Archive it instead.` };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.sickPolicy.delete({ where: { id: policyId } });
    await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "DELETE", entityType: "SickPolicy", entityId: policyId, description: `Deleted the sick leave policy "${policy.name}" (never activated).`, oldValues: { name: policy.name }, ...metadata });
  });
  revalidate();
  return { status: "success", message: `"${policy.name}" deleted.` };
}

// ---------------------------------------------------------------------------
// Templates, import and export (step 8b)
// ---------------------------------------------------------------------------

export type SickPolicyExport = SickPolicyState & { fileName?: string; json?: string };

/** One version as a policy file (JSON). Pay classes, documents and named scopes go by name. */
export async function exportSickPolicyVersion(_previous: SickPolicyExport, formData: FormData): Promise<SickPolicyExport> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const versionId = text(formData, "versionId");
  const row = await prisma.sickPolicyVersion.findFirst({
    where: { id: versionId, policy: { organizationId: ctx.organizationId } },
    select: {
      version: true,
      rank: true,
      model: true,
      counting: true,
      windowMonths: true,
      minimumServiceMonths: true,
      maxPeriodDays: true,
      allowedPayClassIds: true,
      officerMayChange: true,
      allowsExceptions: true,
      policy: { select: { name: true, description: true } },
      scopes: { select: { kind: true, value: true } },
      stages: { orderBy: { sortOrder: "asc" }, select: { name: true, length: true, unit: true, dayBasis: true, payClassId: true, decisionNeeded: true, reviewEveryDays: true, documentKindIds: true } },
    },
  });
  if (!row) return { status: "error", message: "We couldn't find this version. Refresh the page and try again." };
  const lookups = await getSickPolicyFileLookups(ctx.organizationId);
  const file = buildSickPolicyFile({
    policy: row.policy,
    version: {
      ...row,
      scopes: row.scopes as SickPolicyScope[],
      stages: row.stages.map((stage) => ({ ...stage, length: stage.length == null ? Number.NaN : Number(stage.length) })),
    },
    lookups,
    exportedAt: new Date().toISOString(),
  });
  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: ctx.userId,
    organizationId: ctx.organizationId,
    moduleKey: "hr",
    action: "EXPORT",
    entityType: "SickPolicyVersion",
    entityId: versionId,
    description: `Downloaded "${row.policy.name}" version ${row.version} as a policy file.`,
    ...metadata,
  });
  return { status: "success", message: "Policy file ready.", fileName: sickPolicyFileName(row.policy.name, row.version), json: JSON.stringify(file, null, 2) };
}

/**
 * A new policy, as a draft, from one of the starting templates (templateKey)
 * or a policy file (fileText). Pay classes and document kinds are matched by
 * name; ones the organisation doesn't have are added, existing ones are never
 * changed. The draft must be filled in and each section ticked before it can
 * be activated.
 */
export async function importSickPolicy(_previous: SickPolicyState, formData: FormData): Promise<SickPolicyState> {
  const ctx = await context();
  if ("error" in ctx) return { status: "error", message: ctx.error ?? NO_ORG };
  const templateKey = text(formData, "templateKey");
  let file: SickPolicyFile;
  let origin: string;
  if (templateKey) {
    const template = findSickPolicyTemplate(templateKey);
    if (!template) return { status: "error", message: "Choose one of the templates." };
    file = template.file;
    origin = `Template: ${template.label}`;
  } else {
    const raw = formData.get("fileText");
    if (typeof raw !== "string" || raw.trim() === "") return { status: "error", message: "Choose a policy file to import." };
    if (raw.length > SICK_POLICY_FILE_MAX_CHARS) return { status: "error", message: "The file is too large to be a sick leave policy." };
    const parsed = parseSickPolicyFile(raw);
    if (!parsed.ok) return { status: "error", message: parsed.message };
    file = parsed.file;
    const fileName = text(formData, "fileName").replace(/[^\w .()-]/g, "").slice(0, 100);
    origin = `Imported from ${fileName || "a policy file"}`;
  }
  const name = text(formData, "name") || file.policy.name;
  if (name.length < 2 || name.length > 120) return { status: "error", message: "Give the policy a name of 2 to 120 characters." };
  const clash = await prisma.sickPolicy.findFirst({ where: { organizationId: ctx.organizationId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (clash) return { status: "error", message: `There is already a policy called "${name}". Type another name for this one.` };

  const metadata = await getAuditRequestMetadata(formData);
  const result = await prisma.$transaction(async (tx) => {
    const before = await getSickPolicyFileLookups(ctx.organizationId, tx);
    const missing = sickPolicyFileMissing(file, before);
    const added: string[] = [];
    if (missing.payClasses.length > 0) {
      const last = await tx.sickPayClass.aggregate({ where: { organizationId: ctx.organizationId }, _max: { sortOrder: true } });
      let sortOrder = last._max.sortOrder ?? 0;
      for (const row of missing.payClasses) {
        sortOrder += 10;
        const created = await tx.sickPayClass.create({
          data: {
            organizationId: ctx.organizationId,
            name: row.name,
            colour: row.colour,
            payPercent: new Prisma.Decimal(row.payPercent),
            nisSupported: row.nisSupported,
            topUpToPercent: row.topUpToPercent == null ? null : new Prisma.Decimal(row.topUpToPercent),
            countsAsService: row.countsAsService,
            sortOrder,
          },
          select: { id: true },
        });
        await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "SickPayClass", entityId: created.id, description: `Added the sick pay class "${row.name}" (needed by an imported policy).`, newValues: row, ...metadata });
        added.push(`pay class "${row.name}" (${row.payPercent}%)`);
      }
    }
    if (missing.documentKinds.length > 0) {
      const last = await tx.leaveDocumentKind.aggregate({ where: { organizationId: ctx.organizationId }, _max: { sortOrder: true } });
      let sortOrder = last._max.sortOrder ?? 0;
      for (const row of missing.documentKinds) {
        sortOrder += 1;
        const created = await tx.leaveDocumentKind.create({ data: { organizationId: ctx.organizationId, name: row.name, description: row.description, sortOrder }, select: { id: true } });
        await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "LeaveDocumentKind", entityId: created.id, description: `Added the leave document kind "${row.name}" (needed by an imported policy).`, newValues: row, ...metadata });
        added.push(`document "${row.name}"`);
      }
    }
    const lookups = added.length > 0 ? await getSickPolicyFileLookups(ctx.organizationId, tx) : before;
    const { draft, notes } = sickPolicyFileToDraft(file, lookups);
    const policy = await tx.sickPolicy.create({
      data: {
        organizationId: ctx.organizationId,
        name,
        description: file.policy.description,
        createdByUserId: ctx.userId,
        versions: { create: { version: 1, createdByUserId: ctx.userId, origin, ...storable(draft) } },
      },
      select: { id: true, versions: { select: { id: true } } },
    });
    await writeDraftParts(tx, policy.versions[0]!.id, ctx.organizationId, draft);
    await recordAuditEvent(tx, {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "SickPolicy",
      entityId: policy.id,
      description: `Added the sick leave policy "${name}" as a draft (${origin}).`,
      newValues: { name, origin, file },
      ...metadata,
    });
    return { policyId: policy.id, added, notes };
  });
  revalidate(result.policyId);
  const parts = [`"${name}" added as a draft. Fill in every empty number, then tick each section as reviewed before activating.`];
  if (result.added.length > 0) parts.push(`Also added: ${result.added.join(", ")}.`);
  parts.push(...result.notes);
  return { status: "success", message: parts.join(" "), policyId: result.policyId };
}
