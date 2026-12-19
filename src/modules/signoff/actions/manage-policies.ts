"use server";

import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { deleteStoredFile } from "@/src/lib/stored-file";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { askLabel, nextStepLine, parseMode, parseQuiz, POLICY_MODES, type PolicyMode } from "@/src/modules/signoff/lib/policy-modes";
import { POLICY_ADMIN_PERMISSIONS, validatePolicy } from "@/src/modules/signoff/lib/sign-off";
import { acknowledgePolicy } from "@/src/modules/signoff/services/policy-actions";
import { isOpen, loadPolicyStandings, policySigners } from "@/src/modules/signoff/services/policy-standing";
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
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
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
    required: text(formData, "required") !== "no",
    reference: text(formData, "reference").slice(0, 60) || null,
    category: text(formData, "category").slice(0, 80) || null,
    departmentId: text(formData, "departmentId") || null,
    contactUserId: text(formData, "contactUserId") || null,
    reviewOn: text(formData, "reviewOn"),
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));
const toDate = (value: string) => (value ? new Date(`${value}T00:00:00.000Z`) : null);

/** The department and contact must be this organisation's own. */
async function detailsProblem(organizationId: string, details: ReturnType<typeof readDetails>): Promise<string | null> {
  if (details.reviewOn && !isDate(details.reviewOn)) return "Enter a valid review date.";
  if (details.departmentId && !(await prisma.department.count({ where: { id: details.departmentId, organizationId } }))) return "Choose the department again.";
  if (details.contactUserId && !(await prisma.user.count({ where: { id: details.contactUserId, organizationId, isActive: true } }))) return "Choose who answers questions again.";
  return null;
}

type VersionRules = { mode: PolicyMode; effectiveOn: Date | null; quiz?: { text: string; options: string[]; answer: number }[]; passMark: number | null; verifyBy: string | null };

/** What this version asks of people. */
function readVersionRules(formData: FormData): { ok: true; rules: VersionRules } | { ok: false; message: string } {
  const raw = text(formData, "mode") || "SIGN";
  const mode = POLICY_MODES.find((m) => m === raw);
  if (!mode) return { ok: false, message: "Choose what people are asked to do." };
  const effective = text(formData, "effectiveOn");
  if (effective && !isDate(effective)) return { ok: false, message: "Enter a valid start date." };
  const rules: VersionRules = { mode, effectiveOn: toDate(effective), passMark: null, verifyBy: null };
  if (mode === "VERIFY") rules.verifyBy = text(formData, "verifyBy") === "MANAGER" ? "MANAGER" : "HR";
  if (mode === "QUIZ") {
    let typed: unknown = null;
    try { typed = JSON.parse(text(formData, "quiz") || "null"); } catch { /* said below */ }
    const quiz = parseQuiz(typed);
    if (!quiz.ok) return quiz;
    const pass = Number(text(formData, "passMark") || quiz.questions.length);
    if (!Number.isInteger(pass) || pass < 1 || pass > quiz.questions.length) return { ok: false, message: `Choose how many must be right, from 1 to ${quiz.questions.length}.` };
    rules.quiz = quiz.questions;
    rules.passMark = pass;
  }
  return { ok: true, rules };
}

/** People who still have to do a policy, without those waiting for an answer to a question. */
async function waitingUserIds(organizationId: string, policyId: string): Promise<string[]> {
  const [found] = await loadPolicyStandings(organizationId, { where: { id: policyId } });
  return [...(found?.people.values() ?? [])].flatMap((p) => (isOpen(p.standing) && !p.questionOpen && p.userId ? [p.userId] : []));
}

/** In-app only (no email yet): tell people they have something to sign. */
async function notifySigners(input: {
  organizationId: string;
  policy: { id: string; title: string; audienceKind: string; audienceIds: string[] };
  title: string;
  message: string;
  /** Exactly these people. Default: the policy's audience. */
  toUserIds?: string[];
}) {
  const userIds = input.toUserIds ?? policySigners(await loadAudienceCandidates(input.organizationId), input.policy).map((c) => c.userId);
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

function notice(mode: PolicyMode, title: string, by = ""): { title: string; message: string } {
  if (mode === "INFO") return { title: `For your information: ${title}`, message: "Nothing is asked of you." };
  return { title: `Please ${askLabel(mode).toLowerCase()}: ${title}`, message: `${nextStepLine(mode)}${by ? ` Finish by ${formatDisplayDate(by)}.` : ""}` };
}

/** New policy: details, who must sign and the PDF (published straight away). */
export async function createPolicy(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const details = readDetails(formData);
  const problems = validatePolicy({ ...details, today: todayIsoDate() });
  if (problems.length) return { status: "error", message: problems[0]! };
  const refused = await detailsProblem(who.organizationId, details);
  if (refused) return { status: "error", message: refused };
  const asked = readVersionRules(formData);
  if (!asked.ok) return { status: "error", message: asked.message };
  const { rules } = asked;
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
      mode: rules.mode,
      required: details.required,
      reference: details.reference,
      category: details.category,
      departmentId: details.departmentId,
      contactUserId: details.contactUserId,
      reviewOn: toDate(details.reviewOn),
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
        ...rules,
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
      newValues: { version: 1, mode: rules.mode, required: details.required, audienceKind: details.audienceKind, signBy: details.signBy || null },
      ...metadata,
    });
  });
  const sent = await notifySigners({
    organizationId: who.organizationId,
    policy,
    ...notice(rules.mode, policy.title, details.required ? details.signBy : ""),
  });
  refresh(policy.id);
  return { status: "success", message: `Published. ${sent} ${sent === 1 ? "person has" : "people have"} been ${rules.mode === "INFO" ? "told" : "asked"}.`, id: policy.id };
}

