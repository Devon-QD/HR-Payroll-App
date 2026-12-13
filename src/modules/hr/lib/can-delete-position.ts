/**
 * Pure guard for position hard delete.
 * Soft artifacts (job descriptions, unused reporting overrides) can cascade
 * when the caller confirms an explicit cascade path — never silently.
 */

export type PositionDeletionInput = {
  title: string;
  isChartUnit?: boolean;
  chartGroup?: string | null;
  currentAssignmentCount: number;
  seatedEmployeeCount: number;
  jobDescriptionCount: number;
  directReportCount: number;
  leaveAcknowledgementCount: number;
  employmentContractCount: number;
  leaveApprovalStepCount: number;
  appraisalCount?: number;
  /** Relationships, signing authorities, groups, workflow stages and signatures. */
  governanceLinkCount?: number;
  /** Assignments that override reports-to to this seat (safe to clear). */
  assignmentReportingOverrideCount?: number;
};

export type CascadeRemoval = {
  key: "jobDescriptions" | "assignmentReportingOverrides";
  count: number;
  /** Human-readable line for confirm / success, e.g. "1 job description". */
  label: string;
};

export type PositionDeletionResult =
  | { allowed: true; cascade: CascadeRemoval[] }
  | { allowed: false; reason: string; blockers: string[] };

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function buildPositionDeleteCascade(
  input: Pick<
    PositionDeletionInput,
    "jobDescriptionCount" | "assignmentReportingOverrideCount"
  >,
): CascadeRemoval[] {
  const cascade: CascadeRemoval[] = [];

  if (input.jobDescriptionCount > 0) {
    cascade.push({
      key: "jobDescriptions",
      count: input.jobDescriptionCount,
      label: pluralize(input.jobDescriptionCount, "job description"),
    });
  }

  const overrideCount = input.assignmentReportingOverrideCount ?? 0;
  if (overrideCount > 0) {
    cascade.push({
      key: "assignmentReportingOverrides",
      count: overrideCount,
      label: pluralize(
        overrideCount,
        "assignment reporting override pointing here (will be cleared)",
        "assignment reporting overrides pointing here (will be cleared)",
      ),
    });
  }

  return cascade;
}

export function formatPositionDeleteConfirmMessage(
  title: string,
  cascade: CascadeRemoval[],
): string {
  if (cascade.length === 0) {
    return [
      `Permanently delete position “${title}”?`,
      "",
      "Delete is blocked when employees are assigned, other positions report here, or leave/contract history references this seat. Prefer deactivating positions that should stay in history.",
      "",
      "This cannot be undone.",
    ].join("\n");
  }

  const lines = cascade.map((item) => {
    if (item.key === "assignmentReportingOverrides") {
      return `• ${item.label}`;
    }

    return `• ${item.label} will be permanently deleted`;
  });

  return [
    `Permanently delete position “${title}” and related draft artifacts?`,
    "",
    "This will also remove:",
    ...lines,
    "",
    "Still blocked (use deactivate instead): seated employees, positions that report here, leave acknowledgements, contracts, or appraisals tied to this seat.",
    "",
    "This cannot be undone.",
  ].join("\n");
}

export function formatPositionDeleteSuccessMessage(
  title: string,
  cascade: CascadeRemoval[],
): string {
  if (cascade.length === 0) {
    return `Position “${title}” deleted.`;
  }

  const removed = cascade.map((item) => item.label).join("; ");
  return `Position “${title}” deleted (also removed: ${removed}).`;
}

export function canDeletePosition(
  input: PositionDeletionInput,
): PositionDeletionResult {
  if (input.isChartUnit) {
    return {
      allowed: false,
      reason: "Synthetic chart units cannot be deleted.",
      blockers: ["Chart unit (Board)"],
    };
  }

  const blockers: string[] = [];

  if (input.currentAssignmentCount > 0) {
    blockers.push(
      pluralize(input.currentAssignmentCount, "current assignment"),
    );
  }

  if (input.seatedEmployeeCount > 0) {
    blockers.push(
      `${pluralize(input.seatedEmployeeCount, "employee")} seated on this position`,
    );
  }

  if (input.directReportCount > 0) {
    blockers.push(
      `${pluralize(input.directReportCount, "position")} report to this seat — reassign their reports-to first`,
    );
  }

  if (input.leaveAcknowledgementCount > 0) {
    blockers.push(
      `${pluralize(input.leaveAcknowledgementCount, "leave acknowledgement")} reference this position`,
    );
  }

  if (input.employmentContractCount > 0) {
    blockers.push(
      `${pluralize(input.employmentContractCount, "employment contract")} reference this position`,
    );
  }

  if (input.leaveApprovalStepCount > 0) {
    blockers.push(
      `${pluralize(input.leaveApprovalStepCount, "leave approval step")} reference this position`,
    );
  }

  if ((input.appraisalCount ?? 0) > 0) {
    blockers.push(
      `${pluralize(input.appraisalCount ?? 0, "appraisal")} linked via assignments/JDs`,
    );
  }

  if ((input.governanceLinkCount ?? 0) > 0) {
    blockers.push(
      `${pluralize(input.governanceLinkCount ?? 0, "approval relationship, authority, workflow or signature", "approval relationships, authorities, workflows or signatures")} use this position`,
    );
  }

  if (blockers.length > 0) {
    return {
      allowed: false,
      reason: `Cannot delete “${input.title}”: ${blockers.join("; ")}. Prefer deactivating the position if it should remain in history.`,
      blockers,
    };
  }

  return {
    allowed: true,
    cascade: buildPositionDeleteCascade(input),
  };
}
