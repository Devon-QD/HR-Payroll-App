/**
 * Publishing onboarding and exit templates. A case copies its tasks when it
 * opens, so publishing never changes a case that is already under way. Every
 * version is kept.
 */
import { randomUUID } from "node:crypto";

import { EmploymentType, type LifecycleTaskCode, type OffboardingCaseReason, type OnboardingCaseType, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { FALLBACK_OFFBOARDING_TASKS, FALLBACK_ONBOARDING_TASKS } from "@/src/modules/hr/lib/lifecycle-templates";
import { CODE_REQUIREMENTS, isMilestone, validateTemplate, type DueAnchor, type OwnerKind, type TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { parseCondition, type ConditionList } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import { ensureDefaultLifecycleTemplates } from "@/src/modules/hr/services/employee-lifecycle-templates";
import { ownerProblem, type LifecycleActor } from "@/src/modules/hr/services/lifecycle-tasks";

export const BUILT_IN_STEPS: Record<LifecycleKind, { code: string; label: string }[]> = {
  onboarding: FALLBACK_ONBOARDING_TASKS.map((t) => ({ code: t.code!, label: t.label })),
  offboarding: FALLBACK_OFFBOARDING_TASKS.map((t) => ({ code: t.code!, label: t.label })),
};
export const CASE_TYPES = ["NEW_HIRE", "REHIRE", "CONTRACTOR", "CONTINUING"] as const;
export const EXIT_REASONS = ["RESIGNATION", "RETIREMENT", "END_OF_CONTRACT", "TERMINATION", "REDUNDANCY", "TRANSFER", "OTHER"] as const;

const dbKind = (kind: LifecycleKind) => (kind === "onboarding" ? "ONBOARDING" : "OFFBOARDING") as "ONBOARDING" | "OFFBOARDING";

export type TemplateView = {
  id: string;
  kind: LifecycleKind;
  name: string;
  version: number;
  isDefault: boolean;
  /** Case type or exit reason it is used for. */
  match: string | null;
  tasks: TemplateTaskInput[];
};

type TaskRow = Prisma.EmployeeLifecycleTemplateTaskGetPayload<object>;
const toInput = (kind: LifecycleKind, t: TaskRow): TemplateTaskInput => ({
  taskKey: t.taskKey ?? t.code ?? t.id,
  code: t.code,
  label: t.label,
  instructions: t.instructions,
  mandatory: t.mandatory,
  neededBy: isMilestone(kind, t) ? "MILESTONE" : "COMPLETION",
  ownerKind: t.ownerKind as OwnerKind | null,
  ownerId: t.ownerId,
  requirementKeys: t.requirementKeys.length ? t.requirementKeys : ((t.code && CODE_REQUIREMENTS[t.code]) || []),
  dependsOn: t.dependsOn,
  needsCheck: t.needsCheck,
  waivable: t.waivable,
  dueAnchor: t.dueAnchor as DueAnchor | null,
  dueOffsetDays: t.dueOffsetDays,
  onlyWhen: parseCondition(t.onlyWhen),
});

const include = { tasks: { orderBy: { sortOrder: "asc" } } } as const;
const toView = (row: Prisma.EmployeeLifecycleTemplateGetPayload<{ include: typeof include }>): TemplateView => {
  const kind = row.kind === "ONBOARDING" ? "onboarding" : "offboarding";
  return { id: row.id, kind, name: row.name, version: row.version, isDefault: row.isDefault, match: row.matchCaseType ?? row.matchReasonCode, tasks: row.tasks.map((t) => toInput(kind, t)) };
};

export async function listTemplates(organizationId: string): Promise<TemplateView[]> {
  if ((await prisma.employeeLifecycleTemplate.count({ where: { organizationId } })) === 0) {
    // Two people may open the page first at the same moment.
    await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "lifecycle-templates", organizationId);
      await ensureDefaultLifecycleTemplates(organizationId, tx);
    });
  }
  const rows = await prisma.employeeLifecycleTemplate.findMany({ where: { organizationId, isActive: true }, include, orderBy: [{ kind: "asc" }, { isDefault: "desc" }, { name: "asc" }] });
  return rows.map(toView);
}

