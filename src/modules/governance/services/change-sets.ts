/**
 * Planned changes to who positions report to. Prepared as a draft, checked as
 * a whole, approved by a second person where the organisation asks for that,
 * and put into effect on their own day. Until then no line moves.
 */
import { NotificationSeverity, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { scheduledChanges } from "@/src/modules/governance/data/lines-on";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { cannotDecideChange, changeSetHref, checkLines, plannedBy, seatName, type Line, type PlannedLine } from "@/src/modules/governance/lib/change-set";
import type { OrgSnapshot } from "@/src/modules/governance/lib/model";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { previewImpact, type Impact } from "@/src/modules/governance/services/impact";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { audit, changing, refuse, type Actor, type Result, type Tx } from "@/src/modules/governance/services/shared";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

const PERMISSION = "people.manage";
const MAX_LINES = 200;
const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const GONE = "We couldn't find this change. It may have been deleted. Refresh the page.";
const STALE = "This has changed since you opened it. Look at it again.";
class Refused extends Error {}
/** `lines` and `seen` are what a review and a send are made against. */
type Saved = { id: string; seen: string; lines: PlannedLine[] };

const withItems = { include: { items: true } } satisfies Prisma.OrgChangeSetDefaultArgs;
type Row = Prisma.OrgChangeSetGetPayload<typeof withItems>;
export const plannedLinesOf = (row: Pick<Row, "items">): PlannedLine[] => row.items.map((i) => ({ positionId: i.positionId, reportsToPositionId: i.toPositionId, from: i.fromPositionId }));

/** What the approver sees, kept with the change so it still reads true later. */
export type SavedImpact = Pick<Impact, "changes" | "people" | "waiting"> & { lines: { position: string; before: string; after: string }[] };

/** The structure this set starts from: today's lines plus what is agreed for before its day. */
async function baseline(tx: Tx, organizationId: string, on: string, exceptId?: string): Promise<OrgSnapshot> {
  return plannedBy(await loadOrgSnapshot(organizationId, { db: tx }), await scheduledChanges(organizationId, tx, exceptId), on);
}

const describe = (org: OrgSnapshot, lines: readonly PlannedLine[]) => lines.map((l) => {
  const name = (id: string | null) => (id ? seatName(org.positions.get(id)) : "Nobody");
  return { position: seatName(org.positions.get(l.positionId)), before: name(l.from), after: name(l.reportsToPositionId) };
});

/** Another agreed change that moves one of the same positions on that day or later. */
async function clash(tx: Tx, organizationId: string, set: Row): Promise<string | null> {
  const other = await tx.orgChangeSet.findFirst({
    where: { organizationId, id: { not: set.id }, status: "SCHEDULED", effectiveOn: { gte: set.effectiveOn }, items: { some: { positionId: { in: set.items.map((i) => i.positionId) } } } },
    select: { title: true, effectiveOn: true },
  });
  return other ? `"${other.title}" already moves one of these positions on ${formatDisplayDate(other.effectiveOn)}. Cancel that one first, or take the position out of this one.` : null;
}

/** Anyone but the person who prepared it and the people whose own position moves. */
export async function changeDeciders(organizationId: string, set: { createdByUserId: string; positionIds: readonly string[] }) {
  const [users, movers] = await Promise.all([
    findUsersWithPermission(organizationId, PERMISSION),
    prisma.user.findMany({ where: { organizationId, employee: { OR: [{ positionId: { in: [...set.positionIds] } }, { assignments: { some: { isCurrent: true, positionId: { in: [...set.positionIds] } } } }] } }, select: { id: true } }),
  ]);
  const out = new Set([set.createdByUserId, ...movers.map((m) => m.id)]);
  return users.filter((u) => !out.has(u.id));
}

async function tell(set: { id: string; title: string; organizationId: string }, userIds: (string | null)[], title: string, message: string, severity: NotificationSeverity = NotificationSeverity.INFORMATION) {
  const recipients = [...new Set(userIds.filter((id): id is string => Boolean(id)))].map((userId) => ({ userId, sendEmail: false }));
  if (!recipients.length) return;
  await createSystemNotification({ title, message, severity, moduleKey: "hr", actionUrl: changeSetHref(set.id), relatedType: "OrgChangeSet", relatedId: set.id, recipients }).catch((error) => console.error("[reporting change] nobody was told:", error));
}

async function guarded<T>(organizationId: string, work: (tx: Tx) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; message: string }> {
  try {
    return { ok: true, value: await changing(organizationId, work) };
  } catch (error) {
    if (error instanceof Refused) return refuse(error.message);
    throw error;
  }
}

async function own(tx: Tx, actor: Actor, id: string, seen: string): Promise<Row> {
  const row = await tx.orgChangeSet.findFirst({ where: { id, organizationId: actor.organizationId }, ...withItems });
  if (!row) throw new Refused(GONE);
  if (row.status !== "DRAFT") throw new Refused("Only a draft can be changed.");
  // One person prepares, so whoever approves has had no hand in it.
  if (row.createdByUserId !== actor.userId) throw new Refused("Only the person who prepared this draft can change it. You can copy it into a draft of your own.");
  if (row.updatedAt.toISOString() !== seen) throw new Refused(STALE);
  return row;
}

export type DraftInput = { id: string | null; seen: string | null; title: string; reason: string; effectiveOn: string; lines: Line[] };

/** Save a draft. It may be incomplete or not fit yet; that is checked when it is sent. */
export async function saveChangeSet(actor: Actor, input: DraftInput, today = todayIsoDate()): Promise<Result<Saved>> {
  if (input.title.length < 3) return refuse("Give it a name.");
  if (input.effectiveOn < today) return refuse("The day it takes effect can't be in the past.");
  if (input.lines.length > MAX_LINES) return refuse(`That is more than ${MAX_LINES} positions. Split it into smaller changes.`);
  if (new Set(input.lines.map((l) => l.positionId)).size !== input.lines.length) return refuse("A position can only be in it once.");
  const saved = await guarded(actor.organizationId, async (tx) => {
    const before = input.id ? await own(tx, actor, input.id, input.seen ?? "") : null;
    const org = await baseline(tx, actor.organizationId, input.effectiveOn, before?.id);
    for (const l of input.lines) {
      if (!org.positions.has(l.positionId) || (l.reportsToPositionId && !org.positions.has(l.reportsToPositionId))) throw new Refused("We couldn't find one of these positions. It may have been deleted. Refresh the page.");
      if (l.positionId === l.reportsToPositionId) throw new Refused("A position can't report to itself.");
    }
    const lines = input.lines.map((l) => ({ positionId: l.positionId, toPositionId: l.reportsToPositionId, fromPositionId: org.positions.get(l.positionId)!.reportsToPositionId }));
    const data = { title: input.title, reason: input.reason || null, effectiveOn: at(input.effectiveOn) };
    if (before) await tx.orgChangeItem.deleteMany({ where: { changeSetId: before.id } });
    const row = before
      ? await tx.orgChangeSet.update({ where: { id: before.id }, data: { ...data, items: { create: lines } } })
      : await tx.orgChangeSet.create({ data: { ...data, organizationId: actor.organizationId, createdByUserId: actor.userId, items: { create: lines } } });
    await audit(tx, actor, { action: before ? "UPDATE" : "CREATE", entityType: "OrgChangeSet", entityId: row.id, description: `${before ? "Changed" : "Started"} the draft "${row.title}".`, before: before ? { title: before.title, reason: before.reason, effectiveOn: iso(before.effectiveOn), lines: plannedLinesOf(before) } : undefined, after: { ...input, id: undefined, seen: undefined } });
    return { id: row.id, seen: row.updatedAt.toISOString(), lines: lines.map((l) => ({ positionId: l.positionId, reportsToPositionId: l.toPositionId, from: l.fromPositionId })) };
  });
  return saved.ok ? { ok: true, ...saved.value, message: "Draft saved. Nothing has changed yet." } : saved;
}

/** Put positions into a draft, from the chart, the position panel or the assignments table. */
export async function addToChangeSet(actor: Actor, input: { id: string | null; lines: Line[]; title: string }, today = todayIsoDate()): Promise<Result<Saved>> {
  if (!input.lines.length) return refuse("Choose at least one position.");
  const moved = new Set(input.lines.map((l) => l.positionId));
  const row = input.id ? await prisma.orgChangeSet.findFirst({ where: { id: input.id, organizationId: actor.organizationId }, ...withItems }) : null;
  if (input.id && !row) return refuse(GONE);
  const kept = (row?.items ?? []).filter((i) => !moved.has(i.positionId)).map((i) => ({ positionId: i.positionId, reportsToPositionId: i.toPositionId }));
  const result = await saveChangeSet(actor, {
    id: row?.id ?? null, seen: row?.updatedAt.toISOString() ?? null, title: row?.title ?? input.title, reason: row?.reason ?? "",
    effectiveOn: row && iso(row.effectiveOn) > today ? iso(row.effectiveOn) : today, lines: [...kept, ...input.lines],
  }, today);
  return result.ok ? { ...result, message: `${input.lines.length > 1 ? `${input.lines.length} positions added` : "Added"} to "${row?.title ?? input.title}". Nothing has changed yet.` } : result;
}

/** A fresh draft with the same lines, for one that was declined, cancelled or is someone else's. */
export async function copyChangeSet(actor: Actor, id: string, today = todayIsoDate()): Promise<Result<Saved>> {
  const row = await prisma.orgChangeSet.findFirst({ where: { id, organizationId: actor.organizationId }, ...withItems });
  if (!row) return refuse(GONE);
  const found = new Set((await prisma.position.findMany({ where: { department: { organizationId: actor.organizationId } }, select: { id: true } })).map((p) => p.id));
  const lines = row.items.filter((i) => found.has(i.positionId) && (!i.toPositionId || found.has(i.toPositionId))).map((i) => ({ positionId: i.positionId, reportsToPositionId: i.toPositionId }));
  const result = await saveChangeSet(actor, { id: null, seen: null, title: `${row.title} (copy)`.slice(0, 120), reason: row.reason ?? "", effectiveOn: iso(row.effectiveOn) > today ? iso(row.effectiveOn) : today, lines }, today);
  return result.ok ? { ...result, message: "Copied into a new draft." } : result;
}

/** Everything that must hold before a set is sent or approved. Returns the lines it was checked against. */
async function mustFit(tx: Tx, set: Row, refresh: boolean): Promise<PlannedLine[]> {
  const on = iso(set.effectiveOn);
  const org = await baseline(tx, set.organizationId, on, set.id);
  const lines = plannedLinesOf(set).map((l) => (refresh ? { ...l, from: org.positions.get(l.positionId)?.reportsToPositionId ?? null } : l));
  const same = refresh ? lines.find((l) => org.positions.has(l.positionId) && l.from === l.reportsToPositionId) : null;
  if (same) throw new Refused(`${seatName(org.positions.get(same.positionId))} already reports there. Take it out.`);
  const problems = checkLines(org, lines);
  if (problems.length) throw new Refused(problems.map((p) => p.text).join(" "));
  const taken = await clash(tx, set.organizationId, set);
  if (taken) throw new Refused(taken);
  return lines;
}

async function impactOf(set: Row): Promise<SavedImpact | string> {
  const lines = plannedLinesOf(set);
  const [impact, org] = await Promise.all([previewImpact(set.organizationId, { kind: "LINES", lines, on: iso(set.effectiveOn), changeSetId: set.id }), loadOrgSnapshot(set.organizationId)]);
  return impact.error ?? { changes: impact.changes, people: impact.people, waiting: impact.waiting, lines: describe(org, lines) };
}

const asJson = (v: SavedImpact) => v as unknown as Prisma.InputJsonValue;

/** Send a draft for approval, or schedule it where no second person is asked for. */
export async function submitChangeSet(actor: Actor, input: { id: string; seen: string }, today = todayIsoDate()): Promise<Result> {
  const { organizationId } = actor;
  const draft = await prisma.orgChangeSet.findFirst({ where: { id: input.id, organizationId }, ...withItems });
  if (!draft) return refuse(GONE);
  if (!draft.items.length) return refuse("Add at least one position first.");
  if (iso(draft.effectiveOn) < today) return refuse("The day it takes effect has passed. Choose a later one.");
  const sent = await guarded(organizationId, async (tx) => {
    const row = await own(tx, actor, input.id, input.seen);
    const lines = await mustFit(tx, row, true);
    for (const item of row.items) await tx.orgChangeItem.update({ where: { id: item.id }, data: { fromPositionId: lines.find((l) => l.positionId === item.positionId)!.from } });
    const needsApproval = (await getGovernancePolicy(organizationId, tx)).approveReportingChanges;
    const status = needsApproval ? "SUBMITTED" : "SCHEDULED";
    const after = await tx.orgChangeSet.update({ where: { id: row.id }, data: { status, submittedAt: new Date() }, ...withItems });
    await audit(tx, actor, { action: needsApproval ? "SUBMIT" : "SCHEDULE", entityType: "OrgChangeSet", entityId: row.id, description: `${needsApproval ? "Sent" : "Scheduled"} "${row.title}"${needsApproval ? " for approval" : ` for ${formatDisplayDate(row.effectiveOn)}`}.`, before: { status: "DRAFT" }, after: { status, effectiveOn: iso(row.effectiveOn), lines } });
    return after;
  });
  if (!sent.ok) return sent;
  const set = sent.value;
  const impact = await impactOf(set);
  if (typeof impact !== "string") await prisma.orgChangeSet.updateMany({ where: { id: set.id, status: set.status }, data: { impact: asJson(impact), updatedAt: set.updatedAt } });
  if (set.status === "SUBMITTED") {
    const others = await changeDeciders(organizationId, { createdByUserId: set.createdByUserId, positionIds: set.items.map((i) => i.positionId) });
    await tell(set, others.map((u) => u.id), "A reporting change needs your approval", `"${set.title}", from ${formatDisplayDate(set.effectiveOn)}.`);
    return { ok: true, message: others.length ? "Sent for approval. Nothing changes until someone else approves it." : "Saved. Nobody else can approve it, so check it and approve it yourself." };
  }
  return afterAgreed(set, today, "Scheduled.");
}

async function afterAgreed(set: Row, today: string, word: string): Promise<Result> {
  if (iso(set.effectiveOn) > today) return { ok: true, message: `${word} It takes effect on ${formatDisplayDate(set.effectiveOn)}.` };
  const outcome = await applyChangeSet(set.id, today);
  return outcome === "STOPPED" ? { ok: true, message: `${word} It could not take effect. The reason is shown on it.` } : { ok: true, message: `${word} It is in effect now.` };
}

export async function decideChangeSet(actor: Actor, input: { id: string; approve: boolean; note: string; seen: string }, today = todayIsoDate()): Promise<Result> {
  const { organizationId } = actor;
  if (!input.approve && input.note.length < 5) return refuse("Say why it is declined.");
  const found = await prisma.orgChangeSet.findFirst({ where: { id: input.id, organizationId }, ...withItems });
  if (!found) return refuse(GONE);
  const about = { createdByUserId: found.createdByUserId, positionIds: found.items.map((i) => i.positionId) };
  const others = await changeDeciders(organizationId, about);
  // Only the author and the people being moved are kept from deciding, so anyone else is in `others`.
  const barred = others.some((u) => u.id === actor.userId) ? null : cannotDecideChange({ userId: actor.userId, positionIds: await seatsOfUser(actor.userId) }, about, others.length > 0);
  if (barred) return refuse(barred);
  const alone = actor.userId === found.createdByUserId;
  // Worked out again, so what is kept is what was true when it was approved.
  const impact = input.approve ? await impactOf(found) : null;
  if (typeof impact === "string") return refuse(`${impact} Decline it, and prepare it again if it is still wanted.`);
  const decided = await guarded(organizationId, async (tx) => {
    const row = await tx.orgChangeSet.findUniqueOrThrow({ where: { id: found.id }, ...withItems });
    if (row.status !== "SUBMITTED") throw new Refused("Someone has already decided on this.");
    if (row.updatedAt.toISOString() !== input.seen) throw new Refused(STALE);
    if (input.approve) await mustFit(tx, row, false);
    const status = input.approve ? "SCHEDULED" : "DECLINED";
    const after = await tx.orgChangeSet.update({ where: { id: row.id }, data: { status, decidedByUserId: actor.userId, decidedAt: new Date(), decisionNote: input.note || null, ...(impact ? { impact: asJson(impact) } : {}) }, ...withItems });
    await audit(tx, actor, { action: input.approve ? "APPROVE" : "DECLINE", entityType: "OrgChangeSet", entityId: row.id, description: `${input.approve ? "Approved" : "Declined"} "${row.title}"${alone ? ", which they prepared themselves, because nobody else could" : ""}.`, before: { status: "SUBMITTED" }, after: { status, note: input.note || null, sameAsAuthor: alone } });
    return after;
  });
  if (!decided.ok) return decided;
  if (!alone) await tell(found, [found.createdByUserId], input.approve ? "Your reporting change was approved" : "Your reporting change was declined", `"${found.title}".${input.note ? ` ${input.note}` : ""}`);
  return input.approve ? afterAgreed(decided.value, today, "Approved.") : { ok: true, message: "Declined. Nothing has changed." };
}

export async function seatsOfUser(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { employee: { select: { positionId: true, assignments: { where: { isCurrent: true }, select: { positionId: true } } } } } });
  return [user?.employee?.positionId, ...(user?.employee?.assignments ?? []).map((a) => a.positionId)].filter((id): id is string => Boolean(id));
}

