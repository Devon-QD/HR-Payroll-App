import { ConfigurationStatus, SettingDataType, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { permissionHolders } from "@/src/modules/approvals/data/permission-holders";
import {
  canonicalConfig,
  checkConfig,
  compareConfigs,
  parseConfig,
  sameConfig,
  type CheckFacts,
  type EditableProcess,
  type AppraisalConfig,
  type ExpenseConfig,
  type PayrollConfig,
  type PolicyConfig,
  DEFAULT_PAYROLL_APPROVER,
  DEFAULT_REQUISITION_CONFIG,
} from "@/src/modules/approvals/lib/editable-policies";
import { CONTRACT_WORKFLOW_SETTING_CODE, parseContractWorkflowSettings } from "@/src/modules/hr/lib/contract-workflow-settings";
import { LEAVE_WORKFLOW_SETTING_CODE, parseLeaveWorkflowSettings } from "@/src/modules/hr/lib/leave-workflow-settings";
import { saveLeaveCategoryPipelines } from "@/src/modules/hr/services/save-leave-category-pipelines";

/** Expense claims route by this setting (default: the person's supervisor). */
export const EXPENSE_WORKFLOW_SETTING_CODE = "expense.workflow";
/** Payroll approval routes are stored per process (default: the built-in approve permission, maker-checker on). */
export const PAYROLL_APPROVAL_SETTING_CODE: Record<string, string> = {
  "payroll:run": "approval_policy.payroll_run",
  "payroll:payment_batch": "approval_policy.payment_batch",
  "payroll:td4": "approval_policy.td4",
};

export function defaultPayrollConfig(processKey: string): PayrollConfig {
  return {
    type: "payroll",
    approver: { assigneeKind: "CAPABILITY", capabilityCode: DEFAULT_PAYROLL_APPROVER[processKey] ?? null, label: "Finance approver" },
    separateFromPreparer: true,
  };
}

/** Performance appraisals route by this setting (default: HR, then the General Manager). */
export const APPRAISAL_WORKFLOW_SETTING_CODE = "appraisal.workflow";
/** Registry requisition approval route (R3b). */
export const REQUISITION_WORKFLOW_SETTING_CODE = "registry.requisition_workflow";

/**
 * The General Manager's seat: the active position titled General Manager,
 * else the seat that reports to the Board (or to nobody) with the most below it.
 */
export async function findGeneralManagerPositionId(organizationId: string): Promise<string | null> {
  const positions = await prisma.position.findMany({
    where: { isActive: true, department: { organizationId } },
    select: { id: true, title: true, chartGroup: true, reportsToPositionId: true, reportsToPosition: { select: { chartGroup: true } }, _count: { select: { directReports: true } } },
  });
  const named = positions.find((p) => /^general manager$/i.test(p.title.trim()));
  if (named) return named.id;
  const top = positions
    .filter((p) => p.chartGroup !== "GOVERNANCE" && (!p.reportsToPositionId || p.reportsToPosition?.chartGroup === "GOVERNANCE"))
    .sort((a, b) => b._count.directReports - a._count.directReports)[0];
  return top?.id ?? null;
}

export async function defaultAppraisalConfig(organizationId: string): Promise<AppraisalConfig> {
  const gm = await findGeneralManagerPositionId(organizationId);
  return {
    type: "appraisal",
    hrReviewer: { assigneeKind: "CAPABILITY", capabilityCode: "people.manage", label: "HR" },
    finalApprover: gm
      ? { assigneeKind: "POSITION", positionId: gm, label: "General Manager" }
      : { assigneeKind: "CAPABILITY", capabilityCode: "people.manage", label: "General Manager" },
  };
}

export const DEFAULT_EXPENSE_CONFIG: ExpenseConfig = { type: "expense", approver: { assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Approver" } };

type AuditMeta = { ipAddress?: string | null; userAgent?: string | null; clientHostName?: string | null };

async function setting(organizationId: string, code: string) {
  return prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: code } },
    select: { value: true, status: true },
  });
}

