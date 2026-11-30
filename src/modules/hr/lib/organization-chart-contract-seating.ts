/**
 * Org-chart seating prefers the live employment contract's position over a
 * stale EmployeeAssignment / Employee.positionId cache. Reporting overrides
 * still come from the current assignment row.
 */

import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";

export type ChartAssignmentHolderSource = {
  assignmentId: string;
  assignmentPositionId: string | null;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  preferredName: string | null;
  isActing: boolean;
  assignmentType: string;
  startDate: string;
  reportsToPositionId: string | null;
};

export type ChartLiveContractSeat = {
  employeeId: string;
  positionId: string | null;
  jobTitle: string;
  jobDescriptionTitle: string | null;
  positionTitle: string | null;
};

export type ChartSeatedHolder = ChartAssignmentHolderSource & {
  /** Position node the chart should show this person under. */
  effectivePositionId: string | null;
  /** Title used for role-band coloring / labels when the seat is known. */
  effectivePositionTitle: string | null;
  /** True when live contract position disagrees with the current assignment. */
  contractSeatMismatch: boolean;
};

export type ChartContractSeatMismatch = {
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  assignmentPositionId: string | null;
  assignmentPositionTitle: string | null;
  contractPositionId: string;
  contractPositionTitle: string | null;
  effectiveTitle: string | null;
};

/**
 * Map each current assignment to one effective chart seat from the live
 * contract (when present). Does not invent a second seat for one employee.
 */
export function seatHoldersByLiveContract(input: {
  assignments: ChartAssignmentHolderSource[];
  contractsByEmployeeId: Map<string, ChartLiveContractSeat>;
  positionTitleById: Map<string, string>;
}): {
  holdersByPositionId: Map<string, ChartSeatedHolder[]>;
  unseated: ChartSeatedHolder[];
  mismatches: ChartContractSeatMismatch[];
} {
  const holdersByPositionId = new Map<string, ChartSeatedHolder[]>();
  const unseated: ChartSeatedHolder[] = [];
  const mismatches: ChartContractSeatMismatch[] = [];

  for (const assignment of input.assignments) {
    const contract = input.contractsByEmployeeId.get(assignment.employeeId);
    const contractPositionId = contract?.positionId ?? null;
    const assignmentPositionId = assignment.assignmentPositionId;
    const effectivePositionId = contractPositionId ?? assignmentPositionId;
    const contractSeatMismatch = Boolean(
      contractPositionId &&
        assignmentPositionId &&
        contractPositionId !== assignmentPositionId,
    );

    const assignmentPositionTitle = assignmentPositionId
      ? (input.positionTitleById.get(assignmentPositionId) ?? null)
      : null;
    const contractPositionTitle = contractPositionId
      ? (input.positionTitleById.get(contractPositionId) ??
        contract?.positionTitle ??
        null)
      : (contract?.positionTitle ?? null);

    const effectivePositionTitle =
      resolveEmployeePositionTitle({
        jobDescriptionTitle: contract?.jobDescriptionTitle,
        assignmentPositionTitle: effectivePositionId
          ? (input.positionTitleById.get(effectivePositionId) ?? null)
          : assignmentPositionTitle,
        positionTitle: contractPositionTitle,
        contractJobTitle: contract?.jobTitle,
      }) ??
      (effectivePositionId
        ? (input.positionTitleById.get(effectivePositionId) ?? null)
        : null);

    const seated: ChartSeatedHolder = {
      ...assignment,
      effectivePositionId,
      effectivePositionTitle,
      contractSeatMismatch,
    };

    if (contractSeatMismatch && contractPositionId) {
      mismatches.push({
        employeeId: assignment.employeeId,
        employeeName: assignment.employeeName,
        employeeNumber: assignment.employeeNumber,
        assignmentPositionId,
        assignmentPositionTitle,
        contractPositionId,
        contractPositionTitle,
        effectiveTitle: effectivePositionTitle,
      });
    }

    if (!effectivePositionId) {
      unseated.push(seated);
      continue;
    }

    const bucket = holdersByPositionId.get(effectivePositionId) ?? [];
    bucket.push(seated);
    holdersByPositionId.set(effectivePositionId, bucket);
  }

  return { holdersByPositionId, unseated, mismatches };
}
