export const LEAVE_REQUEST_OUTSIDE_ORGANIZATION_MESSAGE =
  "We couldn't find this leave request. It may have been deleted — refresh the page.";

export const OWN_LEAVE_APPROVE_DENIED_MESSAGE =
  "You cannot approve your own leave request.";

export const OWN_LEAVE_ACKNOWLEDGE_DENIED_MESSAGE =
  "You cannot acknowledge your own leave request.";

export type LeaveActorOrganization = {
  organizationId?: string | null;
  employee?: { organizationId: string } | null;
};

export type LeaveOrganizationAssert =
  | { ok: true }
  | { ok: false; message: string };

/** Employee org wins, then the user account org. Same order as leave delete. */
export function resolveActorOrganizationId(
  actor: LeaveActorOrganization,
): string | null {
  return actor.employee?.organizationId ?? actor.organizationId ?? null;
}

/**
 * Same-organization gate for a leave request loaded by id.
 * A missing actor organization fails closed.
 */
export function assertLeaveRequestSameOrganization(
  requestOrganizationId: string,
  actorOrganizationId: string | null | undefined,
): LeaveOrganizationAssert {
  if (!actorOrganizationId || requestOrganizationId !== actorOrganizationId) {
    return {
      ok: false,
      message: LEAVE_REQUEST_OUTSIDE_ORGANIZATION_MESSAGE,
    };
  }

  return { ok: true };
}

/** True when the signed-in user is the employee the request belongs to. */
export function isActorOwnLeaveRequest(
  actorEmployeeId: string | null | undefined,
  requestEmployeeId: string,
): boolean {
  return Boolean(actorEmployeeId) && actorEmployeeId === requestEmployeeId;
}
