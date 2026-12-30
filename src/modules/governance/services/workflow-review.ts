/**
 * A second person checks a workflow before it is published, where the
 * organisation asks for that. The version waits as SUBMITTED; nothing about
 * live requests changes until it is approved.
 */
import { NotificationSeverity, type ApprovalPolicyVersion } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { dayFrom, dayNumber, type OrgSnapshot, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { setRules } from "@/src/modules/governance/services/authority-setup";
import type { PublishImpact } from "@/src/modules/governance/services/impact";
import { audit, changing, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { activate, asJson, checkGraph, templateKey } from "@/src/modules/governance/services/templates";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export const PUBLISH = "governance.workflow.publish";
const GONE = "We couldn't find this workflow. It may have been deleted — refresh the page.";
const STALE = "This was changed since you opened it. Refresh, and check what it changes again.";

type Authors = Pick<ApprovalPolicyVersion, "createdByUserId" | "editedByUserId" | "submittedByUserId">;
const authorsOf = (v: Authors) => new Set([v.createdByUserId, v.editedByUserId, v.submittedByUserId].filter((id): id is string => id != null));

/** Everyone who may publish, apart from those who wrote or sent this version. */
export async function workflowCheckers(organizationId: string, version: Authors) {
  const out = authorsOf(version);
  return (await findUsersWithPermission(organizationId, PUBLISH)).filter((u) => !out.has(u.id));
}

/** Why this person cannot decide on it. Null = they can. */
export function cannotCheck(userId: string, version: Authors, someoneElseCan: boolean): string | null {
  return authorsOf(version).has(userId) && someoneElseCan ? "You prepared this version, so someone else has to check it." : null;
}

const href = (templateId: string) => `/governance/studio/${templateId}`;
async function tell(templateId: string, userIds: string[], title: string, message: string) {
  if (!userIds.length) return;
  await createSystemNotification({ title, message, severity: NotificationSeverity.INFORMATION, moduleKey: "governance", actionUrl: href(templateId), relatedType: "WorkflowTemplate", relatedId: templateId, recipients: userIds.map((userId) => ({ userId, sendEmail: false })) }).catch((error) => console.error("[workflow review] nobody was told:", error));
}

export async function submitDraft(actor: Actor, input: { templateId: string; org: OrgSnapshot; effectiveFrom?: Date | null; expectedUpdatedAt?: string | null; impact: PublishImpact | null; now?: Date }): Promise<Result> {
  const now = input.now ?? new Date(), { organizationId } = actor;
  const sent = await changing(organizationId, async (tx) => {
    const template = await tx.workflowTemplate.findFirst({ where: { id: input.templateId, organizationId, isActive: true } });
    if (!template) return refuse(GONE);
    if (template.archivedAt) return refuse("This workflow is archived. Bring it back first.");
    const row = await tx.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templateKey(template.id), status: "DRAFT" } });
    if (!row) return refuse("There is no draft to send.");
    if (input.expectedUpdatedAt && row.updatedAt.toISOString() !== input.expectedUpdatedAt) return refuse(STALE);
    const error = checkGraph(row.config as unknown as WorkflowGraph, input.org).find((i) => i.level === "error");
    if (error) return refuse(`Not sent. ${error.message}`);
    const version = await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "SUBMITTED", submittedByUserId: actor.userId, submittedAt: now, effectiveFrom: input.effectiveFrom && input.effectiveFrom > now ? input.effectiveFrom : null, reviewedByUserId: null, reviewedAt: null, reviewNote: null, ...(input.impact ? { impact: asJson(input.impact) } : {}) } });
    await audit(tx, actor, { action: "SUBMIT", entityType: "WorkflowTemplate", entityId: template.id, description: `Sent version ${row.version} of "${template.name}" to be checked.`, before: { status: "DRAFT" }, after: { status: "SUBMITTED", effectiveFrom: version.effectiveFrom, people: input.impact?.people ?? null } });
    return { ok: true as const, message: "", version, name: template.name };
  });
  if (!sent.ok) return sent;
  const others = await workflowCheckers(organizationId, sent.version);
  await tell(input.templateId, others.map((u) => u.id), "A workflow needs to be checked", `Version ${sent.version.version} of "${sent.name}" is waiting for someone to check it before it is published.`);
  return { ok: true, message: others.length ? "Sent. Nothing changes until someone else has checked it." : "Sent. Nobody else can publish workflows, so check it and approve it yourself." };
}

