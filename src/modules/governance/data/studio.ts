import { prisma } from "@/lib/prisma";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { listRules } from "@/src/modules/governance/data/authority-view";
import { isoDay } from "@/src/modules/governance/data/workspace";
import { fieldsFor } from "@/src/modules/governance/lib/contexts";
import { filedUnder, kindRows, shownVersion } from "@/src/modules/governance/lib/library";
import type { OrgSnapshot, WorkflowGraph } from "@/src/modules/governance/lib/model";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { templateKey } from "@/src/modules/governance/services/templates";
import type { PublishImpact } from "@/src/modules/governance/services/impact";
import { cannotCheck, workflowCheckers } from "@/src/modules/governance/services/workflow-review";
import { formatDisplayDateTime } from "@/src/lib/format";
import { didSteps } from "@/src/lib/who-did-what";

/** Every workflow with where it is filed and who uses it, and what each kind of request uses. */
export async function loadLibrary(organizationId: string, loaded?: OrgSnapshot) {
  const org = loaded ?? (await loadOrgSnapshot(organizationId));
  const [templates, versions, rules, open] = await Promise.all([
    prisma.workflowTemplate.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" } }),
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: { startsWith: "template:" }, status: { in: ["DRAFT", "SUBMITTED", "ACTIVE", "SCHEDULED"] } }, select: { processKey: true, version: true, status: true, config: true, effectiveFrom: true }, orderBy: { version: "desc" } }),
    listRules(organizationId, "WORKFLOW", org),
    prisma.workflowInstance.groupBy({ by: ["definitionId"], where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] } }, _count: true }),
  ]);
  const definitions = await prisma.workflowDefinition.findMany({ where: { id: { in: open.map((o) => o.definitionId) } }, select: { id: true, sourceKey: true } });
  const rows = templates.map((t) => {
    const mine = versions.filter((v) => v.processKey === templateKey(t.id));
    const live = mine.find((v) => v.status === "ACTIVE");
    const shown = (live ?? shownVersion(mine))?.config as unknown as WorkflowGraph | undefined;
    const own = rules.filter((r) => r.templateId === t.id);
    return {
      id: t.id, name: t.name, description: t.description, published: t.definitionId != null || mine.some((v) => v.status === "SCHEDULED"), liveVersion: live?.version ?? null, hasDraft: mine.some((v) => v.status === "DRAFT"), submitted: mine.some((v) => v.status === "SUBMITTED"), scheduled: isoDay(mine.find((v) => v.status === "SCHEDULED")?.effectiveFrom),
      family: t.family, categories: filedUnder(org.contexts, t.family, own.map((r) => r.contextCode)),
      archived: t.archivedAt ? `Archived by ${org.users.get(t.archivedByUserId ?? "")?.name ?? "a former user"}, ${formatDisplayDateTime(t.archivedAt.toISOString())}` : null,
      stages: shown?.stages.map((s) => s.name) ?? [], uses: own.map((r) => `${r.context}: ${r.scope}`),
      open: open.filter((o) => definitions.find((d) => d.id === o.definitionId)?.sourceKey === t.id).reduce((n, o) => n + o._count, 0),
    };
  });
  return { workflows: rows, kinds: kindRows(org, new Date()), rules };
}
export type Library = Omit<Awaited<ReturnType<typeof loadLibrary>>, "rules">;
export type TemplateRow = Library["workflows"][number];

