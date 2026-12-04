"use server";

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { deleteStoredFile } from "@/src/lib/stored-file";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { policySigners } from "@/src/modules/signoff/data/get-sign-off";
import { POLICY_ADMIN_PERMISSIONS, signatureCounts, validatePolicy, validateSignature } from "@/src/modules/signoff/lib/sign-off";
import { resolvePolicyFileAbsolutePath, storePolicyFile } from "@/src/modules/signoff/lib/store-policy-file";

export type SignOffFormState = { status: "idle" | "error" | "success"; message: string; id?: string };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function uploaded(formData: FormData, key: string): File | null {
  const value = formData.get(key);
  return value instanceof File && value.size > 0 ? value : null;
}

function refresh(policyId?: string) {
  revalidatePath("/announcements");
  if (policyId) revalidatePath(`/announcements/policies/${policyId}`);
}

async function admin() {
  const actor = await requireActor(...POLICY_ADMIN_PERMISSIONS);
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "No organisation for this session." };
  return { ok: true as const, actor: actor.actor, organizationId };
}

function readDetails(formData: FormData) {
  const audienceKind = text(formData, "audienceKind") || "ALL";
  const audienceIds =
    audienceKind === "ALL"
      ? []
      : formData
          .getAll(`audience_${audienceKind}`)
          .filter((v): v is string => typeof v === "string" && v.length > 0);
  return {
    title: text(formData, "title"),
    summary: text(formData, "summary"),
    audienceKind,
    audienceIds,
    signBy: text(formData, "signBy"),
  };
}

/** In-app only (no email yet): tell people they have something to sign. */
async function notifySigners(input: {
  organizationId: string;
  policy: { id: string; title: string; audienceKind: string; audienceIds: string[] };
  title: string;
  message: string;
  onlyUserIds?: string[];
}) {
  const candidates = await loadAudienceCandidates(input.organizationId);
  let userIds = policySigners(candidates, input.policy).map((c) => c.userId);
  if (input.onlyUserIds) userIds = userIds.filter((id) => input.onlyUserIds!.includes(id));
  if (!userIds.length) return 0;
  const { createSystemNotification } = await import("@/src/modules/notifications/services/create-system-notification");
  await createSystemNotification({
    title: input.title,
    message: input.message,
    moduleKey: "hr",
    actionUrl: `/announcements/policies/${input.policy.id}`,
    relatedType: "Policy",
    relatedId: input.policy.id,
    recipients: userIds.map((userId) => ({ userId, sendEmail: false })),
  }).catch((error) => console.error("[sign-off] notify failed:", error));
  return userIds.length;
}

/** New policy: details, who must sign and the PDF (published straight away). */
export async function createPolicy(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const details = readDetails(formData);
  const problems = validatePolicy({ ...details, today: todayIsoDate() });
  if (problems.length) return { status: "error", message: problems[0]! };
  const file = uploaded(formData, "file");
  if (!file) return { status: "error", message: "Attach the policy as a PDF." };

  const policy = await prisma.policy.create({
    data: {
      organizationId: who.organizationId,
      title: details.title,
      summary: details.summary || null,
      audienceKind: details.audienceKind as "ALL",
      audienceIds: details.audienceIds,
      signBy: details.signBy ? new Date(`${details.signBy}T00:00:00.000Z`) : null,
      createdByUserId: who.actor.userId,
    },
  });
  let stored;
  try {
    stored = await storePolicyFile({ policyId: policy.id, version: 1, file });
  } catch (error) {
    await prisma.policy.delete({ where: { id: policy.id } });
    return { status: "error", message: error instanceof Error ? error.message : "The file could not be saved." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.policyVersion.create({
      data: {
        policyId: policy.id,
        version: 1,
        fileStorageKey: stored.storageKey,
        fileName: stored.fileName,
        mimeType: stored.mimeType ?? "application/pdf",
        fileSize: stored.fileSize,
        sha256: stored.sha256,
        publishedByUserId: who.actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "Policy",
      entityId: policy.id,
      description: `Published policy "${policy.title}" for sign-off.`,
      newValues: { version: 1, audienceKind: details.audienceKind, signBy: details.signBy || null },
      ...metadata,
    });
  });
  const sent = await notifySigners({
    organizationId: who.organizationId,
    policy,
    title: `Please read and sign: ${policy.title}`,
    message: details.signBy ? `Sign by ${details.signBy}.` : "Open it to read and sign.",
  });
  refresh(policy.id);
  return { status: "success", message: `Published. ${sent} ${sent === 1 ? "person has" : "people have"} been asked to sign.`, id: policy.id };
}

/** Change the title, summary, who must sign or the sign-by date (no new file). */
export async function updatePolicyDetails(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const policy = await prisma.policy.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId } });
  if (!policy) return { status: "error", message: "Policy not found." };
  const details = readDetails(formData);
  const sameDate = details.signBy === (policy.signBy?.toISOString().slice(0, 10) ?? "");
  const problems = validatePolicy({ ...details, today: sameDate ? "0000-01-01" : todayIsoDate() });
  if (problems.length) return { status: "error", message: problems[0]! };
  const metadata = await getAuditRequestMetadata(formData);
  const before = await loadAudienceCandidates(who.organizationId).then((c) => new Set(policySigners(c, policy).map((p) => p.userId)));
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.policy.update({
      where: { id: policy.id },
      data: {
        title: details.title,
        summary: details.summary || null,
        audienceKind: details.audienceKind as "ALL",
        audienceIds: details.audienceIds,
        signBy: details.signBy ? new Date(`${details.signBy}T00:00:00.000Z`) : null,
      },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Policy",
      entityId: policy.id,
      description: `Updated details of policy "${row.title}".`,
      oldValues: { title: policy.title, audienceKind: policy.audienceKind, audienceIds: policy.audienceIds, signBy: policy.signBy },
      newValues: { title: row.title, audienceKind: row.audienceKind, audienceIds: row.audienceIds, signBy: row.signBy },
      ...metadata,
    });
    return row;
  });
  // People newly added to the audience are asked to sign.
  if (updated.status === "ACTIVE") {
    const candidates = await loadAudienceCandidates(who.organizationId);
    const added = policySigners(candidates, updated).map((p) => p.userId).filter((id) => !before.has(id));
    if (added.length) {
      await notifySigners({
        organizationId: who.organizationId,
        policy: updated,
        title: `Please read and sign: ${updated.title}`,
        message: "Open it to read and sign.",
        onlyUserIds: added,
      });
    }
  }
  refresh(policy.id);
  return { status: "success", message: "Policy details saved." };
}