export async function getTemplate(organizationId: string, id: string): Promise<TemplateView | null> {
  const row = await prisma.employeeLifecycleTemplate.findFirst({ where: { id, organizationId, isActive: true }, include });
  return row && toView(row);
}

export type TemplateVersionRow = { version: number; name: string; publishedAt: string; byUserId: string | null; taskLabels: string[] };

/** Earlier versions, newest first. A template never published here has none. */
export async function listTemplateVersions(organizationId: string, templateId: string): Promise<TemplateVersionRow[]> {
  const rows = await prisma.employeeLifecycleTemplateVersion.findMany({ where: { templateId, template: { organizationId } }, orderBy: { version: "desc" }, take: 50 });
  return rows.map((r) => ({
    version: r.version, name: r.name, publishedAt: r.publishedAt.toISOString(), byUserId: r.publishedByUserId,
    taskLabels: (Array.isArray(r.tasks) ? r.tasks : []).flatMap((t) => (t && typeof t === "object" && "label" in t && typeof t.label === "string" ? [t.label] : [])),
  }));
}

export type SaveTemplateInput = Omit<TemplateView, "id" | "version"> & { id: string | null; expectedVersion: number };
export type SaveTemplateResult = { ok: true; message: string; id: string } | { ok: false; message: string };
const refuse = (message: string): SaveTemplateResult => ({ ok: false, message });

export async function publishTemplate(actor: LifecycleActor, input: SaveTemplateInput): Promise<SaveTemplateResult> {
  const { kind } = input;
  const allowed = new Set(BUILT_IN_STEPS[kind].map((s) => s.code));
  if (input.tasks.some((t) => t.code && (!allowed.has(t.code) || t.taskKey !== t.code))) return refuse("One of the built-in steps can't be used here.");
  const problems = validateTemplate(kind, input.name, input.tasks);
  if (problems.length) return refuse([...new Set(problems)].slice(0, 4).join(" "));
  const matches: readonly string[] = kind === "onboarding" ? CASE_TYPES : EXIT_REASONS;
  if (input.match && !matches.includes(input.match)) return refuse("Choose when this template is used.");
  const match = {
    matchCaseType: kind === "onboarding" ? (input.match as OnboardingCaseType | null) : null,
    matchReasonCode: kind === "offboarding" ? (input.match as OffboardingCaseReason | null) : null,
  };
  const { organizationId } = actor;

  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "lifecycle-templates", organizationId);
    // Or an organisation's first own template would leave it without standard ones.
    await ensureDefaultLifecycleTemplates(organizationId, tx);
    const current = input.id ? await tx.employeeLifecycleTemplate.findFirst({ where: { id: input.id, organizationId, isActive: true }, include }) : null;
    if (input.id && (!current || current.kind !== dbKind(kind))) return refuse("We couldn't find this template. It may have been deleted — refresh the page.");
    if (current && current.version !== input.expectedVersion) return refuse("Someone else published this template after you opened it. Reload to see their changes, then make yours again.");
    if (current?.isDefault && !input.isDefault) return refuse("Choose another template as the standard one first.");
    const owner = (await ownerProblem(tx, organizationId, input.tasks)) ?? (await conditionProblem(tx, organizationId, input.tasks));
    if (owner) return refuse(owner);
    if (input.match) {
      const other = await tx.employeeLifecycleTemplate.findFirst({ where: { organizationId, kind: dbKind(kind), isActive: true, ...match, ...(current ? { id: { not: current.id } } : {}) }, select: { name: true } });
      if (other) return refuse(`"${other.name}" is already used for that.`);
    }

    const name = input.name.trim();
    const version = current ? current.version + 1 : 1;
    const base = { name, version, isDefault: input.isDefault, ...match };
    if (current) {
      // A version made before versions were kept is written down first.
      await tx.employeeLifecycleTemplateVersion.createMany({
        data: [{ templateId: current.id, version: current.version, name: current.name, tasks: toView(current).tasks as unknown as Prisma.InputJsonValue, publishedAt: current.updatedAt }],
        skipDuplicates: true,
      });
      await tx.employeeLifecycleTemplateTask.deleteMany({ where: { templateId: current.id } });
    }
    const saved = current
      ? await tx.employeeLifecycleTemplate.update({ where: { id: current.id }, data: base, select: { id: true } })
      : await tx.employeeLifecycleTemplate.create({ data: { ...base, organizationId, kind: dbKind(kind), code: `OWN_${randomUUID().slice(0, 8).toUpperCase()}` }, select: { id: true } });
    const tasks = input.tasks.map((t) => ({ ...t, label: t.label.trim(), instructions: t.instructions?.trim() || null }));
    await tx.employeeLifecycleTemplateTask.createMany({ data: tasks.map((t, i) => ({ ...t, onlyWhen: t.onlyWhen ?? undefined, code: t.code as LifecycleTaskCode | null, templateId: saved.id, sortOrder: (i + 1) * 10 })) });
    await tx.employeeLifecycleTemplateVersion.create({ data: { templateId: saved.id, version, name, tasks: tasks as unknown as Prisma.InputJsonValue, publishedByUserId: actor.userId } });
    if (input.isDefault) {
      await tx.employeeLifecycleTemplate.updateMany({ where: { organizationId, kind: dbKind(kind), isDefault: true, id: { not: saved.id } }, data: { isDefault: false } });
    }
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId, moduleKey: "hr", action: current ? "UPDATE" : "CREATE", entityType: "EmployeeLifecycleTemplate", entityId: saved.id,
      description: `Published "${name}" version ${version}.`, oldValues: current ? { version: current.version, name: current.name, tasks: current.tasks.length } : null, newValues: { version, name, tasks: tasks.length }, ...actor.audit,
    });
    return { ok: true, id: saved.id, message: `Published as version ${version}. Cases already open keep the tasks they have.` };
  });
}