/** The route the module uses right now. */
export async function readLiveConfig(organizationId: string, process: EditableProcess): Promise<PolicyConfig> {
  if (process.type === "leave") {
    const row = await setting(organizationId, LEAVE_WORKFLOW_SETTING_CODE);
    const pipeline = parseLeaveWorkflowSettings(row?.value).categoryPipelines[process.category!];
    return parseConfig(process, { kind: pipeline.kind, steps: pipeline.steps }) ?? { type: "leave", kind: pipeline.kind, steps: [] };
  }
  if (process.type === "expense") {
    const row = await setting(organizationId, EXPENSE_WORKFLOW_SETTING_CODE);
    return (row?.status === "ACTIVE" ? parseConfig(process, row.value) : null) ?? DEFAULT_EXPENSE_CONFIG;
  }
  if (process.type === "requisition") {
    const row = await setting(organizationId, REQUISITION_WORKFLOW_SETTING_CODE);
    return (row?.status === "ACTIVE" ? parseConfig(process, row.value) : null) ?? DEFAULT_REQUISITION_CONFIG;
  }
  if (process.type === "appraisal") {
    const row = await setting(organizationId, APPRAISAL_WORKFLOW_SETTING_CODE);
    return (row?.status === "ACTIVE" ? parseConfig(process, row.value) : null) ?? (await defaultAppraisalConfig(organizationId));
  }
  if (process.type === "payroll") {
    const row = await setting(organizationId, PAYROLL_APPROVAL_SETTING_CODE[process.key]!);
    return (row?.status === "ACTIVE" ? parseConfig(process, row.value) : null) ?? defaultPayrollConfig(process.key);
  }
  const row = await setting(organizationId, CONTRACT_WORKFLOW_SETTING_CODE);
  const live = parseContractWorkflowSettings(row?.value);
  return { type: "contract", mode: live.mode, finalApproverPositionId: live.finalApproverPositionId, requireDualSignature: live.requireDualSignature };
}

async function upsertSetting(organizationId: string, code: string, value: Prisma.InputJsonValue, meta: { moduleKey: string; name: string; description: string }) {
  await prisma.domainSetting.upsert({
    where: { organizationId_settingCode: { organizationId, settingCode: code } },
    update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
    create: { organizationId, settingCode: code, ...meta, dataType: SettingDataType.JSON, value, status: ConfigurationStatus.ACTIVE },
  });
}

/** Write a route into the setting its module routes by. */
async function applyConfig(organizationId: string, process: EditableProcess, config: PolicyConfig): Promise<void> {
  if (config.type === "leave") {
    const row = await setting(organizationId, LEAVE_WORKFLOW_SETTING_CODE);
    const current = parseLeaveWorkflowSettings(row?.value).categoryPipelines;
    const pipelines = { ...current, [process.category!]: { kind: config.kind, steps: config.steps } };
    const saved = await saveLeaveCategoryPipelines({ organizationId, pipelines });
    if (!saved.ok) throw new Error(saved.errors[0] ?? saved.message);
    return;
  }
  if (config.type === "payroll") {
    await upsertSetting(
      organizationId,
      PAYROLL_APPROVAL_SETTING_CODE[process.key]!,
      { approver: config.approver, separateFromPreparer: config.separateFromPreparer } as Prisma.InputJsonValue,
      { moduleKey: "payroll", name: `${process.name} approval`, description: "Who approves, and whether the preparer is barred from approving (Settings → Approval policies)." },
    );
    return;
  }
  if (config.type === "appraisal") {
    await upsertSetting(
      organizationId,
      APPRAISAL_WORKFLOW_SETTING_CODE,
      { hrReviewer: config.hrReviewer, finalApprover: config.finalApprover } as Prisma.InputJsonValue,
      { moduleKey: "hr", name: "Performance appraisal approval", description: "Who reviews for HR and who gives final approval (Settings → Approval policies)." },
    );
    return;
  }
  if (config.type === "requisition") {
    await upsertSetting(organizationId, REQUISITION_WORKFLOW_SETTING_CODE, { steps: config.steps } as unknown as Prisma.InputJsonValue, {
      moduleKey: "registry",
      name: "Requisition approval",
      description: "Who approves Registry requisitions, step by step (Settings → Approval policies).",
    });
    return;
  }
  if (config.type === "expense") {
    await upsertSetting(organizationId, EXPENSE_WORKFLOW_SETTING_CODE, { approver: config.approver } as Prisma.InputJsonValue, {
      moduleKey: "payroll",
      name: "Expense claim approval",
      description: "Who approves expense claims before payroll pays them (Settings → Approval policies).",
    });
    return;
  }
  await upsertSetting(
    organizationId,
    CONTRACT_WORKFLOW_SETTING_CODE,
    { mode: config.mode, finalApproverPositionId: config.finalApproverPositionId, requireDualSignature: config.requireDualSignature },
    { moduleKey: "hr", name: "Contract approval workflow", description: "Controls employment contract approval and dual-signature requirements before activation." },
  );
}

