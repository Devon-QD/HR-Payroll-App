/**
 * One shared description of every approval / sign-off process in the app,
 * whatever module owns it today (Approval Policies, phase 1: read-only).
 * Client-safe: no Prisma.
 */

export type PolicyModule = "Leave" | "People" | "Expenses" | "Payroll" | "Sign-off" | "Assets" | "Registry";

/** What a step asks of the person (not every sign-off is an approval). */
export type StepKind = "APPROVE" | "ACKNOWLEDGE" | "VERIFY" | "AUTHORISE" | "SIGN" | "REVIEW" | "PREPARE";

export const STEP_KIND_LABEL: Record<StepKind, string> = {
  PREPARE: "Prepares",
  APPROVE: "Approves",
  ACKNOWLEDGE: "Acknowledges",
  VERIFY: "Verifies",
  AUTHORISE: "Authorises",
  SIGN: "Signs",
  REVIEW: "Reviews",
};

export const STEP_KIND_VERB: Record<StepKind, string> = {
  PREPARE: "prepare",
  APPROVE: "approve",
  ACKNOWLEDGE: "acknowledge",
  VERIFY: "verify",
  AUTHORISE: "authorise",
  SIGN: "sign",
  REVIEW: "review",
};

/** How the person for a step is found. */
export type AuthorityKind =
  | "SUPERVISOR"
  | "REPORTING_LINE"
  | "HIGHER_REPORTING_LINE"
  | "POSITION"
  | "PERMISSION"
  | "SUBJECT"
  | "REQUESTER";

export const AUTHORITY_KIND_LABEL: Record<AuthorityKind, string> = {
  SUPERVISOR: "Immediate supervisor",
  REPORTING_LINE: "Reporting line",
  HIGHER_REPORTING_LINE: "Next level up",
  POSITION: "Named position",
  PERMISSION: "Anyone with a permission",
  SUBJECT: "The employee",
  REQUESTER: "Whoever starts it",
};

export type PolicyStep = {
  kind: StepKind;
  /** Short name in the sequence, e.g. "Supervisor", "HR", "Finance Manager". */
  label: string;
  authority: AuthorityKind;
  /** Permission code for PERMISSION steps, position id for POSITION steps. */
  permission?: string | null;
  positionId?: string | null;
  /** Resolved names for display (position title, holders). */
  detail?: string | null;
};

/**
 * CONFIGURED: an admin set this route (stored setting).
 * BUILT_IN: fixed in the module's code today (not yet configurable).
 */
export type PolicySource = "CONFIGURED" | "BUILT_IN";

export type PolicyStatus = "ACTIVE" | "SHADOW";

export const POLICY_STATUS_LABEL: Record<PolicyStatus, string> = {
  ACTIVE: "Active",
  SHADOW: "Shadow (not routing yet)",
};

export type PolicyView = {
  key: string;
  name: string;
  module: PolicyModule;
  /** What starts it. */
  trigger: string;
  /** Who it applies to. */
  appliesTo: string;
  steps: PolicyStep[];
  source: PolicySource;
  status: PolicyStatus;
  /** Rules that always apply (no self-approval, backups when away…). */
  rules: string[];
  /** Where it is configured today (null when fixed in code). */
  /** New requests follow a published workflow in Workflow Studio, not this route. */
  decidedInStudio?: boolean;
  editHref: string | null;
  editLabel: string | null;
  /** Requests waiting on this process now. */
  pending: number;
  /** Oldest waiting request, ISO date-time. */
  oldestPendingAt: string | null;
  lastChangedAt: string | null;
};

/** "Supervisor → HR". */
export function sequenceText(steps: PolicyStep[]): string {
  return steps.map((s) => s.label).join(" → ");
}

export type HealthSeverity = "critical" | "warning" | "info";

export type HealthFinding = {
  id: string;
  severity: HealthSeverity;
  title: string;
  detail: string;
  policyKey: string | null;
  fixHref: string | null;
  fixLabel: string | null;
};

export const SEVERITY_ORDER: Record<HealthSeverity, number> = { critical: 0, warning: 1, info: 2 };

export function sortFindings(findings: HealthFinding[]): HealthFinding[] {
  return [...findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.title.localeCompare(b.title));
}

export type PolicySummary = {
  total: number;
  configured: number;
  builtIn: number;
  shadow: number;
  needingAttention: number;
  pending: number;
};

export function summarise(policies: PolicyView[], findings: HealthFinding[]): PolicySummary {
  const flagged = new Set(findings.filter((f) => f.severity !== "info" && f.policyKey).map((f) => f.policyKey));
  return {
    total: policies.length,
    configured: policies.filter((p) => p.source === "CONFIGURED").length,
    builtIn: policies.filter((p) => p.source === "BUILT_IN").length,
    shadow: policies.filter((p) => p.status === "SHADOW").length,
    needingAttention: flagged.size,
    pending: policies.reduce((sum, p) => sum + p.pending, 0),
  };
}

