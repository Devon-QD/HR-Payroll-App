import { prisma } from "@/lib/prisma";
import { permissionHolders } from "@/src/modules/approvals/data/permission-holders";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import { editableProcess, type AppraisalConfig, type PayrollConfig, type RequisitionConfig, type RouteStep } from "@/src/modules/approvals/lib/editable-policies";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";
import { APPRAISAL_WORKFLOW_SETTING_CODE, PAYROLL_APPROVAL_SETTING_CODE, REQUISITION_WORKFLOW_SETTING_CODE, readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  findBottlenecks,
  findSeparationOfDutiesRisks,
  findUnresolvablePermissionSteps,
  findVacantPositionSteps,
  sortFindings,
  summarise,
  type HealthFinding,
  type PermissionHolders,
  type PolicyStep,
  type PolicySummary,
  type PolicyView,
} from "@/src/modules/approvals/lib/policy-model";
import { CONTRACT_WORKFLOW_SETTING_CODE, parseContractWorkflowSettings } from "@/src/modules/hr/lib/contract-workflow-settings";
import type { LeaveCategoryPipeline, LeaveCategoryPipelineKey } from "@/src/modules/hr/lib/leave-category-pipeline";
import { LEAVE_WORKFLOW_SETTING_CODE, parseLeaveWorkflowSettings } from "@/src/modules/hr/lib/leave-workflow-settings";
import { resolveRoute } from "@/src/modules/workflow/lib/route-resolver";
import { loadRoutingDirectory } from "@/src/modules/workflow/data/load-routing-directory";
import { parseWorkflowEngineSettings, WORKFLOW_ENGINE_SETTING_CODE } from "@/src/modules/workflow/lib/workflow-engine-settings";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const LEAVE_WAITING = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] as const;
const BOTTLENECK_DAYS = 5;

const LEAVE_NAMES: Record<LeaveCategoryPipelineKey, string> = {
  SICK: "Sick leave",
  VACATION: "Vacation leave",
  PERSONAL: "Personal leave",
  OTHER: "Other leave",
};

/** Leave pipeline steps → the shared step shape. */
function leaveSteps(pipeline: LeaveCategoryPipeline): PolicyStep[] {
  return pipeline.steps.map((step, index) => {
    const label = step.label?.trim() || (step.assigneeKind === "CAPABILITY" ? "HR" : "Supervisor");
    const verifies = /verif/i.test(label) || (index > 0 && step.assigneeKind === "CAPABILITY");
    const kind = pipeline.kind === "ACKNOWLEDGE" ? (index === 0 ? "ACKNOWLEDGE" : "VERIFY") : verifies ? "VERIFY" : "APPROVE";
    const authority =
      step.assigneeKind === "IMMEDIATE_SUPERVISOR"
        ? ("SUPERVISOR" as const)
        : step.assigneeKind === "REPORTING_LINE_MANAGER"
          ? ("REPORTING_LINE" as const)
          : step.assigneeKind === "POSITION"
            ? ("POSITION" as const)
            : ("PERMISSION" as const);
    return {
      kind,
      label: step.assigneeKind === "CAPABILITY" && step.capabilityCode === "leave.manage" ? "HR" : label.replace(/^Authorized manager or eligible officer$/i, "Supervisor"),
      authority,
      permission: step.capabilityCode ?? null,
      positionId: step.positionId ?? null,
      detail: label,
    };
  });
}


async function setting(organizationId: string, code: string) {
  const row = await prisma.domainSetting.findFirst({ where: { organizationId, settingCode: code }, select: { value: true, updatedAt: true } });
  return row;
}

type Waiting = { count: number; oldest: Date | null };
type GroupRow = { _count?: true | { _all?: number }; _min?: { createdAt?: Date | null; submittedAt?: Date | null } };
function waiting(rows: GroupRow[]): Waiting {
  let count = 0;
  let oldest: Date | null = null;
  for (const row of rows) {
    count += typeof row._count === "object" ? (row._count._all ?? 0) : 0;
    const first = row._min?.createdAt ?? row._min?.submittedAt ?? null;
    if (first && (!oldest || first < oldest)) oldest = first;
  }
  return { count, oldest };
}

