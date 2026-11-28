/**
 * Groups payroll readiness blockers into fix-forward buckets with deep links.
 */

export type ReadinessFixForwardGroupId =
  | "banking"
  | "identity"
  | "compensation"
  | "other";

export type ReadinessFixForwardGroup = {
  id: ReadinessFixForwardGroupId;
  label: string;
  description: string;
  /** Hub / import path for bulk remediation when applicable. */
  bulkHref: string | null;
  bulkLabel: string | null;
  issue: string;
  count: number;
  employeeIds: string[];
  /** Primary per-person fix path (payroll setup). */
  sampleFixHref: string | null;
};

const BANKING_ISSUE_MATCHERS = [
  /payment instruction/i,
  /bank \/ institution/i,
  /account number/i,
  /account holder/i,
  /account type/i,
  /savings or chequing/i,
];

const IDENTITY_ISSUE_MATCHERS = [/nis number/i, /bir number/i];

const COMPENSATION_ISSUE_MATCHERS = [/base salary/i, /no base salary/i];

function classifyIssue(issue: string): ReadinessFixForwardGroupId {
  if (BANKING_ISSUE_MATCHERS.some((pattern) => pattern.test(issue))) {
    return "banking";
  }
  if (IDENTITY_ISSUE_MATCHERS.some((pattern) => pattern.test(issue))) {
    return "identity";
  }
  if (COMPENSATION_ISSUE_MATCHERS.some((pattern) => pattern.test(issue))) {
    return "compensation";
  }
  return "other";
}

const GROUP_META: Record<
  ReadinessFixForwardGroupId,
  {
    label: string;
    description: string;
    bulkHref: string | null;
    bulkLabel: string | null;
  }
> = {
  banking: {
    label: "Banking / payment instructions",
    description:
      "Missing or incomplete payment destinations for bank transfer payees.",
    bulkHref: "/payroll/payment-instructions/import",
    bulkLabel: "Bulk import payment instructions",
  },
  identity: {
    label: "Statutory identity",
    description: "NIS (and related) identifiers required for readiness.",
    bulkHref: null,
    bulkLabel: null,
  },
  compensation: {
    label: "Compensation",
    description: "Contract base salary required when a contract is on file.",
    bulkHref: null,
    bulkLabel: null,
  },
  other: {
    label: "Other blockers",
    description: "Setup issues that need a per-person fix.",
    bulkHref: null,
    bulkLabel: null,
  },
};

export function employeePayrollSetupHref(employeeId: string): string {
  return `/payroll/employees/${employeeId}`;
}

/**
 * Collapse blocked rows into issue-grouped fix-forward buckets.
 * Same issue text across people becomes one group with a count.
 */
export function buildReadinessFixForwardGroups(
  rows: Array<{
    employeeId: string;
    isReady: boolean;
    blockingIssues: string[];
  }>,
): ReadinessFixForwardGroup[] {
  const blocked = rows.filter(
    (row) => !row.isReady && row.blockingIssues.length > 0,
  );
  if (blocked.length === 0) {
    return [];
  }

  type Acc = {
    id: ReadinessFixForwardGroupId;
    issue: string;
    employeeIds: string[];
  };
  const byKey = new Map<string, Acc>();

  for (const row of blocked) {
    for (const issue of row.blockingIssues) {
      const id = classifyIssue(issue);
      const key = `${id}::${issue}`;
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.employeeIds.includes(row.employeeId)) {
          existing.employeeIds.push(row.employeeId);
        }
      } else {
        byKey.set(key, {
          id,
          issue,
          employeeIds: [row.employeeId],
        });
      }
    }
  }

  const order: ReadinessFixForwardGroupId[] = [
    "banking",
    "identity",
    "compensation",
    "other",
  ];

  return [...byKey.values()]
    .map((entry) => {
      const meta = GROUP_META[entry.id];
      const firstId = entry.employeeIds[0] ?? null;
      return {
        id: entry.id,
        label: meta.label,
        description: meta.description,
        bulkHref: meta.bulkHref,
        bulkLabel: meta.bulkLabel,
        issue: entry.issue,
        count: entry.employeeIds.length,
        employeeIds: entry.employeeIds,
        sampleFixHref: firstId ? employeePayrollSetupHref(firstId) : null,
      };
    })
    .sort((a, b) => {
      const orderDiff = order.indexOf(a.id) - order.indexOf(b.id);
      if (orderDiff !== 0) return orderDiff;
      return b.count - a.count || a.issue.localeCompare(b.issue);
    });
}

export function isBankingReadinessIssue(issue: string): boolean {
  return classifyIssue(issue) === "banking";
}
