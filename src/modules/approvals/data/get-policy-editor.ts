import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { DEFAULT_PAYROLL_APPROVER, editableProcess, parseConfig, type CheckFacts, type EditableProcess, type PolicyConfig } from "@/src/modules/approvals/lib/editable-policies";
import { loadCheckFacts, readLiveConfig, syncLiveVersion } from "@/src/modules/approvals/services/policy-versions";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export type PolicyVersionRow = {
  id: string;
  version: number;
  status: "DRAFT" | "SCHEDULED" | "ACTIVE" | "SUPERSEDED" | "DISCARDED";
  config: PolicyConfig | null;
  changeNote: string | null;
  effectiveFrom: string | null;
  activatedAt: string | null;
  createdAt: string;
  createdByName: string | null;
  activatedByName: string | null;
};

export type PolicyEditor = {
  process: EditableProcess;
  canEdit: boolean;
  /** Holds the permission that edits this route, even when it is only for older requests now. */
  mayView: boolean;
  /** New leave follows a published workflow instead, so this route is only for older requests. */
  decidedInStudio: boolean;
  live: PolicyConfig;
  draft: PolicyVersionRow | null;
  scheduled: PolicyVersionRow | null;
  versions: PolicyVersionRow[];
  facts: CheckFacts;
  positions: { id: string; title: string; department: string | null; holderName: string | null }[];
  permissions: { code: string; name: string; holders: number }[];
  staff: { id: string; name: string }[];
};

/** Everything the route editor shows for one process. */
export async function getPolicyEditor(processKey: string, capabilities: UserCapabilities): Promise<PolicyEditor | null> {
  const process = editableProcess(processKey);
  const organizationId = await getSessionOrganizationId();
  if (!process || !organizationId) return null;
  const canEdit = process.editPermissions.some((code) => capabilities.permissions.includes(code));
  // Record the route in use as a version the first time (and any change made on an older page).
  if (canEdit) await syncLiveVersion(organizationId, process, capabilities.userId);

  const [live, rows, facts, positions, permissionRows, staff] = await Promise.all([
    readLiveConfig(organizationId, process),
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: process.key }, orderBy: { version: "desc" } }),
    loadCheckFacts(organizationId),
    prisma.position.findMany({
      where: { isActive: true, department: { organizationId } },
      orderBy: { title: "asc" },
      select: {
        id: true,
        title: true,
        department: { select: { name: true } },
        assignments: { where: { isCurrent: true }, select: { employee: { select: { firstName: true, lastName: true } } }, take: 1 },
      },
    }),
    prisma.permission.findMany({ where: { isActive: true }, select: { code: true, name: true }, orderBy: { code: "asc" } }),
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, preferredName: true },
    }),
  ]);

  const userIds = [...new Set(rows.flatMap((r) => [r.createdByUserId, r.activatedByUserId]).filter((v): v is string => Boolean(v)))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { organizationId, id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const name = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  const versions: PolicyVersionRow[] = rows.map((r) => ({
    id: r.id,
    version: r.version,
    // Only Workflow Studio versions are sent to be checked, and they are not read here.
    status: r.status === "SUBMITTED" ? "DRAFT" : r.status,
    config: parseConfig(process, r.config),
    changeNote: r.changeNote,
    effectiveFrom: r.effectiveFrom?.toISOString() ?? null,
    activatedAt: r.activatedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    createdByName: r.createdByUserId ? (name.get(r.createdByUserId) ?? null) : null,
    activatedByName: r.activatedByUserId ? (name.get(r.activatedByUserId) ?? null) : null,
  }));

  const decidedInStudio = process.type === "leave" && (await getWorkflowEngineSettings(organizationId)).leaveMode === "GOVERNANCE";
  return {
    process,
    mayView: canEdit,
    canEdit: canEdit && !decidedInStudio,
    decidedInStudio,
    live,
    draft: versions.find((v) => v.status === "DRAFT") ?? null,
    scheduled: versions.find((v) => v.status === "SCHEDULED") ?? null,
    versions,
    facts,
    positions: positions.map((p) => {
      const e = p.assignments[0]?.employee;
      return { id: p.id, title: p.title, department: p.department?.name ?? null, holderName: e ? `${e.firstName} ${e.lastName}` : null };
    }),
    permissions: permissionRows
      .map((p) => ({ code: p.code, name: p.name, holders: facts.holders[p.code] ?? 0 }))
      // Permissions someone holds, plus the built-in approver permissions (so a default route always shows).
      .filter((p) => p.holders > 0 || p.code === "leave.manage" || Object.values(DEFAULT_PAYROLL_APPROVER).includes(p.code)),
    staff: staff.map((s) => ({ id: s.id, name: `${s.preferredName || s.firstName} ${s.lastName}` })),
  };
}
