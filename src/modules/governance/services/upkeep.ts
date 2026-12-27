import { prisma } from "@/lib/prisma";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { dayFrom, dayNumber, type Stage, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { preferenceFor, shouldWarn, type NoticeSettings } from "@/src/modules/governance/lib/notices";
import { getNoticeSettings } from "@/src/modules/governance/services/notices";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { deliverOutbox, enqueue, type OutboxMessage } from "@/src/modules/governance/services/outbox";
import { workflowSubject, type SubjectInfo } from "@/src/modules/governance/services/subjects";
import { activateScheduledTemplates } from "@/src/modules/governance/services/templates";

type Nudge = "REMINDER" | "DUE";

/**
 * Reminders and deadline warnings for stages that ask for them. Several for
 * one person at the same time go out as one notice.
 */
export async function remindOfficers(now = new Date()): Promise<{ reminded: number; warned: number }> {
  const tasks = await prisma.workflowTask.findMany({ where: { status: "PENDING", instance: { engineVersion: 2, status: { in: ["ACTIVE", "HELD"] } } }, include: { instance: { include: { definition: { select: { graph: true } } } } }, orderBy: { activatedAt: "asc" } });
  const settings = new Map<string, NoticeSettings>();
  for (const id of new Set(tasks.map((t) => t.instance.organizationId))) settings.set(id, await getNoticeSettings(id));
  const groups = new Map<string, { task: (typeof tasks)[number]; stage: Stage; what: Nudge }[]>();
  for (const task of tasks) {
    const stage = (task.instance.definition.graph as unknown as WorkflowGraph | null)?.stages.find((s) => s.key === task.stageKey);
    if (!stage) continue;
    const { warnHours, maxReminders } = settings.get(task.instance.organizationId)!;
    const since = task.remindedAt ?? task.activatedAt;
    const reminder = stage.reminderAfterHours && since && now.getTime() - since.getTime() >= stage.reminderAfterHours * 3_600_000 && (maxReminders == null || task.reminderCount < maxReminders);
    const what: Nudge | null = shouldWarn(task, warnHours, now) ? "DUE" : reminder ? "REMINDER" : null;
    if (!what) continue;
    const kind = preferenceFor("TASK_REMINDER", task.instance.subjectType) ?? "";
    const key = [task.instance.organizationId, what, kind, task.assigneeUserId ?? `task ${task.id}`].join("|");
    groups.set(key, [...(groups.get(key) ?? []), { task, stage, what }]);
  }
  const result = { reminded: 0, warned: 0 };
  for (const group of groups.values()) {
    await prisma.$transaction(async (tx) => {
      const lines: { task: (typeof tasks)[number]; stage: Stage; info: SubjectInfo; text: string }[] = [];
      for (const { task, stage, what } of group) {
        // A warning goes once for each piece of work; its event records that it did.
        if (what === "DUE" && (await tx.workflowEvent.findFirst({ where: { instanceId: task.instanceId, taskId: task.id, eventType: "DUE_SOON" }, select: { id: true } }))) continue;
        const claimed = await tx.workflowTask.updateMany({ where: { id: task.id, status: "PENDING", reminderCount: task.reminderCount, remindedAt: task.remindedAt }, data: { remindedAt: now, ...(what === "REMINDER" ? { reminderCount: { increment: 1 } } : {}) } });
        const info = claimed.count === 1 ? await workflowSubject(task.instance.subjectType).load(tx, task.instance.subjectId) : null;
        if (!info) continue;
        if (what === "DUE") await tx.workflowEvent.create({ data: { instanceId: task.instanceId, taskId: task.id, eventType: "DUE_SOON" } });
        const until = what === "DUE" ? `, by ${formatDisplayDateTime(task.dueAt!)}` : "";
        lines.push({ task, stage, info, text: `${info.employeeName}, ${info.label}, ${info.detail}, is waiting for you at "${stage.name}"${until}.` });
      }
      const first = lines[0];
      if (!first) return;
      const due = group[0]!.what === "DUE", { task, info } = first;
      const own = info.employeeUserId === task.assigneeUserId;
      const base = {
        eventKey: due ? `task:${task.id}:due` : `task:${task.id}:reminder:${task.reminderCount + 1}`, topic: due ? ("TASK_DUE" as const) : ("TASK_REMINDER" as const),
        severity: due ? ("WARNING" as const) : undefined, moduleKey: info.moduleKey, userIds: task.assigneeUserId ? [task.assigneeUserId] : [], capabilityCode: task.assigneeUserId ? null : task.capabilityCode,
        excludeUserIds: info.employeeUserId && !own ? [info.employeeUserId] : [],
      };
      await enqueue(tx, task.instance.organizationId, [lines.length === 1
        ? { ...base, title: `${due ? "Due soon" : "Still waiting"}: ${info.label}`, message: first.text, actionUrl: info.actionUrl, relatedType: task.instance.subjectType, relatedId: task.instance.subjectId }
        : { ...base, title: due ? `${lines.length} requests are due soon` : `${lines.length} requests are still waiting for you`, message: `${lines.slice(0, 5).map((l) => l.text).join(" ")}${lines.length > 5 ? ` And ${lines.length - 5} more.` : ""}`, actionUrl: "/inbox", relatedType: "WorkflowReminder", relatedId: task.id, preference: preferenceFor(base.topic, task.instance.subjectType), excludeUserIds: [] }]);
      if (due) result.warned += lines.length; else result.reminded += lines.length;
    });
  }
  return result;
}

const LAST_DAYS = 3;
/** Temporary signing authority that starts today, or is about to end. Each is said once. */
export async function tellAboutCover(now = new Date()): Promise<{ told: number }> {
  const today = dayFrom(dayNumber(now)), soon = dayFrom(dayNumber(now) + LAST_DAYS);
  const rows = await prisma.workflowDelegation.findMany({ where: { kind: "DELEGATION", revokedAt: null, reference: { not: null }, OR: [{ startsOn: today }, { endsOn: { gte: today, lte: soon } }] } });
  let told = 0;
  for (const row of rows) {
    const from = await prisma.user.findUnique({ where: { id: row.fromUserId }, select: { firstName: true, lastName: true } });
    const name = from ? `${from.firstName} ${from.lastName}` : "another officer";
    const starts = dayNumber(row.startsOn), ends = row.endsOn ? dayNumber(row.endsOn) : null;
    const base = { topic: "COVERAGE_CHANGED" as const, actionUrl: "/governance/authority", relatedType: "TemporaryAuthority", relatedId: row.id, userIds: [row.toUserId] };
    const messages: OutboxMessage[] = [
      // Arranged the same day: they were just told.
      ...(starts === dayNumber(now) && dayNumber(row.createdAt) < starts ? [{ ...base, eventKey: `cover:${row.id}:starts:${starts}`, title: `You sign for ${name} from today`, message: `${row.reference}${row.endsOn ? `, until ${formatDisplayDate(row.endsOn)}` : ""}. This is signing authority only.` }] : []),
      ...(ends != null && ends - dayNumber(now) <= LAST_DAYS && ends - starts > LAST_DAYS ? [{ ...base, eventKey: `cover:${row.id}:ends:${ends}`, title: `Your authority to sign for ${name} is ending`, message: `${row.reference} ends on ${formatDisplayDate(row.endsOn!)}. After that, requests go to the usual officer.` }] : []),
    ];
    if (!messages.length) continue;
    const before = await prisma.governanceOutbox.count({ where: { eventKey: { in: messages.map((m) => m.eventKey) } } });
    if (before === messages.length) continue;
    await prisma.$transaction((tx) => enqueue(tx, row.organizationId, messages));
    told += messages.length - before;
  }
  return { told };
}

export async function runGovernanceUpkeep(now = new Date()) {
  const templates = await activateScheduledTemplates(now);
  const requests = await recheckOpenWorkflows({ now });
  const cover = await refreshLeaveCover(now);
  const reminders = await remindOfficers(now);
  const authority = await tellAboutCover(now);
  const messages = await deliverOutbox({ now });
  return { templates, requests, cover, reminders, authority, messages };
}

export async function isGovernanceLive(organizationId: string): Promise<boolean> {
  return (await getWorkflowEngineSettings(organizationId)).leaveMode === "GOVERNANCE";
}

/**
 * People, positions or reporting lines changed outside the governance actions.
 * Waiting requests are checked at once. The change itself is already saved, so
 * a problem here is logged and left for the scheduled check.
 */
export async function recheckAfterStructureChange(organizationId: string | null | undefined): Promise<void> {
  if (!organizationId) return;
  try {
    await recheckOpenWorkflows({ organizationId, reason: "The organisation structure changed." });
    await refreshLeaveCover();
  } catch (error) {
    console.error("[governance] check after a structure change failed:", error);
  }
}
