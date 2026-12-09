/**
 * Approval policies phase 2: the processes whose route can be edited here,
 * the shape of each route, the checks a version must pass before it goes
 * live, and a readable comparison between versions. Client-safe (no Prisma).
 */

export const ASSIGNEE_KINDS = ["IMMEDIATE_SUPERVISOR", "REPORTING_LINE_MANAGER", "POSITION", "CAPABILITY"] as const;
export type AssigneeKind = (typeof ASSIGNEE_KINDS)[number];

export const ASSIGNEE_KIND_LABEL: Record<AssigneeKind, string> = {
  IMMEDIATE_SUPERVISOR: "Immediate supervisor",
  REPORTING_LINE_MANAGER: "Next level up",
  POSITION: "A named position",
  CAPABILITY: "Anyone with a permission",
};

export type RouteStep = {
  assigneeKind: AssigneeKind;
  capabilityCode?: string | null;
  positionId?: string | null;
  label?: string | null;
};

export type LeaveConfig = { type: "leave"; kind: "ACKNOWLEDGE" | "APPROVE"; steps: RouteStep[] };
export type ExpenseConfig = { type: "expense"; approver: RouteStep };
export type ContractConfig = {
  type: "contract";
  mode: "PEOPLE_MANAGE_AUTO" | "FINAL_APPROVER_POSITION";
  finalApproverPositionId: string | null;
  requireDualSignature: boolean;
};
/** Payroll approvals: who may approve, and whether the preparer is barred. */
export type PayrollConfig = { type: "payroll"; approver: RouteStep; separateFromPreparer: boolean };
/**
 * Performance appraisals: after the employee and supervisor sign, HR reviews
 * and a final approver (the General Manager) approves.
 */
export type AppraisalConfig = { type: "appraisal"; hrReviewer: RouteStep; finalApprover: RouteStep };
/** Registry requisitions: approval steps in order (R3b). */
export type RequisitionConfig = { type: "requisition"; steps: RouteStep[] };
export type PolicyConfig = LeaveConfig | ExpenseConfig | ContractConfig | PayrollConfig | AppraisalConfig | RequisitionConfig;

export type EditableProcess = {
  key: string;
  name: string;
  module: "Leave" | "Expenses" | "People" | "Payroll" | "Registry";
  type: PolicyConfig["type"];
  /** Leave category for leave processes. */
  category?: "SICK" | "VACATION" | "PERSONAL" | "OTHER";
  /** Who may draft and activate versions of this route. */
  editPermissions: readonly string[];
};

export const EDITABLE_PROCESSES: readonly EditableProcess[] = [
  { key: "leave:sick", name: "Sick leave", module: "Leave", type: "leave", category: "SICK", editPermissions: ["leave.manage"] },
  { key: "leave:vacation", name: "Vacation leave", module: "Leave", type: "leave", category: "VACATION", editPermissions: ["leave.manage"] },
  { key: "leave:personal", name: "Personal leave", module: "Leave", type: "leave", category: "PERSONAL", editPermissions: ["leave.manage"] },
  { key: "leave:other", name: "Other leave", module: "Leave", type: "leave", category: "OTHER", editPermissions: ["leave.manage"] },
  { key: "expense:claim", name: "Expense claim", module: "Expenses", type: "expense", editPermissions: ["payroll.manage", "people.manage"] },
  { key: "contract:employment", name: "Employment contract", module: "People", type: "contract", editPermissions: ["contracts.manage", "people.manage"] },
  { key: "payroll:run", name: "Pay run", module: "Payroll", type: "payroll", editPermissions: ["payroll.setup", "administration.manage"] },
  { key: "payroll:payment_batch", name: "Salary payment file (ACH)", module: "Payroll", type: "payroll", editPermissions: ["payroll.setup", "administration.manage"] },
  { key: "payroll:td4", name: "TD4 certificates", module: "Payroll", type: "payroll", editPermissions: ["payroll.setup", "administration.manage"] },
  { key: "people:appraisal", name: "Performance appraisal", module: "People", type: "appraisal", editPermissions: ["people.manage"] },
  { key: "registry:requisition", name: "Requisition", module: "Registry", type: "requisition", editPermissions: ["registry.manage"] },
];