/** Positions (with who holds them) and active holders per permission, for checks. */
export async function loadCheckFacts(organizationId: string): Promise<CheckFacts> {
  const [positions, holders] = await Promise.all([
    prisma.position.findMany({
      where: { isActive: true, department: { organizationId } },
      select: { id: true, title: true, assignments: { where: { isCurrent: true }, select: { employee: { select: { firstName: true, lastName: true } } }, take: 1 } },
    }),
    permissionHolders(organizationId),
  ]);
  const counts: Record<string, number> = {};
  for (const person of holders) for (const code of person.codes) counts[code] = (counts[code] ?? 0) + 1;
  return {
    positions: Object.fromEntries(
      positions.map((p) => {
        const e = p.assignments[0]?.employee;
        return [p.id, { title: p.title, holderName: e ? `${e.firstName} ${e.lastName}` : null }];
      }),
    ),
    holders: counts,
  };
}

async function nextVersion(organizationId: string, processKey: string): Promise<number> {
  const last = await prisma.approvalPolicyVersion.findFirst({
    where: { organizationId, processKey },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  return (last?.version ?? 0) + 1;
}

/**
 * Keep history in step with what is live: the first time a process is
 * looked at, its current route becomes version 1; if someone changed the
 * route on an older settings page since, that becomes a new active version.
 */
export async function syncLiveVersion(organizationId: string, process: EditableProcess, userId: string | null): Promise<void> {
  const live = await readLiveConfig(organizationId, process);
  const active = await prisma.approvalPolicyVersion.findFirst({
    where: { organizationId, processKey: process.key, status: "ACTIVE" },
    orderBy: { version: "desc" },
  });
  const activeConfig = active ? parseConfig(process, active.config) : null;
  if (activeConfig && sameConfig(activeConfig, live)) return;
  const version = await nextVersion(organizationId, process.key);
  await prisma.$transaction(async (tx) => {
    if (active) await tx.approvalPolicyVersion.update({ where: { id: active.id }, data: { status: "SUPERSEDED" } });
    await tx.approvalPolicyVersion.create({
      data: {
        organizationId,
        processKey: process.key,
        version,
        status: "ACTIVE",
        config: canonicalConfig(live) as unknown as Prisma.InputJsonValue,
        changeNote: active ? "Changed on an older settings page." : "Route in use before policy versions.",
        activatedAt: new Date(),
        effectiveFrom: new Date(),
        createdByUserId: userId,
      },
    });
  });
}

export type VersionResult = { ok: true; message: string } | { ok: false; message: string; errors?: string[] };

/** Save (or replace) the one draft for a process. */
export async function saveDraft(input: {
  organizationId: string;
  process: EditableProcess;
  config: PolicyConfig;
  note: string;
  userId: string;
  meta: AuditMeta;
}): Promise<VersionResult> {
  await syncLiveVersion(input.organizationId, input.process, input.userId);
  const draft = await prisma.approvalPolicyVersion.findFirst({
    where: { organizationId: input.organizationId, processKey: input.process.key, status: "DRAFT" },
  });
  const config = canonicalConfig(input.config) as unknown as Prisma.InputJsonValue;
  await prisma.$transaction(async (tx) => {
    const row = draft
      ? await tx.approvalPolicyVersion.update({ where: { id: draft.id }, data: { config, changeNote: input.note || null } })
      : await tx.approvalPolicyVersion.create({
          data: {
            organizationId: input.organizationId,
            processKey: input.process.key,
            version: await nextVersion(input.organizationId, input.process.key),
            status: "DRAFT",
            config,
            changeNote: input.note || null,
            createdByUserId: input.userId,
          },
        });
    await recordAuditEvent(tx, {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "workflow",
      action: draft ? "UPDATE" : "CREATE",
      entityType: "ApprovalPolicyVersion",
      entityId: row.id,
      description: `${draft ? "Updated" : "Drafted"} version ${row.version} of the ${input.process.name} approval route.`,
      newValues: { processKey: input.process.key, version: row.version, config },
      ...input.meta,
    });
  });
  return { ok: true, message: "Draft saved." };
}

export async function discardDraft(input: { organizationId: string; process: EditableProcess; versionId: string; userId: string; meta: AuditMeta }): Promise<VersionResult> {
  const row = await prisma.approvalPolicyVersion.findFirst({
    where: { id: input.versionId, organizationId: input.organizationId, processKey: input.process.key, status: { in: ["DRAFT", "SCHEDULED"] } },
  });
  if (!row) return { ok: false, message: "There is no draft or scheduled version to discard." };
  await prisma.$transaction(async (tx) => {
    await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "DISCARDED" } });
    await recordAuditEvent(tx, {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "workflow",
      action: "UPDATE",
      entityType: "ApprovalPolicyVersion",
      entityId: row.id,
      description: `Discarded ${row.status === "SCHEDULED" ? "scheduled" : "draft"} version ${row.version} of the ${input.process.name} approval route.`,
      ...input.meta,
    });
  });
  return { ok: true, message: `Version ${row.version} discarded.` };
}