export async function loadStudio(organizationId: string, templateId: string, viewer: { userId: string; canPublish: boolean }) {
  const template = await prisma.workflowTemplate.findFirst({ where: { id: templateId, organizationId, isActive: true } });
  if (!template) return null;
  const org = await loadOrgSnapshot(organizationId);
  const [versions, { rules, ...library }, permissions, inUse, policy] = await Promise.all([
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: templateKey(templateId) }, orderBy: { version: "desc" } }),
    loadLibrary(organizationId, org),
    prisma.permission.findMany({ where: { isActive: true }, orderBy: { code: "asc" }, select: { code: true, name: true } }),
    isGovernanceLive(organizationId),
    getGovernancePolicy(organizationId),
  ]);
  // Published, but leave has not been switched to these workflows yet.
  const liveName = inUse ? ("Live" as const) : ("Published" as const);
  const draft = versions.find((v) => v.status === "DRAFT");
  const live = versions.find((v) => v.status === "ACTIVE");
  const submitted = versions.find((v) => v.status === "SUBMITTED");
  const base = shownVersion(versions);
  const user = (id: string | null) => org.users.get(id ?? "")?.name ?? null;
  const seat = (id: string | null) => { const p = org.positions.get(id ?? ""); return p ? `${p.title}${p.code ? ` · ${p.code}` : ""}` : null; };
  const graph = (base?.config ?? { version: 1, stages: [], transitions: [{ from: "start", to: "end", condition: null, otherwise: false }] }) as unknown as WorkflowGraph;
  const barred = submitted ? cannotCheck(viewer.userId, submitted, (await workflowCheckers(organizationId, submitted)).length > 0) : null;
  const named = JSON.stringify(graph);
  return {
    template: { id: template.id, name: template.name, description: template.description, archived: library.workflows.find((w) => w.id === template.id)?.archived ?? null },
    /** What the Edit and Delete menu needs. */
    row: library.workflows.find((w) => w.id === template.id)!,
    library,
    graph,
    /** The organisation asks for a second person before a workflow is published. */
    needsReview: policy.approveWorkflowChanges,
    submitted: submitted ? {
      id: submitted.id, version: submitted.version, seen: submitted.updatedAt.toISOString(), from: isoDay(submitted.effectiveFrom), note: submitted.changeNote, impact: submitted.impact as unknown as PublishImpact | null,
      did: didSteps(new Map([...org.users.values()].map((u) => [u.id, u.name])), [{ action: "Sent", userId: submitted.submittedByUserId, at: submitted.submittedAt }]),
      canDecide: viewer.canPublish && !barred, barred,
    } : null,
    declined: draft?.reviewedByUserId && draft.reviewNote ? { note: draft.reviewNote, by: user(draft.reviewedByUserId), at: draft.reviewedAt?.toISOString() ?? null } : null,
    liveName,
    draftUpdatedAt: draft?.updatedAt.toISOString() ?? null,
    status: template.archivedAt ? ("Archived" as const) : draft ? ("Draft" as const) : submitted ? ("Being checked" as const) : versions.some((v) => v.status === "SCHEDULED") ? ("Scheduled" as const) : live ? liveName : ("Draft" as const),
    versions: versions.map((v) => ({ id: v.id, version: v.version, status: v.status, note: v.changeNote, by: user(v.createdByUserId), at: v.createdAt.toISOString(), publishedBy: user(v.activatedByUserId), publishedAt: v.activatedAt?.toISOString() ?? null, sentBy: user(v.submittedByUserId), sentAt: v.submittedAt?.toISOString() ?? null, reviewedBy: user(v.reviewedByUserId), reviewedAt: v.reviewedAt?.toISOString() ?? null, reviewNote: v.reviewNote, impact: v.impact as unknown as PublishImpact | null, from: isoDay(v.effectiveFrom), stages: (v.config as unknown as WorkflowGraph).stages?.map((s) => s.name) ?? [] })),
    rules: rules.filter((r) => r.templateId === templateId),
    employees: [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).map((e) => ({ id: e.id, name: e.name, position: seat(e.positionId) })).sort((a, b) => a.name.localeCompare(b.name)),
    options: {
      positions: [...org.positions.values()].filter((p) => p.isActive).map((p) => ({ id: p.id, name: seat(p.id)! })).sort((a, b) => a.name.localeCompare(b.name)),
      users: [...org.users.values()].filter((u) => u.isActive).map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name)),
      groups: [...org.groups.values()].filter((g) => g.isActive).map((g) => ({ id: g.id, name: g.name })),
      profiles: [...org.profiles.values()].filter((p) => !p.isArchived).map((p) => ({ id: p.id, name: p.name })),
      departments: [...org.departments.values()].map((d) => ({ id: d.id, name: d.name })), locations: [...org.locations.values()].map((l) => ({ id: l.id, name: l.name })),
      permissions: permissions.map((p) => ({ id: p.code, name: p.name })),
      contexts: [...org.contexts.values()].filter((c) => c.code !== "conflict_of_interest" && (c.leaveType?.isActive !== false || named.includes(c.code))).map((c) => ({ code: c.code, name: c.name, leaveType: c.leaveType != null })),
      fields: fieldsFor(org), fallback: org.policy.fallback,
    },
    covers: org.coverages.filter((c) => c.kind === "DELEGATION" && (!c.endsOn || c.endsOn >= new Date(Date.now() - 86_400_000))).map((c) => ({ id: c.id, reference: c.reference, officerUserId: c.fromUserId, officer: user(c.fromUserId), substituteUserId: c.toUserId, substitute: user(c.toUserId), from: isoDay(c.startsOn)!, to: isoDay(c.endsOn) })),
  };
}
export type StudioData = NonNullable<Awaited<ReturnType<typeof loadStudio>>>;
