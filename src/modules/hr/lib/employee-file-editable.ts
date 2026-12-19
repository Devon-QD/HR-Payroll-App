export const EMPLOYEE_FILE_FROZEN_MESSAGE =
  "This employee's file is locked because they are leaving, so it can't be changed. Ask HR if a correction is needed.";

export function isEmployeeFileFrozen(
  fileFrozenAt: Date | string | null | undefined,
): boolean {
  return fileFrozenAt != null;
}