/**
 * Activate a draft now, or schedule it for a later date. It must pass the
 * checks; the previous active version is kept as superseded.
 */
export async function activateVersion(input: {
  organizationId: string;
  process: EditableProcess;
  versionId: string;
  effectiveFrom: Date | null;
  userId: string | null;
  meta: AuditMeta;
  now?: Date;
}): Promise<VersionResult> {
  const now = input.now ?? new Date();
  const row = await prisma.approvalPolicyVersion.findFirst({
    where: { id: input.versionId, organizationId: input.organizationId, processKey: input.process.key, status: { in: ["DRAFT", "SCHEDULED"] } },
  });
  if (!row) return { ok: false, message: "Only a draft or scheduled version can be activated." };
  const config = parseConfig(input.process, row.config);
  if (!config) return { ok: false, message: "This version's route is not valid." };
  const facts = await loadCheckFacts(input.organizationId);
  const check = checkConfig(config, facts);
  if (check.errors.length) return { ok: false, message: check.errors[0]!, errors: check.errors };

  if (input.effectiveFrom && input.effectiveFrom > now) {
    await prisma.$transaction(async (tx) => {
      await tx.approvalPolicyVersion.updateMany({
        where: { organizationId: input.organizationId, processKey: input.process.key, status: "SCHEDULED", id: { not: row.id } },
        data: { status: "DISCARDED" },
      });
      await tx.approvalPolicyVersion.update({ where: { id: row.id }, data: { status: "SCHEDULED", effectiveFrom: input.effectiveFrom } });
      await recordAuditEvent(tx, {
        userId: input.userId,
        organizationId: input.organizationId,
        moduleKey: "workflow",
        action: "UPDATE",
        entityType: "ApprovalPolicyVersion",
        entityId: row.id,
        description: `Scheduled version ${row.version} of the ${input.process.name} approval route for ${input.effectiveFrom!.toISOString().slice(0, 10)}.`,
        ...input.meta,
      });
    });
    return { ok: true, message: `Version ${row.version} will take over on ${input.effectiveFrom.toISOString().slice(0, 10)}.` };
  }

  await syncLiveVersion(input.organizationId, input.process, input.userId);
  const previous = await prisma.approvalPolicyVersion.findFirst({
    where: { organizationId: input.organizationId, processKey: input.process.key, status: "ACTIVE" },
    orderBy: { version: "desc" },
  });
  await applyConfig(input.organizationId, input.process, config);
  await prisma.$transaction(async (tx) => {
    if (previous) await tx.approvalPolicyVersion.update({ where: { id: previous.id }, data: { status: "SUPERSEDED" } });
    await tx.approvalPolicyVersion.updateMany({
      where: { organizationId: input.organizationId, processKey: input.process.key, status: "SCHEDULED", id: { not: row.id } },
      data: { status: "DISCARDED" },
    });
    await tx.approvalPolicyVersion.update({
      where: { id: row.id },
      data: { status: "ACTIVE", activatedAt: now, activatedByUserId: input.userId, effectiveFrom: now },
    });
    const before = previous ? parseConfig(input.process, previous.config) : null;
    await recordAuditEvent(tx, {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "workflow",
      action: "UPDATE",
      entityType: "ApprovalPolicyVersion",
      entityId: row.id,
      description: `Activated version ${row.version} of the ${input.process.name} approval route. ${compareConfigs(before, config, facts).join(" ")}`.slice(0, 900),
      oldValues: previous ? { version: previous.version, config: previous.config as Prisma.InputJsonValue } : undefined,
      newValues: { version: row.version, config: row.config as Prisma.InputJsonValue },
      ...input.meta,
    });
  });
  return { ok: true, message: `Version ${row.version} is now active. New requests use it; requests already in progress keep their route.` };
}

/** Job: activate scheduled versions whose date has come. */
export async function runScheduledPolicyVersions(now = new Date()): Promise<{ activated: number }> {
  const { EDITABLE_PROCESSES } = await import("@/src/modules/approvals/lib/editable-policies");
  const due = await prisma.approvalPolicyVersion.findMany({
    where: { status: "SCHEDULED", effectiveFrom: { lte: now } },
    select: { id: true, organizationId: true, processKey: true },
  });
  let activated = 0;
  for (const row of due) {
    const process = EDITABLE_PROCESSES.find((p) => p.key === row.processKey);
    if (!process) continue;
    const result = await activateVersion({ organizationId: row.organizationId, process, versionId: row.id, effectiveFrom: null, userId: null, meta: {}, now });
    if (result.ok) activated += 1;
    else console.error(`[approval-policies] scheduled ${row.processKey} not activated: ${result.message}`);
  }
  return { activated };
}