/** Stop one that has not taken effect. A draft needs no reason; anything others have seen does. */
export async function cancelChangeSet(actor: Actor, input: { id: string; reason: string }): Promise<Result> {
  const done = await guarded(actor.organizationId, async (tx) => {
    const row = await tx.orgChangeSet.findFirst({ where: { id: input.id, organizationId: actor.organizationId } });
    if (!row) throw new Refused(GONE);
    if (row.status === "DRAFT" && row.createdByUserId !== actor.userId) throw new Refused("Only the person who prepared this draft can discard it.");
    if (row.status !== "DRAFT" && input.reason.length < 5) throw new Refused("Say why it is cancelled.");
    const { count } = await tx.orgChangeSet.updateMany({ where: { id: row.id, status: { in: ["DRAFT", "SUBMITTED", "SCHEDULED"] } }, data: { status: "CANCELLED", cancelledByUserId: actor.userId, cancelledAt: new Date(), cancelReason: input.reason || null, problem: null } });
    if (count !== 1) throw new Refused("It has already taken effect or been closed.");
    await audit(tx, actor, { action: "CANCEL", entityType: "OrgChangeSet", entityId: row.id, description: `${row.status === "DRAFT" ? "Discarded the draft" : "Cancelled"} "${row.title}". ${input.reason}`.trim(), before: { status: row.status }, after: { status: "CANCELLED" } });
    return row;
  });
  if (!done.ok) return done;
  const row = done.value;
  if (row.status !== "DRAFT") await tell(row, [row.createdByUserId, row.decidedByUserId].filter((id) => id !== actor.userId), "A reporting change was cancelled", `"${row.title}". ${input.reason}`);
  return { ok: true, message: row.status === "DRAFT" ? "Draft discarded." : "Cancelled. Nothing has changed." };
}