/** Publish a new file. Unless it is a small correction, everyone signs again. */
export async function publishPolicyVersion(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const policy = await prisma.policy.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId, status: "ACTIVE" } });
  if (!policy) return { status: "error", message: "Only active policies can get a new version." };
  const file = uploaded(formData, "file");
  if (!file) return { status: "error", message: "Attach the new version as a PDF." };
  const changeNote = text(formData, "changeNote");
  if (changeNote.length < 3) return { status: "error", message: "Say what changed, so people know what they are signing." };
  const asksAgain = text(formData, "asksAgain") !== "no";
  const version = policy.currentVersion + 1;

  let stored;
  try {
    stored = await storePolicyFile({ policyId: policy.id, version, file });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The file could not be saved." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.policy.updateMany({
        where: { id: policy.id, currentVersion: policy.currentVersion },
        data: { currentVersion: version, ...(asksAgain ? { signBaselineVersion: version } : {}) },
      });
      if (claimed.count !== 1) throw new Error("Someone else published a version at the same time. Reload and try again.");
      await tx.policyVersion.create({
        data: {
          policyId: policy.id,
          version,
          changeNote,
          asksAgain,
          fileStorageKey: stored.storageKey,
          fileName: stored.fileName,
          mimeType: stored.mimeType ?? "application/pdf",
          fileSize: stored.fileSize,
          sha256: stored.sha256,
          publishedByUserId: who.actor.userId,
        },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "Policy",
        entityId: policy.id,
        description: `Published version ${version} of policy "${policy.title}"${asksAgain ? " (everyone signs again)" : " (small correction)"}.`,
        newValues: { version, asksAgain, changeNote },
        ...metadata,
      });
    });
  } catch (error) {
    await deleteStoredFile(stored.storageKey, resolvePolicyFileAbsolutePath);
    return { status: "error", message: error instanceof Error ? error.message : "The version could not be published." };
  }
  let message = `Version ${version} published.`;
  if (asksAgain) {
    const sent = await notifySigners({
      organizationId: who.organizationId,
      policy,
      title: `Updated policy to sign: ${policy.title}`,
      message: changeNote,
    });
    message += ` ${sent} ${sent === 1 ? "person has" : "people have"} been asked to sign again.`;
  }
  refresh(policy.id);
  return { status: "success", message };
}

/** Archive (nobody is asked any more; signatures are kept) or restore. */
export async function setPolicyArchived(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const archive = text(formData, "archive") === "yes";
  const policy = await prisma.policy.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId } });
  if (!policy) return { status: "error", message: "Policy not found." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.policy.update({
      where: { id: policy.id },
      data: archive
        ? { status: "ARCHIVED", archivedAt: new Date(), archivedByUserId: who.actor.userId }
        : { status: "ACTIVE", archivedAt: null, archivedByUserId: null },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Policy",
      entityId: policy.id,
      description: `${archive ? "Archived" : "Restored"} policy "${policy.title}".`,
      ...metadata,
    });
  });
  refresh(policy.id);
  return { status: "success", message: archive ? "Policy archived. Signatures are kept." : "Policy restored." };
}

