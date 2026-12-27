"use server";

import { revalidatePath } from "next/cache";

import { NotificationSeverity, PolicyVersionKind, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadCheckedVersion, policyCheckers, versionAuthors } from "@/src/modules/hr/services/policy-checks";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type PolicyCheckState = { status: "idle" | "error" | "success"; message: string };

class Refused extends Error {}
const fail = (message: string): PolicyCheckState => ({ status: "error", message });
const GONE = "We couldn't find this draft. It may have been discarded. Refresh the page.";
const NOTE_MAX = 1000;

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

async function read(formData: FormData) {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return { error: actor.message } as const;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { error: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." } as const;
  const kind = text(formData, "kind");
  const note = text(formData, "note");
  if (!(kind in PolicyVersionKind)) return { error: GONE } as const;
  if (note.length > NOTE_MAX) return { error: `Keep the note under ${NOTE_MAX} characters.` } as const;
  return { userId: actor.actor.userId, organizationId, kind: kind as PolicyVersionKind, versionId: text(formData, "versionId"), note: note || null, metadata: await getAuditRequestMetadata(formData) } as const;
}

async function attempt(run: () => Promise<PolicyCheckState>): Promise<PolicyCheckState> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refused) return fail(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail("This draft was already sent to be checked. Refresh the page.");
    throw error;
  }
}

/** Ask someone else to check a draft as it stands. Nothing changes for anyone. */
export async function sendPolicyVersionForCheck(_previous: PolicyCheckState, formData: FormData): Promise<PolicyCheckState> {
  const ctx = await read(formData);
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const { organizationId, kind, versionId } = ctx;
  return attempt(async () => {
    const sent = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "policy-check", versionId);
      const version = await loadCheckedVersion(tx, organizationId, kind, versionId);
      if (!version?.isDraft) throw new Refused(GONE);
      const authors = await versionAuthors(tx, kind, versionId, version);
      const checkers = await policyCheckers(organizationId, new Set([...authors, ctx.userId]));
      if (checkers.length === 0) throw new Refused("Nobody else can check it: everyone who manages leave has worked on this draft. Give someone else that permission, or switch off the second check in Leave rules.");
      // A question about an earlier state of the draft no longer means anything.
      await tx.policyVersionCheck.deleteMany({ where: { kind, versionId, status: "WAITING", versionStamp: { not: version.stamp } } });
      const check = await tx.policyVersionCheck.create({ data: { organizationId, kind, versionId, versionStamp: version.stamp, requestNote: ctx.note, requestedByUserId: ctx.userId }, select: { id: true } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId, moduleKey: "hr", action: "CREATE", entityType: "PolicyVersionCheck", entityId: check.id, description: `Sent ${version.label} to be checked.`, newValues: { kind, versionId, note: ctx.note }, ...ctx.metadata });
      return { version, checkers, checkId: check.id };
    });
    await createSystemNotification({
      title: "A leave policy needs to be checked",
      message: `${sent.version.label} is waiting for someone to check it before it can be activated.`,
      severity: NotificationSeverity.INFORMATION,
      moduleKey: "hr",
      actionUrl: sent.version.href,
      relatedType: "PolicyVersionCheck",
      relatedId: sent.checkId,
      recipients: sent.checkers.map((user) => ({ userId: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` })),
    });
    revalidatePath(sent.version.href);
    return { status: "success", message: "Sent. It can be activated once someone else has checked it." };
  });
}

/** Approve a waiting draft or send it back. Never by anyone who worked on it. */
export async function decidePolicyVersionCheck(_previous: PolicyCheckState, formData: FormData): Promise<PolicyCheckState> {
  const ctx = await read(formData);
  if ("error" in ctx) return fail(ctx.error ?? GONE);
  const { organizationId, kind, versionId } = ctx;
  const approve = text(formData, "decision") === "APPROVE";
  if (!approve && (ctx.note ?? "").length < 5) return fail("Say what has to change, in at least 5 characters.");
  return attempt(async () => {
    const decided = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "policy-check", versionId);
      const version = await loadCheckedVersion(tx, organizationId, kind, versionId);
      const check = await tx.policyVersionCheck.findFirst({ where: { organizationId, kind, versionId, status: "WAITING" } });
      if (!version || !check) throw new Refused("This is no longer waiting to be checked. Refresh the page.");
      if (check.requestedByUserId === ctx.userId || (await versionAuthors(tx, kind, versionId, version)).has(ctx.userId)) throw new Refused("You worked on this draft or sent it, so someone else has to check it.");
      if (approve && check.versionStamp.getTime() !== version.stamp.getTime()) throw new Refused("This draft changed after it was sent. It has to be sent to be checked again.");
      await tx.policyVersionCheck.update({ where: { id: check.id }, data: { status: approve ? "APPROVED" : "SENT_BACK", decidedByUserId: ctx.userId, decidedAt: new Date(), decisionNote: ctx.note } });
      await recordAuditEvent(tx, { userId: ctx.userId, organizationId, moduleKey: "hr", action: "UPDATE", entityType: "PolicyVersionCheck", entityId: check.id, description: `${approve ? "Checked and approved" : "Sent back"} ${version.label}.`, newValues: { kind, versionId, approved: approve, note: ctx.note }, ...ctx.metadata });
      return { version, check };
    });
    await createSystemNotification({
      title: approve ? "Your leave policy was approved" : "Your leave policy was sent back",
      message: approve ? `${decided.version.label} has been checked. It can be activated now.` : `${decided.version.label} was sent back: ${ctx.note}`,
      severity: NotificationSeverity.INFORMATION,
      moduleKey: "hr",
      actionUrl: decided.version.href,
      relatedType: "PolicyVersionCheck",
      relatedId: decided.check.id,
      recipients: [{ userId: decided.check.requestedByUserId }],
    });
    revalidatePath(decided.version.href);
    return { status: "success", message: approve ? "Approved. It can be activated now." : "Sent back." };
  });
}
