"use server";

import path from "node:path";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { deleteStoredFile, resolveStoredFileAbsolutePath, safeStoredFileName, storeUploadedFile, type StoredFileMeta } from "@/src/lib/stored-file";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getProfileLeaveTypes } from "@/src/modules/hr/data/get-employment-profiles";
import { changesWhatWasChecked, POLICY_SOURCE_LIMITS, POLICY_SOURCE_STATUS_LABELS, POLICY_SOURCE_STATUSES, readPolicySource, type PolicySourceDetails, type PolicySourceStatus } from "@/src/modules/hr/lib/policy-source";
import { PROFILE_TEMPLATES, TEMPLATE_SOURCES, type TemplateSource } from "@/src/modules/hr/lib/policy-templates";

export type PolicySourceState = { status: "idle" | "error" | "success"; message: string; id?: string };

const STORAGE = "policy-sources";
const GONE = "We couldn't find this source. It may have been deleted. Refresh the page.";
class Refused extends Error {}
const fail = (message: string): PolicySourceState => ({ status: "error", message });
const done = (message: string, id?: string): PolicySourceState => ({ status: "success", message, id });
const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const iso = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const day = (value: string | null) => (value ? new Date(`${value}T00:00:00.000Z`) : null);
const toRow = ({ issuedOn, effectiveFrom, endsOn, ...rest }: PolicySourceDetails) => ({ ...rest, issuedOn: day(issuedOn), effectiveFrom: day(effectiveFrom), endsOn: day(endsOn) });
const resolvePath = (key: string) => resolveStoredFileAbsolutePath(key, STORAGE);

async function context() {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." } as const;
  return { userId: actor.actor.userId, organizationId } as const;
}

async function attempt(run: () => Promise<PolicySourceState>): Promise<PolicySourceState> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refused) return fail(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail("That is already there. Refresh the page.");
    throw error;
  }
}

function refresh(id?: string) {
  revalidatePath("/people/leave/sources");
  if (id) revalidatePath(`/people/leave/sources/${id}`);
  revalidatePath("/people/leave/profiles");
}

/** Add or change a source, with its document. Changing what was checked asks for a new check. */
export async function savePolicySource(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const id = text(formData, "id") || null;
  const details = readPolicySource((key) => text(formData, key));
  if (typeof details === "string") return fail(details);
  if (id && !(await prisma.policySource.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true } }))) return fail(GONE);
  const file = formData.get("file");
  let stored: StoredFileMeta | null = null;
  if (file instanceof File && file.size > 0) {
    try {
      stored = await storeUploadedFile({ storageKey: path.posix.join(STORAGE, ctx.organizationId, `${Date.now()}-${safeStoredFileName(file.name || "source")}`), file, resolveAbsolutePath: resolvePath });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "The document could not be saved. Try again.");
    }
  }
  const fileRow = stored ? { fileStorageKey: stored.storageKey, fileName: stored.fileName, fileMimeType: stored.mimeType, fileSize: stored.fileSize } : {};
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const saved = await prisma.$transaction(async (tx) => {
      const audit = { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", entityType: "PolicySource", newValues: { ...details, fileName: stored?.fileName }, ...metadata };
      if (!id) {
        const created = await tx.policySource.create({ data: { organizationId: ctx.organizationId, createdByUserId: ctx.userId, ...toRow(details), ...fileRow }, select: { id: true } });
        await recordAuditEvent(tx, { ...audit, action: "CREATE", entityId: created.id, description: `Added the source "${details.title}".` });
        return { id: created.id, again: false };
      }
      await lockAdvisoryXact(tx, "policy-source", id);
      const row = await tx.policySource.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!row) throw new Refused(GONE);
      const before = { kind: row.kind, title: row.title, referenceNumber: row.referenceNumber, issuingAuthority: row.issuingAuthority, appliesTo: row.appliesTo, issuedOn: iso(row.issuedOn), effectiveFrom: iso(row.effectiveFrom), endsOn: iso(row.endsOn), link: row.link, notes: row.notes };
      const again = row.status === "VERIFIED" && (stored != null || changesWhatWasChecked(before, details));
      await tx.policySource.update({ where: { id }, data: { ...toRow(details), ...fileRow, ...(again ? { status: "NEEDS_REVIEW", checkedByUserId: null, checkedAt: null } : {}) } });
      await recordAuditEvent(tx, { ...audit, action: "UPDATE", entityId: id, description: `Changed the source "${row.title}".${again ? " It needs HR review again." : ""}`, oldValues: { ...before, fileName: row.fileName } });
      return { id, again };
    });
    refresh(saved.id);
    return done(saved.again ? "Saved. It changed after it was checked, so it needs HR review again." : id ? "Saved." : "Added. It needs HR review until someone marks it as checked.", saved.id);
  });
}