/** Put one agreed set into effect: every line or none. Safe to call twice; only the first does anything. */
export async function applyChangeSet(id: string, today = todayIsoDate()): Promise<"APPLIED" | "STOPPED" | "NOTHING"> {
  const first = await prisma.orgChangeSet.findUnique({ where: { id }, select: { organizationId: true } });
  if (!first) return "NOTHING";
  const { organizationId } = first;
  const applied = await guarded(organizationId, async (tx) => {
    const row = await tx.orgChangeSet.findUniqueOrThrow({ where: { id }, ...withItems });
    if (row.status !== "SCHEDULED" || iso(row.effectiveOn) > today) return null;
    // Judged on the lines in force now, not on what was planned.
    const org = await loadOrgSnapshot(organizationId, { db: tx });
    const lines = plannedLinesOf(row);
    const problems = checkLines(org, lines);
    if (problems.length) throw new Refused(problems.map((p) => p.text).join(" "));
    await tx.$executeRaw`SELECT set_config('app.org_change_set', ${id}, true)`;
    for (const l of lines) {
      const now = org.positions.get(l.positionId)!.reportsToPositionId;
      if (now === l.reportsToPositionId) continue;
      const { count } = await tx.position.updateMany({ where: { id: l.positionId, reportsToPositionId: now, department: { organizationId } }, data: { reportsToPositionId: l.reportsToPositionId } });
      if (count !== 1) throw new Refused("One of these positions was being changed at the same moment.");
    }
    await tx.orgChangeSet.update({ where: { id }, data: { status: "APPLIED", appliedAt: new Date(), problem: null } });
    await recordAuditEvent(tx, { userId: null, organizationId, moduleKey: "governance", action: "APPLY", entityType: "OrgChangeSet", entityId: id, description: `"${row.title}" took effect: ${lines.length} ${lines.length === 1 ? "position" : "positions"}.`, oldValues: { lines: lines.map((l) => ({ positionId: l.positionId, reportsToPositionId: org.positions.get(l.positionId)!.reportsToPositionId })) }, newValues: { lines: lines.map((l) => ({ positionId: l.positionId, reportsToPositionId: l.reportsToPositionId })) } });
    return row;
  });
  if (!applied.ok) {
    // Two runs at once: only the one that writes the reason tells anyone.
    const { count } = await prisma.orgChangeSet.updateMany({ where: { id, status: "SCHEDULED", OR: [{ problem: null }, { problem: { not: applied.message } }] }, data: { problem: applied.message } });
    if (count) {
      const row = await prisma.orgChangeSet.findUniqueOrThrow({ where: { id } });
      await tell(row, [row.createdByUserId, row.decidedByUserId], "A reporting change could not take effect", `"${row.title}". ${applied.message}`, NotificationSeverity.WARNING);
    }
    return "STOPPED";
  }
  if (!applied.value) return "NOTHING";
  const row = applied.value;
  try {
    await recheckOpenWorkflows({ organizationId, reason: "The reporting lines changed." });
    await refreshLeaveCover();
  } catch (error) {
    // The lines are saved. The scheduled check picks the requests up.
    console.error("[reporting change] open requests were not checked again:", error);
  }
  if (row.submittedAt && iso(row.submittedAt) < today) await tell(row, [row.createdByUserId, row.decidedByUserId], "A reporting change is in effect", `"${row.title}".`);
  return "APPLIED";
}

/** For the scheduler, in the order of their days. One that can't take effect says why and is tried again. */
export async function applyDueChangeSets(today = todayIsoDate()): Promise<{ due: number; applied: number; stopped: number; failed: number }> {
  const due = await prisma.orgChangeSet.findMany({ where: { status: "SCHEDULED", effectiveOn: { lte: at(today) } }, orderBy: [{ effectiveOn: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const result = { due: due.length, applied: 0, stopped: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const outcome = await applyChangeSet(id, today);
      if (outcome === "APPLIED") result.applied += 1;
      if (outcome === "STOPPED") result.stopped += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`[reporting change] ${id} could not take effect:`, error);
    }
  }
  return result;
}