/** Change the title, summary, who must sign or the sign-by date (no new file). */
export async function updatePolicyDetails(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const who = await admin();
  if (!who.ok) return { status: "error", message: who.message };
  const policy = await prisma.policy.findFirst({ where: { id: text(formData, "id"), organizationId: who.organizationId } });
  if (!policy) return { status: "error", message: "We couldn't find this policy. It may have been deleted — refresh the page." };
  const details = readDetails(formData);
  const sameDate = details.signBy === (policy.signBy?.toISOString().slice(0, 10) ?? "");
  const problems = validatePolicy({ ...details, today: sameDate ? "0000-01-01" : todayIsoDate() });
  if (problems.length) return { status: "error", message: problems[0]! };
  const refused = await detailsProblem(who.organizationId, { ...details, contactUserId: details.contactUserId === policy.contactUserId ? null : details.contactUserId });
  if (refused) return { status: "error", message: refused };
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
        required: details.required,
        reference: details.reference,
        category: details.category,
        departmentId: details.departmentId,
        contactUserId: details.contactUserId,
        reviewOn: toDate(details.reviewOn),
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
      oldValues: { title: policy.title, audienceKind: policy.audienceKind, audienceIds: policy.audienceIds, signBy: policy.signBy, required: policy.required, contactUserId: policy.contactUserId },
      newValues: { title: row.title, audienceKind: row.audienceKind, audienceIds: row.audienceIds, signBy: row.signBy, required: row.required, contactUserId: row.contactUserId },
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
        ...notice(parseMode(updated.mode), updated.title),
        toUserIds: added,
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
  const read = readVersionRules(formData);
  if (!read.ok) return { status: "error", message: read.message };
  const { rules } = read;
  if (!asksAgain && rules.mode !== policy.mode && rules.mode !== "INFO") {
    return { status: "error", message: "People are being asked for something different, so everyone has to do it again. Choose that, or keep what is asked the same." };
  }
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
        data: { currentVersion: version, mode: rules.mode, ...(asksAgain ? { signBaselineVersion: version } : {}) },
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
          ...rules,
        },
      });
      await recordAuditEvent(tx, {
        userId: who.actor.userId,
        organizationId: who.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "Policy",
        entityId: policy.id,
        description: `Published version ${version} of policy "${policy.title}"${asksAgain ? " (everyone is asked again)" : " (small correction)"}.`,
        newValues: { version, mode: rules.mode, asksAgain, changeNote },
        ...metadata,
      });
    });
  } catch (error) {
    await deleteStoredFile(stored.storageKey, resolvePolicyFileAbsolutePath);
    return { status: "error", message: error instanceof Error ? error.message : "The version could not be published." };
  }
  let message = `Version ${version} published.`;
  if (asksAgain) {
    const open = await waitingUserIds(who.organizationId, policy.id);
    const sent = await notifySigners({
      organizationId: who.organizationId,
      policy,
      title: rules.mode === "INFO" ? `Updated: ${policy.title}` : `Updated, please ${askLabel(rules.mode).toLowerCase()}: ${policy.title}`,
      message: rules.mode === "INFO" ? changeNote : `${changeNote} ${nextStepLine(rules.mode)}`,
      // People asked outside the audience are told too.
      toUserIds: rules.mode === "INFO" ? undefined : open,
    });
    message += ` ${sent} ${sent === 1 ? "person has" : "people have"} been ${rules.mode === "INFO" ? "told" : "asked again"}.`;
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
  if (!policy) return { status: "error", message: "We couldn't find this policy. It may have been deleted — refresh the page." };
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
  const to = await waitingUserIds(who.organizationId, policy.id);
  if (!to.length) return { status: "success", message: "Nobody is left to remind." };
  await notifySigners({
    organizationId: who.organizationId,
    policy,
    title: `Reminder: please ${askLabel(policy.mode).toLowerCase()} ${policy.title}`,
    message: `${nextStepLine(parseMode(policy.mode))}${policy.signBy ? ` Finish by ${formatDisplayDate(policy.signBy)}.` : ""}`,
    toUserIds: to,
  });
  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: who.actor.userId,
    organizationId: who.organizationId,
    moduleKey: "hr",
    action: "UPDATE",
    entityType: "Policy",
    entityId: policy.id,
    description: `Reminded ${to.length} people about policy "${policy.title}".`,
    ...metadata,
  });
  return { status: "success", message: `Reminder sent to ${to.length} ${to.length === 1 ? "person" : "people"}.` };
}

/** The employee signs or acknowledges the current version, whichever it asks for. */
export async function signPolicy(_previous: SignOffFormState, formData: FormData): Promise<SignOffFormState> {
  const actor = await requireActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const policyId = text(formData, "id");
  const answers = Array.from({ length: 20 }, (_, i) => {
    const value = text(formData, `answer_${i}`);
    return /^\d$/.test(value) ? Number(value) : null;
  });
  const result = await acknowledgePolicy(
    { organizationId, userId: actor.actor.userId, employeeId: actor.actor.employeeId, isHr: false, audit: await getAuditRequestMetadata(formData) },
    { policyId, version: Number(text(formData, "version")), agreed: formData.get("agree") === "on", typedName: text(formData, "signedName"), answers },
  );
  if (!result.ok) return { status: "error", message: result.message };
  refresh(policyId);
  revalidatePath("/", "layout");
  return { status: "success", message: result.message };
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
  if (!policy) return { status: "error", message: "We couldn't find this policy. It may have been deleted — refresh the page." };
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