/** Free-text and module filter for the directory. */
export function filterPolicies(
  policies: PolicyView[],
  input: { query: string; module: string; source: string },
): PolicyView[] {
  const q = input.query.trim().toLowerCase();
  return policies.filter((p) => {
    if (input.module && p.module !== input.module) return false;
    if (input.source && p.source !== input.source) return false;
    if (!q) return true;
    return [p.name, p.module, p.trigger, p.appliesTo, sequenceText(p.steps)].some((v) => v.toLowerCase().includes(q));
  });
}

// ---------------------------------------------------------------------------
// Health rules (pure: the loader gathers the facts)
// ---------------------------------------------------------------------------

export type PermissionHolders = Record<string, { id: string; name: string; isActive: boolean }[]>;

/** Steps that need someone holding a permission, but nobody active does. */
export function findUnresolvablePermissionSteps(policies: PolicyView[], holders: PermissionHolders): HealthFinding[] {
  const out: HealthFinding[] = [];
  for (const policy of policies) {
    for (const step of policy.steps) {
      if (step.authority !== "PERMISSION" || !step.permission) continue;
      const active = (holders[step.permission] ?? []).filter((h) => h.isActive);
      if (active.length === 0) {
        out.push({
          id: `nobody:${policy.key}:${step.permission}`,
          severity: "critical",
          title: `Nobody can ${STEP_KIND_VERB[step.kind]}: ${policy.name}`,
          detail: `The "${step.label}" step needs someone with ${step.permission}, and no active user has it. Requests would get stuck.`,
          policyKey: policy.key,
          fixHref: "/administration/access?tab=roles",
          fixLabel: "Roles & permissions",
        });
      }
    }
  }
  return out;
}

/** A named position used by a route has nobody in it. */
export function findVacantPositionSteps(
  policies: PolicyView[],
  positions: Record<string, { title: string; holderName: string | null }>,
): HealthFinding[] {
  const out: HealthFinding[] = [];
  for (const policy of policies) {
    for (const step of policy.steps) {
      if (step.authority !== "POSITION" || !step.positionId) continue;
      const position = positions[step.positionId];
      if (!position) {
        out.push({
          id: `position-missing:${policy.key}:${step.positionId}`,
          severity: "critical",
          title: `${policy.name}: the approving position no longer exists`,
          detail: `The "${step.label}" step points at a position that was removed.`,
          policyKey: policy.key,
          fixHref: policy.editHref,
          fixLabel: policy.editLabel,
        });
      } else if (!position.holderName) {
        out.push({
          id: `position-vacant:${policy.key}:${step.positionId}`,
          severity: "warning",
          title: `${policy.name}: ${position.title} is vacant`,
          detail: `The "${step.label}" step goes to ${position.title}, and nobody holds it now. Requests fall back to HR.`,
          policyKey: policy.key,
          fixHref: "/people/structure",
          fixLabel: "Organization",
        });
      }
    }
  }
  return out;
}

/**
 * Separation of duties: people who can both prepare and approve the same
 * payroll item (the app stops nobody holding both from approving their own).
 */
export function findSeparationOfDutiesRisks(
  pairs: { key: string; name: string; prepare: { id: string; name: string }[]; approve: { id: string; name: string }[] }[],
): HealthFinding[] {
  const out: HealthFinding[] = [];
  for (const pair of pairs) {
    const approvers = new Set(pair.approve.map((p) => p.id));
    const both = pair.prepare.filter((p) => approvers.has(p.id));
    if (both.length) {
      out.push({
        id: `sod:${pair.key}`,
        severity: "warning",
        title: `${pair.name}: ${both.length === 1 ? "one person" : `${both.length} people`} can prepare and approve`,
        detail: `${both.map((p) => p.name).join(", ")} can both prepare and approve, so one person could push it through alone.`,
        policyKey: pair.key,
        fixHref: "/administration/access/review",
        fixLabel: "Access review",
      });
    }
  }
  return out;
}

/** Waiting longer than expected. */
export function findBottlenecks(policies: PolicyView[], now: Date, thresholdDays: number): HealthFinding[] {
  const limit = now.getTime() - thresholdDays * 86_400_000;
  return policies
    .filter((p) => p.pending > 0 && p.oldestPendingAt && new Date(p.oldestPendingAt).getTime() < limit)
    .map((p) => ({
      id: `slow:${p.key}`,
      severity: "warning" as const,
      title: `${p.name}: waiting more than ${thresholdDays} days`,
      detail: `${p.pending} waiting; the oldest since ${p.oldestPendingAt!.slice(0, 10)}.`,
      policyKey: p.key,
      fixHref: null,
      fixLabel: null,
    }));
}
