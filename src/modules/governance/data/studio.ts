import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { listRules } from "@/src/modules/governance/data/authority-view";
import { isoDay } from "@/src/modules/governance/data/workspace";
import { CONDITION_FIELDS } from "@/src/modules/governance/lib/contexts";
import type { WorkflowGraph } from "@/src/modules/governance/lib/model";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { templateKey } from "@/src/modules/governance/services/templates";

export async function listTemplates(organizationId: string) {
  const [templates, versions, rules, open] = await Promise.all([
    prisma.workflowTemplate.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: { startsWith: "template:" }, status: { in: ["DRAFT", "ACTIVE", "SCHEDULED"] } }, select: { processKey: true, version: true, status: true, config: true, effectiveFrom: true } }),
    listRules(organizationId, "WORKFLOW"),
    prisma.workflowInstance.groupBy({ by: ["definitionId"], where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] } }, _count: true }),
  ]);
  const definitions = await prisma.workflowDefinition.findMany({ where: { id: { in: open.map((o) => o.definitionId) } }, select: { id: true, sourceKey: true } });
  return templates.map((t) => {
    const mine = versions.filter((v) => v.processKey === templateKey(t.id));
    const live = mine.find((v) => v.status === "ACTIVE");
    const shown = (live ?? mine[0])?.config as unknown as WorkflowGraph | undefined;
    return {
      id: t.id, name: t.name, description: t.description, published: t.definitionId != null || mine.some((v) => v.status === "SCHEDULED"), liveVersion: live?.version ?? null, hasDraft: mine.some((v) => v.status === "DRAFT"), scheduled: isoDay(mine.find((v) => v.status === "SCHEDULED")?.effectiveFrom),
      stages: shown?.stages.map((s) => s.name) ?? [], uses: rules.filter((r) => r.templateId === t.id).map((r) => `${r.context}: ${r.scope}`),
      open: open.filter((o) => definitions.find((d) => d.id === o.definitionId)?.sourceKey === t.id).reduce((n, o) => n + o._count, 0),
    };
  });
}
export type TemplateRow = Awaited<ReturnType<typeof listTemplates>>[number];

export async function loadStudio(organizationId: string, templateId: string) {
  const template = await prisma.workflowTemplate.findFirst({ where: { id: templateId, organizationId, isActive: true } });
  if (!template) return null;
  const definitions = await prisma.workflowDefinition.findMany({ where: { organizationId, sourceType: "TEMPLATE", sourceKey: templateId }, select: { id: true } });
  const [versions, org, rules, templates, permissions, inUse, open] = await Promise.all([
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: templateKey(templateId) }, orderBy: { version: "desc" } }),
    loadOrgSnapshot(organizationId),
    listRules(organizationId, "WORKFLOW"),
    prisma.workflowTemplate.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.permission.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { code: true, name: true } }),
    isGovernanceLive(organizationId),
    prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, definitionId: { in: definitions.map((d) => d.id) } } }),
  ]);
  // Published, but leave has not been switched to these workflows yet.
  const liveName = inUse ? ("Live" as const) : ("Published" as const);
  const draft = versions.find((v) => v.status === "DRAFT");
  const live = versions.find((v) => v.status === "ACTIVE");
  const base = draft ?? versions.find((v) => v.status === "SCHEDULED") ?? live ?? versions[0];
  const user = (id: string | null) => org.users.get(id ?? "")?.name ?? null;
  const seat = (id: string | null) => { const p = org.positions.get(id ?? ""); return p ? `${p.title}${p.code ? ` · ${p.code}` : ""}` : null; };
  return {
    template: { id: template.id, name: template.name, description: template.description, family: template.family },
    /** What the Edit and Delete menu needs. */
    row: { id: template.id, name: template.name, description: template.description, published: template.definitionId != null || versions.some((v) => v.status === "SCHEDULED"), uses: rules.filter((r) => r.templateId === templateId).map((r) => `${r.context}: ${r.scope}`), open },
    graph: (base?.config ?? { version: 1, stages: [], transitions: [{ from: "start", to: "end", condition: null, otherwise: false }] }) as unknown as WorkflowGraph,
    liveName,
    draftUpdatedAt: draft?.updatedAt.toISOString() ?? null,
    status: draft ? ("Draft" as const) : versions.some((v) => v.status === "SCHEDULED") ? ("Scheduled" as const) : live ? liveName : ("Draft" as const),
    versions: versions.map((v) => ({ id: v.id, version: v.version, status: v.status, note: v.changeNote, by: user(v.createdByUserId), at: v.createdAt.toISOString(), publishedBy: user(v.activatedByUserId), publishedAt: v.activatedAt?.toISOString() ?? null, from: isoDay(v.effectiveFrom), stages: (v.config as unknown as WorkflowGraph).stages?.map((s) => s.name) ?? [] })),
    rules: rules.filter((r) => r.templateId === templateId),
    templates,
    employees: [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).map((e) => ({ id: e.id, name: e.name, position: seat(e.positionId) })).sort((a, b) => a.name.localeCompare(b.name)),
    options: {
      positions: [...org.positions.values()].filter((p) => p.isActive).map((p) => ({ id: p.id, name: seat(p.id)! })).sort((a, b) => a.name.localeCompare(b.name)),
      users: [...org.users.values()].filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name)),
      groups: [...org.groups.values()].filter((g) => g.isActive).map((g) => ({ id: g.id, name: g.name })),
      departments: [...org.departments.values()].map((d) => ({ id: d.id, name: d.name })), locations: [...org.locations.values()].map((l) => ({ id: l.id, name: l.name })),
      permissions: permissions.map((p) => ({ id: p.code, name: p.name })),
      contexts: [...org.contexts.values()].filter((c) => c.code !== "conflict_of_interest").map((c) => ({ code: c.code, name: c.name })),
      fields: CONDITION_FIELDS, fallback: org.policy.fallback,
    },
    covers: org.coverages.filter((c) => c.kind === "DELEGATION" && (!c.endsOn || c.endsOn >= new Date(Date.now() - 86_400_000))).map((c) => ({ id: c.id, reference: c.reference, officerUserId: c.fromUserId, officer: user(c.fromUserId), substituteUserId: c.toUserId, substitute: user(c.toUserId), from: isoDay(c.startsOn)!, to: isoDay(c.endsOn) })),
  };
}
export type StudioData = NonNullable<Awaited<ReturnType<typeof loadStudio>>>;
