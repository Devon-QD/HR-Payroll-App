import { UserAccountStatus } from "@/generated/prisma/enums";

/**
 * Statuses that may hold a session. `status` is the source of truth; the
 * legacy `isActive` flag must also be true (it is kept in sync on save).
 */
const SIGN_IN_ALLOWED_STATUSES: ReadonlySet<UserAccountStatus> = new Set([
  UserAccountStatus.ACTIVE,
  UserAccountStatus.INVITED,
]);

export function isSignInAllowed(user: {
  isActive: boolean;
  status: UserAccountStatus;
}): boolean {
  return user.isActive && SIGN_IN_ALLOWED_STATUSES.has(user.status);
}

/** `isActive` value implied by an admin-selected status. */
export function isActiveForStatus(status: UserAccountStatus): boolean {
  return SIGN_IN_ALLOWED_STATUSES.has(status);
}