/** Say whether HR has checked it, or archive it. */
export async function setPolicySourceStatus(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const id = text(formData, "id");
  const next = text(formData, "status") as PolicySourceStatus | "ARCHIVE" | "RESTORE";
  if (!(["ARCHIVE", "RESTORE", ...POLICY_SOURCE_STATUSES] as string[]).includes(next)) return fail("Choose a status.");
  if (next === "VERIFIED" && formData.get("read") !== "on") return fail("Tick that you have read the document and confirmed it still applies here.");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "policy-source", id);
      const row = await tx.policySource.findFirst({ where: { id, organizationId: ctx.organizationId } });
      if (!row) throw new Refused(GONE);
      if (next === "VERIFIED" && !row.link && !row.fileStorageKey) throw new Refused("Add the document or a link to it first, so anyone can see what was checked.");
      const data =
        next === "ARCHIVE" || next === "RESTORE"
          ? { isArchived: next === "ARCHIVE" }
          : { status: next, checkedByUserId: next === "NEEDS_REVIEW" ? null : ctx.userId, checkedAt: next === "NEEDS_REVIEW" ? null : new Date() };
      await tx.policySource.update({ where: { id }, data });
      const what = next === "ARCHIVE" ? "Archived" : next === "RESTORE" ? "Brought back" : `Marked as "${POLICY_SOURCE_STATUS_LABELS[next]}"`;
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "UPDATE", entityType: "PolicySource", entityId: id, description: `${what}: the source "${row.title}".`, oldValues: { status: row.status, isArchived: row.isArchived }, newValues: { status: next }, ...metadata });
    });
    refresh(id);
    return done("Saved.");
  });
}

/** Delete a source no rule relies on. One in use is archived instead. */
export async function deletePolicySource(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const id = text(formData, "id");
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const key = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "policy-source", id);
      const row = await tx.policySource.findFirst({ where: { id, organizationId: ctx.organizationId }, include: { _count: { select: { links: true, amounts: true } } } });
      if (!row) return null;
      if (row._count.links + row._count.amounts > 0) throw new Refused("A leave rule relies on this source, so it is kept. Archive it instead.");
      await tx.policySource.delete({ where: { id } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "DELETE", entityType: "PolicySource", entityId: id, description: `Deleted the source "${row.title}".`, oldValues: { title: row.title, referenceNumber: row.referenceNumber, link: row.link }, ...metadata });
      return row.fileStorageKey;
    });
    if (key) await deleteStoredFile(key, resolvePath).catch(() => undefined);
    refresh();
    return done("Deleted.");
  });
}

/** Say that a rule relies on this source, or take that away. The rule itself never changes. */
export async function linkPolicySource(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const linkId = text(formData, "removeLinkId");
  const sourceId = text(formData, "id");
  const metadata = await getAuditRequestMetadata(formData);
  const audit = { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", entityType: "PolicySource", entityId: sourceId, ...metadata };
  const source = await prisma.policySource.findFirst({ where: { id: sourceId, organizationId: ctx.organizationId }, select: { title: true } });
  if (!source) return fail(GONE);
  if (linkId) {
    await prisma.$transaction(async (tx) => {
      const gone = await tx.policySourceLink.deleteMany({ where: { id: linkId, sourceId } });
      if (gone.count > 0) await recordAuditEvent(tx, { ...audit, action: "UPDATE", description: `Removed a rule from the source "${source.title}".` });
    });
    refresh(sourceId);
    return done("Removed. The rule itself did not change.");
  }
  const [kind, targetId] = text(formData, "target").split(":");
  const clause = text(formData, "clause") || null;
  if (clause && clause.length > POLICY_SOURCE_LIMITS.clause) return fail(`Keep the clause under ${POLICY_SOURCE_LIMITS.clause} characters.`);
  if (!targetId) return fail("Choose the rule that relies on it.");
  const { organizationId } = ctx;
  const target =
    kind === "leaveType"
      ? (await prisma.leaveType.findFirst({ where: { id: targetId, organizationId }, select: { id: true } })) && { leaveTypeId: targetId }
      : kind === "profile"
        ? (await prisma.employmentProfileVersion.findFirst({ where: { id: targetId, profile: { organizationId } }, select: { id: true } })) && { profileVersionId: targetId }
        : kind === "sick"
          ? (await prisma.sickPolicyVersion.findFirst({ where: { id: targetId, policy: { organizationId } }, select: { id: true } })) && { sickPolicyVersionId: targetId }
          : null;
  if (!target) return fail("That rule no longer exists. Refresh the page.");
  return attempt(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.policySourceLink.create({ data: { sourceId, ...target, clause, createdByUserId: ctx.userId } });
      await recordAuditEvent(tx, { ...audit, action: "UPDATE", description: `Linked a rule to the source "${source.title}".`, newValues: { ...target, clause } });
    });
    refresh(sourceId);
    return done("Linked.");
  });
}