/** Built-in requisition route, used until someone edits it: the requester's supervisor. */
export const DEFAULT_REQUISITION_CONFIG: RequisitionConfig = {
  type: "requisition",
  steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Supervisor", capabilityCode: null, positionId: null }],
};

/** Built-in approver permission for each payroll process (used until someone edits the route). */
export const DEFAULT_PAYROLL_APPROVER: Record<string, string> = {
  "payroll:run": "payroll.pay_runs.approve",
  "payroll:payment_batch": "payroll.payment_batches.approve",
  "payroll:td4": "payroll.pay_runs.approve",
};

export function editableProcess(key: string): EditableProcess | null {
  return EDITABLE_PROCESSES.find((p) => p.key === key) ?? null;
}

export const MAX_STEPS = 5;

function parseStep(value: unknown): RouteStep | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!ASSIGNEE_KINDS.includes(v.assigneeKind as AssigneeKind)) return null;
  const text = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
  return {
    assigneeKind: v.assigneeKind as AssigneeKind,
    capabilityCode: v.assigneeKind === "CAPABILITY" ? text(v.capabilityCode) : null,
    positionId: v.assigneeKind === "POSITION" ? text(v.positionId) : null,
    label: text(v.label)?.slice(0, 60) ?? null,
  };
}

/** Parse a stored or submitted route for a process (null when malformed). */
export function parseConfig(process: EditableProcess, value: unknown): PolicyConfig | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (process.type === "leave") {
    const kind = v.kind === "ACKNOWLEDGE" ? "ACKNOWLEDGE" : v.kind === "APPROVE" ? "APPROVE" : null;
    if (!kind || !Array.isArray(v.steps)) return null;
    const steps = v.steps.map(parseStep);
    if (steps.some((s) => s === null)) return null;
    return { type: "leave", kind, steps: steps as RouteStep[] };
  }
  if (process.type === "requisition") {
    if (!Array.isArray(v.steps)) return null;
    const steps = v.steps.map(parseStep);
    if (steps.some((s) => s === null)) return null;
    return { type: "requisition", steps: steps as RouteStep[] };
  }
  if (process.type === "expense") {
    const approver = parseStep(v.approver);
    return approver ? { type: "expense", approver } : null;
  }
  if (process.type === "appraisal") {
    const hrReviewer = parseStep(v.hrReviewer);
    const finalApprover = parseStep(v.finalApprover);
    // Both steps go to a permission or a named position, never a reporting line.
    const fixed = (step: RouteStep | null) => step && (step.assigneeKind === "CAPABILITY" || step.assigneeKind === "POSITION");
    if (!fixed(hrReviewer) || !fixed(finalApprover)) return null;
    return { type: "appraisal", hrReviewer: hrReviewer!, finalApprover: finalApprover! };
  }
  if (process.type === "payroll") {
    const approver = parseStep(v.approver);
    // Payroll approvers are a permission or a named position, never a reporting line.
    if (!approver || (approver.assigneeKind !== "CAPABILITY" && approver.assigneeKind !== "POSITION")) return null;
    return { type: "payroll", approver, separateFromPreparer: v.separateFromPreparer !== false };
  }
  const mode = v.mode === "FINAL_APPROVER_POSITION" ? "FINAL_APPROVER_POSITION" : v.mode === "PEOPLE_MANAGE_AUTO" ? "PEOPLE_MANAGE_AUTO" : null;
  if (!mode) return null;
  const position = typeof v.finalApproverPositionId === "string" && v.finalApproverPositionId.trim() ? v.finalApproverPositionId.trim() : null;
  return { type: "contract", mode, finalApproverPositionId: position, requireDualSignature: v.requireDualSignature !== false };
}

export type CheckFacts = {
  positions: Record<string, { title: string; holderName: string | null }>;
  /** Active holders per permission code. */
  holders: Record<string, number>;
};

export type CheckResult = { errors: string[]; warnings: string[] };

function stepName(step: RouteStep, facts: CheckFacts): string {
  if (step.label) return step.label;
  if (step.assigneeKind === "POSITION") return facts.positions[step.positionId ?? ""]?.title ?? "Named position";
  if (step.assigneeKind === "CAPABILITY") return step.capabilityCode === "leave.manage" ? "HR" : `Anyone with ${step.capabilityCode ?? "a permission"}`;
  return ASSIGNEE_KIND_LABEL[step.assigneeKind];
}