/** A condition may only name things this organisation has. */
async function conditionProblem(tx: Prisma.TransactionClient, organizationId: string, tasks: TemplateTaskInput[]): Promise<string | null> {
  const conditions = tasks.flatMap((t) => parseCondition(t.onlyWhen) ?? []);
  const ids = (list: ConditionList) => [...new Set(conditions.flatMap((c) => c[list]))];
  const [departments, positions, locations, types] = [ids("departmentIds"), ids("positionIds"), ids("locationIds"), ids("employmentTypes")];
  if (types.some((t) => !(t in EmploymentType))) return "Choose the employment types again.";
  const [d, p, l] = await Promise.all([
    departments.length ? tx.department.count({ where: { id: { in: departments }, organizationId } }) : 0,
    positions.length ? tx.position.count({ where: { id: { in: positions }, department: { organizationId } } }) : 0,
    locations.length ? tx.location.count({ where: { id: { in: locations }, organizationId } }) : 0,
  ]);
  return d !== departments.length || p !== positions.length || l !== locations.length ? "A task is for a department, position or location that is no longer there. Choose who it is for again." : null;
}

/** Stop offering a template. Its versions and the cases made from it stay. */
export async function retireTemplate(actor: LifecycleActor, id: string): Promise<SaveTemplateResult> {
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "lifecycle-templates", actor.organizationId);
    const row = await tx.employeeLifecycleTemplate.findFirst({ where: { id, organizationId: actor.organizationId, isActive: true } });
    if (!row) return refuse("We couldn't find this template. It may have been deleted — refresh the page.");
    if (row.isDefault) return refuse("This is the standard template. Choose another as the standard one first.");
    await tx.employeeLifecycleTemplate.update({ where: { id }, data: { isActive: false, matchCaseType: null, matchReasonCode: null } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "RETIRE", entityType: "EmployeeLifecycleTemplate", entityId: id,
      description: `Stopped using the template "${row.name}".`, oldValues: { matchCaseType: row.matchCaseType, matchReasonCode: row.matchReasonCode }, ...actor.audit,
    });
    return { ok: true, id, message: "No longer offered. Cases made from it are not changed." };
  });
}
