/**
 * Employee hire / exit workspace — onboarding + offboarding checklist home.
 * Prefer this over Overview `#lifecycle` (panel removed from Overview).
 */
export function employeeLifecycleHref(
  employeeId: string,
  hash?: "lifecycle" | "onboarding" | "offboarding",
): string {
  const base = `/people/employees/${employeeId}/lifecycle`;
  return hash ? `${base}#${hash}` : base;
}

/**
 * Employment / onboarding start SoT: current contract `startDate` when present,
 * otherwise `employee.hireDate`. Keep these aligned on INITIAL contracts.
 */
export function resolveEmploymentStartDate(input: {
  hireDate: string | null | undefined;
  contractStartDate: string | null | undefined;
}): string | null {
  const contract = input.contractStartDate?.trim() || null;
  if (contract) return contract;
  const hire = input.hireDate?.trim() || null;
  return hire;
}