/** The register's rows for these template sources, adding the ones not there yet. Never changes one that is. */
async function ensureSources(tx: Prisma.TransactionClient, ctx: { userId: string; organizationId: string }, wanted: readonly TemplateSource[]) {
  await lockAdvisoryXact(tx, "policy-source-templates", ctx.organizationId);
  const ids = new Map<string, string>();
  let added = 0;
  for (const { key, status, ...details } of wanted) {
    const there = await tx.policySource.findFirst({ where: { organizationId: ctx.organizationId, title: { equals: details.title, mode: "insensitive" } }, select: { id: true } });
    if (there) {
      ids.set(key, there.id);
      continue;
    }
    const row = await tx.policySource.create({ data: { organizationId: ctx.organizationId, createdByUserId: ctx.userId, status, ...toRow(details) }, select: { id: true } });
    ids.set(key, row.id);
    added += 1;
  }
  return { ids, added };
}

/** Add the starting list of sources, all still to be checked. */
export async function addTemplateSources(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const added = await prisma.$transaction(async (tx) => {
      const result = await ensureSources(tx, ctx, TEMPLATE_SOURCES);
      if (result.added > 0) await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "PolicySource", entityId: ctx.organizationId, description: `Added ${result.added} starting sources, all still to be checked.`, ...metadata });
      return result.added;
    });
    refresh();
    return done(added > 0 ? `${added} added. None counts as checked until HR says so.` : "They are all in the list already.");
  });
}

/** A draft employment profile from a template. It changes nothing until HR activates it. */
export async function createProfileFromTemplate(_previous: PolicySourceState, formData: FormData): Promise<PolicySourceState> {
  const ctx = await context();
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const template = PROFILE_TEMPLATES.find((row) => row.key === text(formData, "templateKey"));
  if (!template) return fail("Choose a template.");
  const types = (await getProfileLeaveTypes(ctx.organizationId)).filter((type) => type.isActive);
  const categories = await prisma.leaveType.findMany({ where: { organizationId: ctx.organizationId, isActive: true, requiresBalance: true, category: { in: ["VACATION", "SICK"] } }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }], select: { id: true, category: true } });
  const metadata = await getAuditRequestMetadata(formData);
  return attempt(async () => {
    const created = await prisma.$transaction(async (tx) => {
      const same = await tx.employmentProfile.findFirst({ where: { organizationId: ctx.organizationId, name: { equals: template.name, mode: "insensitive" } }, select: { id: true } });
      if (same) throw new Refused(`There is already a profile called "${template.name}". Rename it first, or use it.`);
      const { ids } = await ensureSources(tx, ctx, TEMPLATE_SOURCES.filter((row) => template.sourceKeys.includes(row.key)));
      const amounts = template.amounts.flatMap(({ category, sourceKey, clause, ...row }, sortOrder) => {
        const type = categories.find((item) => item.category === category);
        return type ? [{ leaveTypeId: type.id, sortOrder, sourceId: ids.get(sourceKey)!, sourceClause: clause, ...row }] : [];
      });
      const profile = await tx.employmentProfile.create({
        data: {
          organizationId: ctx.organizationId,
          name: template.name,
          description: template.description,
          createdByUserId: ctx.userId,
          versions: {
            create: {
              version: 1,
              createdByUserId: ctx.userId,
              leave: { create: types.map((type, sortOrder) => ({ leaveTypeId: type.id, isOffered: true, sortOrder })) },
              amounts: { create: amounts },
              sourceLinks: { create: [...ids.values()].map((sourceId) => ({ sourceId, createdByUserId: ctx.userId })) },
            },
          },
        },
        select: { id: true },
      });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action: "CREATE", entityType: "EmploymentProfile", entityId: profile.id, description: `Added the employment profile "${template.name}" from a template (draft).`, newValues: { template: template.key, amounts }, ...metadata });
      return profile;
    });
    refresh();
    return done(`"${template.name}" added as a draft. Nothing changes for anyone until HR checks and activates it.`, created.id);
  });
}