function checkStep(step: RouteStep, where: string, facts: CheckFacts, out: CheckResult) {
  if (step.assigneeKind === "CAPABILITY") {
    if (!step.capabilityCode) out.errors.push(`${where}: choose the permission.`);
    else if (!facts.holders[step.capabilityCode]) out.errors.push(`${where}: nobody active has ${step.capabilityCode}, so requests would get stuck.`);
  }
  if (step.assigneeKind === "POSITION") {
    if (!step.positionId) out.errors.push(`${where}: choose the position.`);
    else if (!facts.positions[step.positionId]) out.errors.push(`${where}: the position no longer exists.`);
    else if (!facts.positions[step.positionId]!.holderName) {
      out.warnings.push(`${where}: ${facts.positions[step.positionId]!.title} is vacant now; requests go to HR until it is filled.`);
    }
  }
}

/**
 * Checks before a version can go live. Errors block activation; warnings are
 * shown. (Nobody ever approves their own request: the routing skips them.)
 */
export function checkConfig(config: PolicyConfig, facts: CheckFacts): CheckResult {
  const out: CheckResult = { errors: [], warnings: [] };
  if (config.type === "leave") {
    if (config.steps.length === 0) out.errors.push("Add at least one step.");
    if (config.steps.length > MAX_STEPS) out.errors.push(`Use at most ${MAX_STEPS} steps.`);
    config.steps.forEach((step, i) => checkStep(step, `Step ${i + 1}`, facts, out));
    for (let i = 1; i < config.steps.length; i++) {
      const a = config.steps[i - 1]!;
      const b = config.steps[i]!;
      if (a.assigneeKind === b.assigneeKind && a.capabilityCode === b.capabilityCode && a.positionId === b.positionId) {
        out.warnings.push(`Steps ${i} and ${i + 1} go to the same people; the second adds nothing.`);
      }
    }
    if (config.steps[0] && config.steps[0].assigneeKind === "CAPABILITY") {
      out.warnings.push("The first step skips the person's manager; their manager will not see the request.");
    }
  } else if (config.type === "requisition") {
    if (config.steps.length === 0) out.errors.push("Add at least one step.");
    if (config.steps.length > MAX_STEPS) out.errors.push(`Use at most ${MAX_STEPS} steps.`);
    config.steps.forEach((step, i) => checkStep(step, `Step ${i + 1}`, facts, out));
  } else if (config.type === "expense") {
    checkStep(config.approver, "Approver", facts, out);
  } else if (config.type === "appraisal") {
    checkStep(config.hrReviewer, "HR review", facts, out);
    checkStep(config.finalApprover, "Final approval", facts, out);
    const same = (a: RouteStep, b: RouteStep) => a.assigneeKind === b.assigneeKind && a.capabilityCode === b.capabilityCode && a.positionId === b.positionId;
    if (same(config.hrReviewer, config.finalApprover)) out.warnings.push("HR review and final approval go to the same people; the second adds nothing.");
  } else if (config.type === "payroll") {
    checkStep(config.approver, "Approver", facts, out);
    const count =
      config.approver.assigneeKind === "CAPABILITY"
        ? (facts.holders[config.approver.capabilityCode ?? ""] ?? 0)
        : facts.positions[config.approver.positionId ?? ""]?.holderName
          ? 1
          : 0;
    if (!config.separateFromPreparer) {
      out.warnings.push("The person who prepared it may also approve it. Keep them separate unless only one person runs payroll.");
    } else if (count === 1) {
      out.warnings.push("Only one person can approve, and they can't approve what they prepared themselves. Someone else must prepare.");
    }
  } else {
    if (config.mode === "FINAL_APPROVER_POSITION") {
      checkStep({ assigneeKind: "POSITION", positionId: config.finalApproverPositionId }, "Final approver", facts, out);
    }
    if (!config.requireDualSignature) out.warnings.push("Only the employee signs; the organisation's signature is not required.");
  }
  return out;
}

