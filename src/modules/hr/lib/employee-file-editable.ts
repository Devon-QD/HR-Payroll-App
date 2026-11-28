export const EMPLOYEE_FILE_FROZEN_MESSAGE =
  "This employee file is frozen for offboarding.";

export function isEmployeeFileFrozen(
  fileFrozenAt: Date | string | null | undefined,
): boolean {
  return fileFrozenAt != null;
}