export async function decideVersion(actor: Actor, input: { versionId: string; approve: boolean; note: string; seen: string; org: OrgSnapshot; impact: PublishImpact | null; now?: Date }): Promise<Result> {
  const now = input.now ?? new Date(), { organizationId } = actor;
  const note = input.note.trim().slice(0, 1000);
  if (!input.approve && note.length < 5) return refuse("Say why it is declined.");
  const found = await prisma.approvalPolicyVersion.findFirst({ where: { id: input.versionId, organizationId, processKey: { startsWith: "template:" } } });
  if (!found) return refuse(GONE);
  const others = await workflowCheckers(organizationId, found);
  if (!others.some((u) => u.id === actor.userId)) {
    if (!(await findUsersWithPermission(organizationId, PUBLISH)).some((u) => u.id === actor.userId)) return refuse("You cannot publish workflows.");
    const barred = cannotCheck(actor.userId, found, others.length > 0);
    if (barred) return refuse(barred);
  }
  const alone = authorsOf(found).has(actor.userId);
  const templateId = found.processKey.slice("template:".length);
  const decided = await changing(organizationId, async (tx) => {
    const row = await tx.approvalPolicyVersion.findUniqueOrThrow({ where: { id: found.id } });
    if (row.status !== "SUBMITTED") return refuse("Someone has already decided on this.");
    if (row.updatedAt.toISOString() !== input.seen) return refuse(STALE);
    const template = await tx.workflowTemplate.findFirst({ where: { id: templateId, organizationId, isActive: true } });
    if (!template) return refuse(GONE);
    const by = { reviewedByUserId: actor.userId, reviewedAt: now, reviewNote: note || null };
    const say = (what: string) => `${what} version ${row.version} of "${template.name}"${alone ? ", which they prepared themselves, because nobody else could" : ""}.`;
    if (!input.approve) {
      await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { ...by, status: "DRAFT" } });
      await audit(tx, actor, { action: "DECLINE", entityType: "WorkflowTemplate", entityId: template.id, description: say("Declined"), before: { status: "SUBMITTED" }, after: { status: "DRAFT", note } });
      return { ok: true as const, message: "Declined. It is a draft again, and nothing has changed.", name: template.name };
    }
    // The organisation may have changed while it waited.
    const error = checkGraph(row.config as unknown as WorkflowGraph, input.org).find((i) => i.level === "error");
    if (error) return refuse(`Not approved. ${error.message} Decline it, so it can be corrected.`);
    const later = row.effectiveFrom && row.effectiveFrom > now ? row.effectiveFrom : null;
    if (later && (await tx.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: row.processKey, status: "SCHEDULED" } }))) return refuse("Another version is already scheduled. Cancel it first.");
    const kept = input.impact ? { impact: asJson(input.impact) } : {};
    const next = await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { ...by, ...kept, effectiveFrom: later, ...(later ? { status: "SCHEDULED" as const } : {}) } });
    if (!later) await activate(tx, next, actor.userId, now);
    await audit(tx, actor, { action: "APPROVE", entityType: "WorkflowTemplate", entityId: template.id, description: say(later ? "Approved and scheduled" : "Approved and published"), before: { status: "SUBMITTED" }, after: { status: later ? "SCHEDULED" : "ACTIVE", effectiveFrom: later, note: note || null, sameAsAuthor: alone } });
    return { ok: true as const, message: later ? `Approved. It takes over on ${formatDisplayDate(later)}.` : `Approved. Version ${row.version} is live for new requests. Requests already open keep their own version.`, name: template.name };
  });
  if (!decided.ok) return decided;
  // Made on the Approvals page as the policy for one kind of request.
  const kind = (found.impact as { thenUseFor?: string } | null)?.thenUseFor;
  if (kind && input.approve) {
    const used = await setRules(actor, [{ kind: "WORKFLOW", contextCode: kind, scopeType: "ORGANIZATION", scopeId: null, templateId, effectiveFrom: found.effectiveFrom && found.effectiveFrom > now ? found.effectiveFrom : dayFrom(dayNumber(now)), reason: "Set on the Approvals page" }]);
    if (!used.ok) return refuse(`The workflow was approved, but it is not in use yet. ${used.message}`);
  }
  await tell(templateId, [...authorsOf(found)].filter((id) => id !== actor.userId), input.approve ? "Your workflow was approved" : "Your workflow was declined", `Version ${found.version} of "${decided.name}".${note ? ` ${note}` : ""}`);
  return { ok: true, message: decided.message };
}

/** Take it back before anyone has decided. It becomes a draft again. */
export async function takeBack(actor: Actor, versionId: string): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const row = await tx.approvalPolicyVersion.findFirst({ where: { id: versionId, organizationId: actor.organizationId, processKey: { startsWith: "template:" }, status: "SUBMITTED" } });
    if (!row) return refuse("Someone has already decided on this.");
    await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "DRAFT" } });
    await audit(tx, actor, { action: "WITHDRAW", entityType: "WorkflowTemplate", entityId: row.processKey.slice(9), description: `Took back version ${row.version} of a workflow before it was checked.`, before: { status: "SUBMITTED" }, after: { status: "DRAFT" } });
    return { ok: true, message: "Taken back. You can change it again." };
  });
}

/** Versions waiting to be checked, for Needs you. */
export async function listWaitingWorkflows(organizationId: string, userId: string) {
  const rows = await prisma.approvalPolicyVersion.findMany({ where: { organizationId, status: "SUBMITTED", processKey: { startsWith: "template:" } }, orderBy: { submittedAt: "asc" }, take: 100 });
  if (!rows.length) return [];
  const templates = new Map((await prisma.workflowTemplate.findMany({ where: { organizationId, isActive: true, id: { in: rows.map((r) => r.processKey.slice(9)) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  return Promise.all(rows.filter((r) => templates.has(r.processKey.slice(9))).map(async (r) => {
    const templateId = r.processKey.slice(9);
    return { id: r.id, templateId, name: templates.get(templateId)!, version: r.version, at: r.submittedAt ?? r.updatedAt, from: r.effectiveFrom, people: (r.impact as PublishImpact | null)?.people ?? null, href: href(templateId), waitingOnOthers: cannotCheck(userId, r, (await workflowCheckers(organizationId, r)).length > 0) != null };
  }));
}
