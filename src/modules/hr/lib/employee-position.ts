/**
 * Display title for an employee. The attached job description title is the
 * live label; org Position and contract snapshots are fallbacks.
 */
export function resolveEmployeePositionTitle(input: {
  jobDescriptionTitle?: string | null;
  assignmentPositionTitle?: string | null;
  positionTitle?: string | null;
  /** Historical snapshot — last resort when no live Position or JD is set */
  contractJobTitle?: string | null;
}): string | null {
  const fromJobDescription = input.jobDescriptionTitle?.trim() || null;
  if (fromJobDescription) {
    return fromJobDescription;
  }

  const fromAssignment = input.assignmentPositionTitle?.trim() || null;
  if (fromAssignment) {
    return fromAssignment;
  }

  const fromPosition = input.positionTitle?.trim() || null;
  if (fromPosition) {
    return fromPosition;
  }

  return input.contractJobTitle?.trim() || null;
}

export const currentActiveJobDescriptionTitleSelect = {
  where: {
    isCurrent: true,
    status: "ACTIVE" as const,
  },
  take: 1,
  orderBy: {
    effectiveFrom: "desc" as const,
  },
  select: {
    title: true,
  },
};

export function attachedJobDescriptionTitle(input: {
  contractTitle?: string | null;
  assignmentTitle?: string | null;
  positionTitle?: string | null;
}): string | null {
  return (
    input.contractTitle?.trim() ||
    input.assignmentTitle?.trim() ||
    input.positionTitle?.trim() ||
    null
  );
}