export type ApprovalPoliciesPage = {
  policies: PolicyView[];
  findings: HealthFinding[];
  summary: PolicySummary;
  /** Staff whose first step has nobody above them (falls back to HR). */
  noApprover: { id: string; name: string }[];
};

/** Every approval / sign-off process, as configured today, with health findings. Read-only. */
export async function getApprovalPolicies(): Promise<ApprovalPoliciesPage | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const now = new Date();

  const [leaveRow, engineRow, contractRow, holders, profiles, leaveWaiting, expenseWaiting, contractApproval, contractSignature, achWaiting, changeWaiting, draftWaiting, appraisalWaiting, staff] =
    await Promise.all([
      setting(organizationId, LEAVE_WORKFLOW_SETTING_CODE),
      setting(organizationId, WORKFLOW_ENGINE_SETTING_CODE),
      setting(organizationId, CONTRACT_WORKFLOW_SETTING_CODE),
      permissionHolders(organizationId),
      prisma.leaveWorkflowProfile.findMany({
        where: { organizationId, isActive: true },
        select: { id: true, name: true },
      }),
      prisma.leaveRequest.findMany({
        where: { employee: { organizationId, ...staffOnlyEmployeeWhere() }, status: { in: [...LEAVE_WAITING] } },
        select: { createdAt: true, leaveType: { select: { category: true } } },
      }),
      prisma.expenseClaim.groupBy({ by: ["organizationId"], where: { organizationId, status: "SUBMITTED" }, _count: { _all: true }, _min: { submittedAt: true } }),
      prisma.employmentContract.groupBy({
        by: ["status"],
        where: { status: "PENDING_APPROVAL", employee: { organizationId, ...staffOnlyEmployeeWhere() } },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      prisma.employmentContract.groupBy({
        by: ["status"],
        where: { status: { in: ["APPROVED", "AWAITING_SIGNATURE"] }, employee: { organizationId, ...staffOnlyEmployeeWhere() } },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      prisma.achPaymentBatch.groupBy({
        by: ["organizationId"],
        where: { organizationId, status: { in: ["READY_FOR_APPROVAL", "PENDING_APPROVAL"] } },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      prisma.employeeChangeRequest.groupBy({
        by: ["status"],
        where: { status: "PENDING", organizationId },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      prisma.recordDraft.groupBy({ by: ["status"], where: { organizationId, status: "SUBMITTED" }, _count: { _all: true }, _min: { createdAt: true } }),
      prisma.performanceAppraisal.groupBy({
        by: ["status"],
        where: {
          OR: [
            { stage: null, status: { in: ["SUBMITTED", "SUPERVISOR_REVIEWED"] } },
            { stage: { in: ["RATING", "FINALISING", "EMPLOYEE_REVIEW", "QUERIED", "SIGN_OFF", "HR_REVIEW", "GM_APPROVAL"] } },
          ],
          employee: { organizationId, ...staffOnlyEmployeeWhere() },
        },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      prisma.employee.findMany({
        where: { organizationId, isArchived: false, ...staffOnlyEmployeeWhere() },
        select: { id: true, firstName: true, lastName: true, preferredName: true },
      }),
    ]);

  const leave = parseLeaveWorkflowSettings(leaveRow?.value);
  const engine = parseWorkflowEngineSettings(engineRow?.value);
  const contract = parseContractWorkflowSettings(contractRow?.value);
  const profileNote = profiles.length
    ? ` ${profiles.length} workflow ${profiles.length === 1 ? "profile changes" : "profiles change"} this for some people or positions.`
    : "";

  const leaveByCategory = new Map<string, { count: number; oldest: Date | null }>();
  for (const row of leaveWaiting) {
    const key = row.leaveType?.category ?? "OTHER";
    const current = leaveByCategory.get(key) ?? { count: 0, oldest: null };
    current.count += 1;
    if (!current.oldest || row.createdAt < current.oldest) current.oldest = row.createdAt;
    leaveByCategory.set(key, current);
  }

  const policies: PolicyView[] = [];
  const inStudio = engine.leaveMode === "GOVERNANCE";
  const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

  for (const key of ["SICK", "VACATION", "PERSONAL", "OTHER"] as const) {
    const pipeline = leave.categoryPipelines[key];
    const w = leaveByCategory.get(key) ?? { count: 0, oldest: null };
    policies.push({
      key: `leave:${key.toLowerCase()}`,
      name: LEAVE_NAMES[key],
      module: "Leave",
      trigger: pipeline.kind === "ACKNOWLEDGE" ? "An employee reports leave" : "An employee requests leave",
      appliesTo: `All staff${profileNote ? `.${profileNote}` : ""}`,
      steps: leaveSteps(pipeline),
      source: leave.categoryPipelinesSource === "default" ? "BUILT_IN" : "CONFIGURED",
      status: engine.leaveMode !== "SHADOW" ? "ACTIVE" : "SHADOW",
      decidedInStudio: inStudio,
      rules: [
        ...(inStudio ? ["New leave follows the published workflow in Workflow Studio. This route only applies to requests that started on it."] : []),
        "Nobody approves their own leave.",
        "When the approver is away: their backup for this person, then their alternate, then the next person up.",
        "Each request keeps the route it started with.",
        ...(engine.remindersEnabled ? [`Reminder after ${engine.reminderAfterHours} hours.`] : []),
        ...(engine.escalationEnabled ? [`Escalates after ${engine.escalateAfterHours} hours.`] : []),
      ],
      editHref: inStudio ? "/governance/studio" : `/settings/approvals/leave-${key.toLowerCase()}`,
      editLabel: inStudio ? "Workflow Studio" : `${LEAVE_NAMES[key]} route`,
      pending: w.count,
      oldestPendingAt: iso(w.oldest),
      lastChangedAt: iso(leaveRow?.updatedAt),
    });
  }

  const expense = waiting(expenseWaiting);
  policies.push({
    key: "expense:claim",
    name: "Expense claim",
    module: "Expenses",
    trigger: "An employee claims an expense",
    appliesTo: "All staff",
    steps: [
      { kind: "APPROVE", label: "Approver", authority: "REPORTING_LINE", detail: "The person's approval path (reporting line)" },
      { kind: "PREPARE", label: "Payroll", authority: "PERMISSION", permission: "payroll.manage", detail: "Adds it to a draft pay run" },
    ],
    source: "BUILT_IN",
    status: "ACTIVE",
    rules: ["Nobody approves their own claim.", "Backup approver when the approver is away.", "HR and payroll can approve when nobody is above."],
    editHref: null,
    editLabel: null,
    pending: expense.count,
    oldestPendingAt: iso(expense.oldest),
    lastChangedAt: null,
  });

  const finalPosition = contract.finalApproverPositionId
    ? await prisma.position.findFirst({
        where: { id: contract.finalApproverPositionId },
        select: { id: true, title: true, assignments: { where: { isCurrent: true }, select: { employee: { select: { firstName: true, lastName: true } } }, take: 1 } },
      })
    : null;
  const contractSteps: PolicyStep[] = [{ kind: "PREPARE", label: "HR", authority: "PERMISSION", permission: "contracts.manage", detail: "Drafts and submits the contract" }];
  if (contract.mode === "FINAL_APPROVER_POSITION" && contract.finalApproverPositionId) {
    contractSteps.push({ kind: "APPROVE", label: finalPosition?.title ?? "Final approver", authority: "POSITION", positionId: contract.finalApproverPositionId });
  }
  contractSteps.push({ kind: "SIGN", label: "Employee", authority: "SUBJECT", detail: "Signs, acknowledges, confirms or answers, as the policy asks" });
  if (contract.requireDualSignature) contractSteps.push({ kind: "SIGN", label: "Organisation", authority: "PERMISSION", permission: "contracts.manage", detail: "Typed-name signature" });
  const approvalWait = waiting(contractApproval);
  const signatureWait = waiting(contractSignature);
  policies.push({
    key: "contract:employment",
    name: "Employment contract",
    module: "People",
    trigger: "HR submits a new or changed contract",
    appliesTo: "All staff",
    steps: contractSteps,
    source: contractRow ? "CONFIGURED" : "BUILT_IN",
    status: "ACTIVE",
    rules: [
      contract.mode === "FINAL_APPROVER_POSITION" ? "Waits for the final approver before signing." : "Approved when HR submits it (no separate approver).",
      contract.requireDualSignature ? "Both the employee and the organisation sign before it starts." : "The employee's signature is enough.",
    ],
    editHref: "/settings/approvals/contract-employment",
    editLabel: "Employment contract route",
    pending: approvalWait.count + signatureWait.count,
    oldestPendingAt: iso([approvalWait.oldest, signatureWait.oldest].filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0] ?? null),
    lastChangedAt: iso(contractRow?.updatedAt),
  });

  const payrollBuiltIn = (key: string, name: string, trigger: string, approve: string, extra: Partial<PolicyView> = {}): PolicyView => ({
    key,
    name,
    module: "Payroll",
    trigger,
    appliesTo: "Payroll",
    steps: [
      { kind: "PREPARE", label: "Payroll", authority: "PERMISSION", permission: "payroll.manage" },
      { kind: "AUTHORISE", label: "Finance approver", authority: "PERMISSION", permission: approve },
    ],
    source: "BUILT_IN",
    status: "ACTIVE",
    rules: ["Payroll officers with the preparer-only role can't approve.", "Approved by permission, not by reporting line."],
    editHref: "/administration/access?tab=roles",
    editLabel: "Roles & permissions",
    pending: 0,
    oldestPendingAt: null,
    lastChangedAt: null,
    ...extra,
  });
  const ach = waiting(achWaiting);
  // Pay runs and payment files follow their editable route (Settings → Approval routes).
  const [runRoute, batchRoute, runRow, batchRow, td4Route, td4Row, td4Waiting] = await Promise.all([
    readLiveConfig(organizationId, editableProcess("payroll:run")!) as Promise<PayrollConfig>,
    readLiveConfig(organizationId, editableProcess("payroll:payment_batch")!) as Promise<PayrollConfig>,
    setting(organizationId, PAYROLL_APPROVAL_SETTING_CODE["payroll:run"]!),
    setting(organizationId, PAYROLL_APPROVAL_SETTING_CODE["payroll:payment_batch"]!),
    readLiveConfig(organizationId, editableProcess("payroll:td4")!) as Promise<PayrollConfig>,
    setting(organizationId, PAYROLL_APPROVAL_SETTING_CODE["payroll:td4"]!),
    prisma.td4Certificate.aggregate({ where: { organizationId, status: "DRAFT" }, _count: true, _min: { preparedAt: true } }),
  ]);
  const routed = (route: PayrollConfig, row: { updatedAt: Date } | null): Partial<PolicyView> => ({
    steps: [
      { kind: "PREPARE", label: "Payroll", authority: "PERMISSION", permission: "payroll.manage" },
      {
        kind: "AUTHORISE",
        label: route.approver.label || "Finance approver",
        authority: route.approver.assigneeKind === "POSITION" ? "POSITION" : "PERMISSION",
        permission: route.approver.assigneeKind === "CAPABILITY" ? route.approver.capabilityCode : null,
        positionId: route.approver.assigneeKind === "POSITION" ? route.approver.positionId : null,
      },
    ],
    source: row ? "CONFIGURED" : "BUILT_IN",
    rules: [
      route.separateFromPreparer
        ? "Two people: whoever created, calculated or changed lines on it can't approve it."
        : "Two people are not needed: the preparer may also approve.",
      "Payroll officers with the preparer-only role can't approve.",
    ],
    editHref: null,
    editLabel: null,
    lastChangedAt: iso(row?.updatedAt),
  });
  policies.push(
    payrollBuiltIn("payroll:run", "Pay run", "Payroll prepares a pay run", "payroll.pay_runs.approve", routed(runRoute, runRow)),
    payrollBuiltIn("payroll:payment_batch", "Salary payment file (ACH)", "Payroll prepares a payment batch", "payroll.payment_batches.approve", {
      ...routed(batchRoute, batchRow),
      pending: ach.count,
      oldestPendingAt: iso(ach.oldest),
    }),
    payrollBuiltIn("payroll:td4", "TD4 certificates", "Payroll generates TD4 drafts for the year", "payroll.pay_runs.approve", {
      ...routed(td4Route, td4Row),
      pending: td4Waiting._count,
      oldestPendingAt: iso(td4Waiting._min.preparedAt),
    }),
    payrollBuiltIn("payroll:statutory_override", "Statutory override", "Payroll overrides NIS / PAYE for a person", "payroll.statutory_override.approve"),
    payrollBuiltIn("payroll:tax_adjustment", "Tax-year adjustment", "Payroll records a tax adjustment", "payroll.tax_adjustments.approve"),
    payrollBuiltIn("payroll:tax_projection", "Annual PAYE projection", "Payroll projects annual PAYE", "payroll.tax_projection.approve"),
  );

  const [appraisalRow, appraisalRoute] = await Promise.all([
    setting(organizationId, APPRAISAL_WORKFLOW_SETTING_CODE),
    readLiveConfig(organizationId, editableProcess("people:appraisal")!) as Promise<AppraisalConfig>,
  ]);
  const appraisalStep = (step: RouteStep, kind: PolicyStep["kind"], fallback: string): PolicyStep =>
    step.assigneeKind === "POSITION"
      ? { kind, label: step.label || fallback, authority: "POSITION", positionId: step.positionId ?? null }
      : { kind, label: step.label || fallback, authority: "PERMISSION", permission: step.capabilityCode ?? null };
  const change = waiting(changeWaiting);
  const drafts = waiting(draftWaiting);
  const appraisals = waiting(appraisalWaiting);
  const onStudio = (await getWorkflowEngineSettings(organizationId)).appraisalMode === "GOVERNANCE";
  policies.push(
    {
      key: "people:change_request",
      name: "Change to my details",
      module: "People",
      trigger: "An employee asks to change their record",
      appliesTo: "All staff",
      steps: [{ kind: "APPROVE", label: "HR", authority: "PERMISSION", permission: "people.manage" }],
      source: "BUILT_IN",
      status: "ACTIVE",
      rules: ["Nobody approves their own change."],
      editHref: null,
      editLabel: null,
      pending: change.count,
      oldestPendingAt: iso(change.oldest),
      lastChangedAt: null,
    },
    {
      key: "people:record_draft",
      name: "Record changes for review",
      module: "People",
      trigger: "An intake clerk submits a record change",
      appliesTo: "Records entered by intake clerks",
      steps: [
        { kind: "PREPARE", label: "Intake clerk", authority: "PERMISSION", permission: "people.intake.submit" },
        { kind: "APPROVE", label: "HR", authority: "PERMISSION", permission: "people.manage" },
      ],
      source: "BUILT_IN",
      status: "ACTIVE",
      rules: ["The submitter can't approve their own draft."],
      editHref: null,
      editLabel: null,
      pending: drafts.count,
      oldestPendingAt: iso(drafts.oldest),
      lastChangedAt: null,
    },
    {
      key: "people:appraisal",
      name: "Performance appraisal",
      module: "People",
      trigger: "HR sends an appraisal round",
      appliesTo: "Staff in the round (never Board members)",
      steps: [
        { kind: "PREPARE", label: "Employee", authority: "SUBJECT", detail: "Self-rating (blind)" },
        { kind: "REVIEW", label: "Supervisor", authority: "SUPERVISOR", detail: "Rates (blind), then sets the final ratings" },
        { kind: "SIGN", label: "Employee and supervisor", authority: "SUBJECT", detail: "Employee accepts or queries once, then both sign" },
        appraisalStep(appraisalRoute.hrReviewer, "REVIEW", "HR"),
        appraisalStep(appraisalRoute.finalApprover, "APPROVE", "General Manager"),
      ],
      source: appraisalRow ? "CONFIGURED" : "BUILT_IN",
      status: "ACTIVE",
      rules: [
        ...(onStudio ? ["New rounds follow their workflow in Workflow Studio. The steps here are for appraisals that were already open."] : []),
        "Confidential: only the employee, the supervisor, HR and the final approver see it.",
        "Neither side sees the other's ratings until both have submitted.",
        "Nobody reviews or approves their own appraisal; HR can't review an appraisal they finalised as supervisor.",
        "Locked once approved.",
      ],
      editHref: onStudio ? "/governance/studio" : null,
      editLabel: onStudio ? "Open Workflow Studio" : null,
      pending: appraisals.count,
      oldestPendingAt: iso(appraisals.oldest),
      lastChangedAt: iso(appraisalRow?.updatedAt),
    },
    {
      key: "signoff:policy",
      name: "Policy sign-off",
      module: "Sign-off",
      trigger: "HR publishes a policy",
      appliesTo: "The policy's audience",
      steps: [
        { kind: "PREPARE", label: "HR", authority: "PERMISSION", permission: "people.manage", detail: "Publishes the policy" },
        { kind: "SIGN", label: "Employee", authority: "SUBJECT", detail: "Typed-name signature" },
      ],
      source: "BUILT_IN",
      status: "ACTIVE",
      rules: ["Each version can ask everyone again.", "Where a policy is checked afterwards, the manager or HR confirms it. Nobody confirms their own."],
      editHref: "/announcements?view=policies",
      editLabel: "Policies in Announcements",
      pending: 0,
      oldestPendingAt: null,
      lastChangedAt: null,
    },
  );

  // Registry requisitions (R3b): route from Settings → Approval routes.
  const [requisitionRow, requisitionRoute, requisitionWaiting] = await Promise.all([
    setting(organizationId, REQUISITION_WORKFLOW_SETTING_CODE),
    readLiveConfig(organizationId, editableProcess("registry:requisition")!) as Promise<RequisitionConfig>,
    prisma.registryApprovalStep.aggregate({ where: { organizationId, status: "PENDING" }, _count: { _all: true }, _min: { activatedAt: true } }),
  ]);
  policies.push({
    key: "registry:requisition",
    name: "Requisition",
    module: "Registry",
    trigger: "Someone submits a Registry requisition with lines",
    appliesTo: "Reference types of kind Requisition",
    steps: requisitionRoute.steps.map((step): PolicyStep => {
      const authority =
        step.assigneeKind === "IMMEDIATE_SUPERVISOR"
          ? ("SUPERVISOR" as const)
          : step.assigneeKind === "REPORTING_LINE_MANAGER"
            ? ("REPORTING_LINE" as const)
            : step.assigneeKind === "POSITION"
              ? ("POSITION" as const)
              : ("PERMISSION" as const);
      return { kind: "APPROVE", label: step.label || "Approver", authority, permission: step.capabilityCode ?? null, positionId: step.positionId ?? null };
    }),
    source: requisitionRow ? "CONFIGURED" : "BUILT_IN",
    status: "ACTIVE",
    rules: [
      "Nobody approves their own requisition: such a step goes to Registry managers.",
      "A step nobody can take goes to Registry managers.",
      "Returned requisitions are changed and resubmitted; the route starts again.",
    ],
    editHref: null,
    editLabel: null,
    pending: requisitionWaiting._count._all,
    oldestPendingAt: iso(requisitionWaiting._min.activatedAt),
    lastChangedAt: iso(requisitionRow?.updatedAt),
  });

  // --- Health ---------------------------------------------------------------
  const holderMap: PermissionHolders = {};
  for (const person of holders) {
    for (const code of person.codes) (holderMap[code] ??= []).push({ id: person.id, name: person.name, isActive: true });
  }
  const positionIds = [...new Set(policies.flatMap((p) => p.steps.map((s) => s.positionId)).filter((v): v is string => Boolean(v)))];
  const positions = positionIds.length
    ? await prisma.position.findMany({
        where: { id: { in: positionIds } },
        select: { id: true, title: true, isActive: true, assignments: { where: { isCurrent: true }, select: { employee: { select: { firstName: true, lastName: true } } }, take: 1 } },
      })
    : [];
  const positionMap = Object.fromEntries(
    positions
      .filter((p) => p.isActive)
      .map((p) => {
        const e = p.assignments[0]?.employee;
        return [p.id, { title: p.title, holderName: e ? `${e.firstName} ${e.lastName}` : null }];
      }),
  );

  const preparers = holders.filter((h) => h.codes.has("payroll.manage"));
  const canApprove = (code: Parameters<typeof canApprovePayroll>[1]) =>
    holders.filter((h) => canApprovePayroll([...h.codes], code)).map((h) => ({ id: h.id, name: h.name }));

  const findings: HealthFinding[] = [
    ...findUnresolvablePermissionSteps(policies, holderMap),
    ...findVacantPositionSteps(policies, positionMap),
    // With maker-checker on, holding both rights is fine: nobody can approve their own work.
    ...findSeparationOfDutiesRisks(
      [
        { key: "payroll:run", name: "Pay run", prepare: preparers, approve: canApprove("payroll.pay_runs.approve"), enforced: runRoute.separateFromPreparer },
        { key: "payroll:payment_batch", name: "Salary payment file (ACH)", prepare: preparers, approve: canApprove("payroll.payment_batches.approve"), enforced: batchRoute.separateFromPreparer },
      ].filter((pair) => !pair.enforced),
    ),
    ...findBottlenecks(policies, now, BOTTLENECK_DAYS),
  ];

  if (contract.mode !== "FINAL_APPROVER_POSITION" && contract.finalApproverPositionId) {
    findings.push({
      id: "contract:final-approver-unused",
      severity: "info",
      title: "Employment contract: a final approver is set but not used",
      detail: `${finalPosition?.title ?? "A position"} is saved as the final approver, but contracts are approved when HR submits them, so it is skipped.`,
      policyKey: "contract:employment",
      fixHref: "/settings/approvals/contract-employment",
      fixLabel: "Open the route",
    });
  }
  if (engine.leaveMode === "SHADOW") {
    findings.push({
      id: "leave:shadow",
      severity: "info",
      title: "Leave routes run in shadow",
      detail: "The workflow engine works out routes beside the older routing but doesn't act on them yet.",
      policyKey: null,
      fixHref: "/people/leave/workflow/routing",
      fixLabel: "Leave approval routing",
    });
  }

  // Staff with nobody above them for the first step (falls back to HR).
  const noApprover: { id: string; name: string }[] = [];
  for (const person of staff) {
    const directory = await loadRoutingDirectory({ organizationId, subjectEmployeeId: person.id, workflowKey: "leave" });
    if (!directory) continue;
    const route = resolveRoute(
      [{ sequence: 1, action: "APPROVE", assigneeRule: "REPORTING_LINE", positionId: null, capabilityCode: null, label: "Approver" }],
      directory,
    );
    const step = route.ok ? route.steps[0] : null;
    if (!step?.assignee?.userId || step.routeSource === "HR_FALLBACK") {
      noApprover.push({ id: person.id, name: `${person.preferredName || person.firstName} ${person.lastName}` });
    }
  }
  if (noApprover.length) {
    findings.push({
      id: "people:no-approver",
      severity: noApprover.length > 2 ? "warning" : "info",
      title: `${noApprover.length} ${noApprover.length === 1 ? "person has" : "people have"} nobody above them to approve`,
      detail: `Their leave and expense claims go straight to HR: ${noApprover.map((p) => p.name).join(", ")}.`,
      policyKey: null,
      fixHref: "/people/structure",
      fixLabel: "Organization",
    });
  }

  const sorted = sortFindings(findings);
  return { policies, findings: sorted, summary: summarise(policies, sorted), noApprover };
}
