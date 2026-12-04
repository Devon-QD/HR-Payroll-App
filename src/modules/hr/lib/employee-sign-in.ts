import { isBoardMember } from "@/src/modules/hr/lib/staff-only";

/**
 * Whether a person gets a sign-in account, given what HR has entered.
 *
 * Owner decision (4 Dec 2026): a person may be added without an email. They
 * have no sign-in until HR adds a personal email, which then creates one.
 * Board members never get a sign-in (owner decision, 2 Dec 2026).
 */
export type EmployeeSignInPlan =
  /** Board member: payroll only, never a sign-in. */
  | "board"
  /** No personal email yet: no sign-in until HR adds one. */
  | "no-email"
  /** Already has a sign-in account; the email is kept in sync with it. */
  | "has-account"
  /** Has a personal email but no account yet: create one now. */
  | "create";

export function planEmployeeSignIn(input: {
  workforceCategory: string | null | undefined;
  personalEmail: string | null | undefined;
  hasUser: boolean;
}): EmployeeSignInPlan {
  if (isBoardMember(input.workforceCategory)) {
    return "board";
  }
  if (input.hasUser) {
    return "has-account";
  }
  return input.personalEmail?.trim() ? "create" : "no-email";
}

/** Staff (not Board) with no sign-in account: the record shows a note. */
export function lacksSignIn(input: {
  workforceCategory: string | null | undefined;
  hasUser: boolean;
}): boolean {
  return !isBoardMember(input.workforceCategory) && !input.hasUser;
}

export const NO_SIGN_IN_NOTE =
  "No sign-in yet: add an email to give them access.";