/** The route as short lines, in order. */
export function describeConfig(config: PolicyConfig, facts: CheckFacts): string[] {
  if (config.type === "leave") {
    return config.steps.map((s, i) => `${i + 1}. ${stepName(s, facts)} ${config.kind === "ACKNOWLEDGE" && i === 0 ? "acknowledges" : i === 0 ? "approves" : "verifies"}`);
  }
  if (config.type === "requisition") return config.steps.map((s, i) => `${i + 1}. ${stepName(s, facts)} approves`);
  if (config.type === "expense") return [`1. ${stepName(config.approver, facts)} approves`, "2. Payroll adds it to a pay run"];
  if (config.type === "appraisal") {
    return [
      "1. Employee and supervisor rate (blind); the supervisor sets the final ratings",
      "2. Employee accepts or queries; both sign",
      `3. ${stepName(config.hrReviewer, facts)} reviews`,
      `4. ${stepName(config.finalApprover, facts)} approves`,
    ];
  }
  if (config.type === "payroll") {
    return [
      "1. Payroll prepares",
      `2. ${stepName(config.approver, facts)} approves${config.separateFromPreparer ? " (not whoever prepared it)" : ""}`,
    ];
  }
  const lines = ["1. HR prepares and submits"];
  if (config.mode === "FINAL_APPROVER_POSITION") {
    lines.push(`2. ${facts.positions[config.finalApproverPositionId ?? ""]?.title ?? "Final approver"} approves`);
  } else {
    lines.push("2. Approved when HR submits");
  }
  lines.push("3. Employee signs");
  if (config.requireDualSignature) lines.push("4. Organisation signs");
  return lines;
}

/** What changed from one version to the next, in words. */
export function compareConfigs(before: PolicyConfig | null, after: PolicyConfig, facts: CheckFacts): string[] {
  if (!before || before.type !== after.type) return ["New route: " + describeConfig(after, facts).join("; ")];
  const a = describeConfig(before, facts);
  const b = describeConfig(after, facts);
  const changes: string[] = [];
  if (before.type === "leave" && after.type === "leave" && before.kind !== after.kind) {
    changes.push(`Now ${after.kind === "ACKNOWLEDGE" ? "acknowledged (no approval)" : "approved"}, was ${before.kind === "ACKNOWLEDGE" ? "acknowledged" : "approved"}.`);
  }
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] && b[i]) changes.push(`Was "${a[i]}", now "${b[i]}".`);
    else if (b[i]) changes.push(`Added "${b[i]}".`);
    else changes.push(`Removed "${a[i]}".`);
  }
  return changes.length ? changes : ["No change to the route."];
}

function canonicalStep(step: RouteStep) {
  return {
    assigneeKind: step.assigneeKind,
    capabilityCode: step.assigneeKind === "CAPABILITY" ? (step.capabilityCode || null) : null,
    positionId: step.assigneeKind === "POSITION" ? (step.positionId || null) : null,
    label: step.label?.trim() || null,
  };
}

/** One spelling of a route, so equal routes compare equal however they were built. */
export function canonicalConfig(config: PolicyConfig): PolicyConfig {
  if (config.type === "leave") return { type: "leave", kind: config.kind, steps: config.steps.map(canonicalStep) };
  if (config.type === "requisition") return { type: "requisition", steps: config.steps.map(canonicalStep) };
  if (config.type === "expense") return { type: "expense", approver: canonicalStep(config.approver) };
  if (config.type === "appraisal") return { type: "appraisal", hrReviewer: canonicalStep(config.hrReviewer), finalApprover: canonicalStep(config.finalApprover) };
  if (config.type === "payroll") return { type: "payroll", approver: canonicalStep(config.approver), separateFromPreparer: config.separateFromPreparer };
  return {
    type: "contract",
    mode: config.mode,
    finalApproverPositionId: config.finalApproverPositionId || null,
    requireDualSignature: config.requireDualSignature,
  };
}

export function sameConfig(a: PolicyConfig, b: PolicyConfig): boolean {
  return JSON.stringify(canonicalConfig(a)) === JSON.stringify(canonicalConfig(b));
}

export const POLICY_VERSION_STATUS_LABEL = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  ACTIVE: "Active",
  SUPERSEDED: "Superseded",
  DISCARDED: "Discarded",
} as const;

/** Maker-checker: may this person approve, given who prepared it? */
export function mayApproveAsChecker(input: { actorUserId: string; preparerUserIds: readonly (string | null)[]; separateFromPreparer: boolean }): boolean {
  if (!input.separateFromPreparer) return true;
  return !input.preparerUserIds.includes(input.actorUserId);
}
