export function resolveAttachedJobDescription<T>(input: {
  contractJobDescription: T | null;
  assignmentJobDescription: T | null;
  positionJobDescription: T | null;
}): T | null {
  return (
    input.contractJobDescription ??
    input.assignmentJobDescription ??
    input.positionJobDescription
  );
}

export function jobDescriptionHasDocumentBody(input: {
  summary?: string | null;
  positionPurpose?: string | null;
  qualifications?: string | null;
  requiredExperience?: string | null;
  workingConditions?: string | null;
  decisionMakingAuthority?: string | null;
  knowledgeSkillsAbilities?: string | null;
  confidentiality?: string | null;
  criteria?: unknown[] | null;
}): boolean {
  if ((input.criteria?.length ?? 0) > 0) {
    return true;
  }

  return Boolean(
    input.summary?.trim() ||
      input.positionPurpose?.trim() ||
      input.qualifications?.trim() ||
      input.requiredExperience?.trim() ||
      input.workingConditions?.trim() ||
      input.decisionMakingAuthority?.trim() ||
      input.knowledgeSkillsAbilities?.trim() ||
      input.confidentiality?.trim(),
  );
}

export function resolveEmployeeJobDescriptionDocument<T>(input: {
  contractJobDescription: T | null;
  assignmentJobDescription: T | null;
  positionJobDescription: T | null;
  catalogJobDescription: T | null;
  hasBody: (value: T) => boolean;
}): T | null {
  const ranked = [
    input.contractJobDescription,
    input.assignmentJobDescription,
    input.positionJobDescription,
    input.catalogJobDescription,
  ];

  return (
    ranked.find((item): item is T => Boolean(item) && input.hasBody(item)) ??
    ranked.find((item): item is T => Boolean(item)) ??
    null
  );
}

/**
 * Current JD is contract-period scoped. Without an ACTIVE current contract,
 * do not fall back to assignment, position, or catalog documents.
 */
export function resolveLiveContractJobDescriptionDocument<T>(input: {
  hasLiveContract: boolean;
  contractJobDescription: T | null;
  catalogJobDescription: T | null;
  hasBody: (value: T) => boolean;
}): T | null {
  if (!input.hasLiveContract) {
    return null;
  }

  return resolveEmployeeJobDescriptionDocument({
    contractJobDescription: input.contractJobDescription,
    assignmentJobDescription: null,
    positionJobDescription: null,
    catalogJobDescription: input.catalogJobDescription,
    hasBody: input.hasBody,
  });
}

export function formatJobDescriptionOptionLabel(input: {
  title: string;
  positionTitle: string;
  departmentName: string;
  versionNumber: number;
}): string {
  const title = input.title.trim() || input.positionTitle;
  const positionPart =
    title.toLowerCase() === input.positionTitle.trim().toLowerCase()
      ? ""
      : ` · ${input.positionTitle}`;

  return `${title}${positionPart} · ${input.departmentName} · v${input.versionNumber}`;
}
