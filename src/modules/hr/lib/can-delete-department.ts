/**
 * Pure guard for department hard delete.
 *
 * A department is deleted only when nothing uses it and nobody has ever
 * worked in it. The delete never removes or rewrites other records: job
 * history, contracts, positions in use, registry records and stock issues all
 * keep the department, so each of them stops the delete with a plain reason.
 * A department that is no longer needed can be switched off instead.
 */

export type DepartmentPositionBlocker = {
  title: string;
  /** Plain reasons from the position delete check. */
  reasons: string[];
};

export type DepartmentDeletionInput = {
  name: string;
  /** People whose record says they are in this department now. */
  currentEmployeeCount?: number;
  /** Job history rows (current or past) in this department. */
  assignmentCount?: number;
  /** Job changes moving people into or out of this department. */
  jobChangeCount?: number;
  employmentContractCount?: number;
  employmentRecordCount?: number;
  childDepartmentCount?: number;
  /** Positions in this department that fail the position delete check. */
  positionBlockers?: DepartmentPositionBlocker[];
  /** Positions in other departments that name this one as their sub-department. */
  subDepartmentPositionCount?: number;
  registryRecordCount?: number;
  registryActionCount?: number;
  registryReferenceTypeCount?: number;
  stockIssueCount?: number;
  stockItemCount?: number;
  responsibleAssetCount?: number;
  assetRoleCount?: number;
  assetGrantCount?: number;
  policyCount?: number;
};

export type DepartmentDeletionResult =
  | { allowed: true }
  | { allowed: false; reason: string; blockers: string[] };

export const SWITCH_OFF_DEPARTMENT_HINT =
  "If the department is no longer used, switch it off instead: Edit department and untick “Department is active”.";

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function isAre(count: number): string {
  return count === 1 ? "is" : "are";
}

export function departmentDeletionBlockers(input: DepartmentDeletionInput): string[] {
  const blockers: string[] = [];
  const n = (value: number | undefined) => value ?? 0;

  if (n(input.currentEmployeeCount) > 0) {
    const count = n(input.currentEmployeeCount);
    blockers.push(`${plural(count, "person", "people")} ${isAre(count)} in this department now. Move them to another department first.`);
  }
  if (n(input.assignmentCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.assignmentCount), "job history entry", "job history entries")}, and job history is kept.`);
  }
  if (n(input.jobChangeCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.jobChangeCount), "job change")} moving people in or out.`);
  }
  if (n(input.employmentContractCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.employmentContractCount), "employment contract")}.`);
  }
  if (n(input.employmentRecordCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.employmentRecordCount), "employment record")}.`);
  }
  if (n(input.childDepartmentCount) > 0) {
    blockers.push(`It has ${plural(n(input.childDepartmentCount), "sub-department")} inside it. Move or delete those first.`);
  }

  const positions = input.positionBlockers ?? [];
  if (positions.length > 0) {
    const listed = positions
      .slice(0, 5)
      .map((position) => `“${position.title}” (${position.reasons.join("; ")})`)
      .join(", ");
    const more = positions.length > 5 ? ` and ${positions.length - 5} more` : "";
    blockers.push(
      `This department still has ${plural(positions.length, "position")} in use: ${listed}${more}. Move or remove ${positions.length === 1 ? "it" : "them"} first.`,
    );
  }

  if (n(input.subDepartmentPositionCount) > 0) {
    blockers.push(`It is the sub-department of ${plural(n(input.subDepartmentPositionCount), "position")} in other departments.`);
  }
  if (n(input.registryRecordCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.registryRecordCount), "registry record")}.`);
  }
  if (n(input.registryActionCount) > 0) {
    blockers.push(`It owns ${plural(n(input.registryActionCount), "registry follow-up")}.`);
  }
  if (n(input.registryReferenceTypeCount) > 0) {
    blockers.push(`It is an issuing department on ${plural(n(input.registryReferenceTypeCount), "registry reference type")}.`);
  }
  if (n(input.stockIssueCount) > 0) {
    blockers.push(`Stock was issued to this department ${plural(n(input.stockIssueCount), "time")}.`);
  }
  if (n(input.stockItemCount) > 0) {
    blockers.push(`It is the responsible department for ${plural(n(input.stockItemCount), "stock item")}.`);
  }
  if (n(input.responsibleAssetCount) > 0) {
    blockers.push(`It is responsible for ${plural(n(input.responsibleAssetCount), "asset")}.`);
  }
  if (n(input.assetRoleCount) > 0) {
    blockers.push(`It has ${plural(n(input.assetRoleCount), "asset custodian role")}.`);
  }
  if (n(input.assetGrantCount) > 0) {
    blockers.push(`It is named on ${plural(n(input.assetGrantCount), "asset access grant")}.`);
  }
  if (n(input.policyCount) > 0) {
    blockers.push(`It has ${plural(n(input.policyCount), "policy", "policies")} of its own.`);
  }

  return blockers;
}

export function canDeleteDepartment(input: DepartmentDeletionInput): DepartmentDeletionResult {
  const blockers = departmentDeletionBlockers(input);
  if (blockers.length === 0) return { allowed: true };
  return {
    allowed: false,
    blockers,
    reason: `“${input.name}” cannot be deleted. ${blockers.join(" ")} ${SWITCH_OFF_DEPARTMENT_HINT}`,
  };
}