/** Remind everyone who still has to sign (in-app notification). */
export async function remindPolicySigners(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const policy = await prisma.policy.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId, status: "ACTIVE" } });
  if (!policy) return { status: "error", message: "Only active policies can send reminders." };
  const candidates = await loadAudienceCandidates(who.organizationId);
  const signers = policySigners(candidates, policy);
  const signed = await prisma.policySignature.findMany({
    where: { policyId: policy.id, version: { gte: policy.signBaselineVersion } },
    select: { employeeId: true },
  });
  const done = new Set(signed.map((s) => s.employeeId));
  const waitingUserIds = signers.filter((s) => !done.has(s.employeeId!)).map((s) => s.userId);
  if (!waitingUserIds.length) return { status: "success", message: "Everyone has signed. No reminders needed." };
  await notifySigners({
    organizationId: who.organizationId,
    policy,
    title: `Reminder: please sign ${policy.title}`,
    message: policy.signBy ? `Sign by ${policy.signBy.toISOString().slice(0, 10)}.` : "Open it to read and sign.",
    onlyUserIds: waitingUserIds,
  });
  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: who.actor.userId,
    organizationId: who.organizationId,
    moduleKey: "hr",
    action: "UPDATE",
    entityType: "Policy",
    entityId: policy.id,
    description: `Reminded ${waitingUserIds.length} people to sign policy "${policy.title}".`,
    ...metadata,
  });
  return { status: "success", message: `Reminder sent to ${waitingUserIds.length} ${waitingUserIds.length === 1 ? "person" : "people"}.` };
}

/** The employee signs the current version: box ticked and their name typed. */
export async function signPolicy(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const actor = await requireActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  const employeeId = actor.actor.employeeId;
  if (!organizationId || !employeeId) return { status: "error", message: "Only employees sign policies." };

  const policy = await prisma.policy.findFirst({
    where: { id: text(formData, "id"), organizationId, status: "ACTIVE" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  const current = policy?.versions[0];
  if (!policy || !current) return { status: "error", message: "This policy is no longer open for signing." };
  if (Number(text(formData, "version")) !== current.version) {
    return { status: "error", message: "A newer version was just published. Reload to read it before signing." };
  }
  const candidates = await loadAudienceCandidates(organizationId);
  if (!policySigners(candidates, policy).some((c) => c.employeeId === employeeId)) {
    return { status: "error", message: "You are not asked to sign this policy." };
  }
  const existing = await prisma.policySignature.findFirst({
    where: { policyId: policy.id, employeeId },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  if (existing && signatureCounts(existing.version, policy.signBaselineVersion)) {
    return { status: "error", message: "You have already signed this policy." };
  }

  const person = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { firstName: true, lastName: true, preferredName: true, middleName: true },
  });
  if (!person) return { status: "error", message: "Your employee record was not found." };
  const typedName = text(formData, "signedName");
  const problem = validateSignature({ agreed: formData.get("agree") === "on", typedName, person });
  if (problem) return { status: "error", message: problem };

  const metadata = await getAuditRequestMetadata(formData);
  try {
    await prisma.$transaction(async (tx) => {
      const signature = await tx.policySignature.create({
        data: {
          policyId: policy.id,
          policyVersionId: current.id,
          version: current.version,
          employeeId,
          userId: actor.actor.userId,
          signedName: typedName.replace(/\s+/g, " "),
          documentSha256: current.sha256,
          ipAddress: metadata.ipAddress ?? null,
          userAgent: metadata.userAgent ?? null,
        },
      });
      await recordAuditEvent(tx, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "SIGN",
        entityType: "Policy",
        entityId: policy.id,
        description: `Signed policy "${policy.title}" version ${current.version}.`,
        newValues: { signatureId: signature.id, version: current.version, sha256: current.sha256 },
        ...metadata,
      });
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { status: "error", message: "You have already signed this version." };
    throw error;
  }
  refresh(policy.id);
  revalidatePath("/", "layout");
  return { status: "success", message: `Signed. Thank you, a record of your signature is kept with ${policy.title}.` };
}

/**
 * Delete a policy made in error (a reason is required). It disappears from
 * Sign-off and nobody is asked to sign it; the policy, its files and any
 * signatures are kept for the audit trail.
 */
export async function deletePolicy(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  if (!(await isRecordDeletionAllowed(who.organizationId))) return { status: "error", message: RECORD_DELETION_OFF_MESSAGE };
  const reason = text(formData, "reason");
  if (reason.length < 3) return { status: "error", message: "Say why the policy is being deleted." };
  const policy = await prisma.policy.findFirst({
    where: { id: text(formData, "id"), organizationId: who.organizationId, status: { not: "DELETED" } },
    include: { _count: { select: { signatures: true } } },
  });
  if (!policy) return { status: "error", message: "Policy not found." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.policy.update({
      where: { id: policy.id },
      data: { status: "DELETED", deletedAt: new Date(), deletedByUserId: who.actor.userId, deleteReason: reason },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "hr",
      action: "DELETE",
      entityType: "Policy",
      entityId: policy.id,
      description: `Deleted policy "${policy.title}" (${policy._count.signatures} signatures kept): ${reason}`,
      oldValues: { status: policy.status },
      newValues: { status: "DELETED" },
      ...metadata,
    });
  });
  refresh(policy.id);
  revalidatePath("/", "layout");
  return { status: "success", message: `"${policy.title}" deleted.` };
}
