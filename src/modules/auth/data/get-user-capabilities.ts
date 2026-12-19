import { requestCache } from "@/src/lib/request-memo";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import {
  isMfaRequiredFor,
  isPrivilegedPermission,
  mfaGraceEndsAt,
  resolveMfaEnrolmentStatus,
  type MfaEnrolmentStatus,
} from "@/src/modules/auth/lib/mfa-policy";
import {
  aggregatePermissionsFromRoles,
  collectRoleCodes,
  isEmployeeOnlyAccess,
  isHrAdministrator,
  isSystemAdministrator,
} from "@/src/modules/auth/lib/role-capabilities";

export type UserCapabilities = {
  userId: string;
  employeeId: string | null;
  permissions: string[];
  roleCodes: string[];
  isSystemAdmin: boolean;
  isHrAdmin: boolean;
  isEmployeeOnly: boolean;
  /**
   * Two-step verification for the signed-in session. `null` when the
   * capabilities belong to another user (no session context).
   */
  mfa: {
    required: boolean;
    enrolled: boolean;
    status: MfaEnrolmentStatus;
    graceEndsAt: Date | null;
    /** True when privileged permissions are withheld until MFA is set up. */
    privilegedAccessWithheld: boolean;
  } | null;
  can: (permission: string) => boolean;
  canAny: (...permissions: string[]) => boolean;
};

async function loadUserCapabilities(
  userId?: string,
): Promise<UserCapabilities | null> {
  // Prefer the cached session user so layout + page share one DB round-trip.
  const sessionUser = await getCurrentUser();
  const current =
    userId && sessionUser?.id !== userId
      ? await prisma.user.findUnique({
          where: {
            id: userId,
          },
          select: {
            id: true,
            employeeId: true,
            isActive: true,
          },
        })
      : sessionUser;

  if (!current?.isActive) {
    return null;
  }

  const assignments = await prisma.userRole.findMany({
    where: {
      userId: current.id,
      ...effectiveUserRoleWhere(),
      role: {
        isActive: true,
      },
    },
    select: {
      role: {
        select: {
          code: true,
          permissions: {
            select: {
              permission: {
                select: {
                  code: true,
                  isActive: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const grants = assignments.map((item) => ({
    roleCode: item.role.code,
    permissionCodes: item.role.permissions
      .filter((entry) => entry.permission.isActive)
      .map((entry) => entry.permission.code),
  }));

  const roleCodes = collectRoleCodes(grants);
  const grantedPermissions = aggregatePermissionsFromRoles(grants);

  // MFA enforcement (fail closed): a user whose roles require MFA keeps only
  // non-privileged permissions when the enrolment grace period has lapsed,
  // or when an enrolled account's session never passed a second factor.
  let mfa: UserCapabilities["mfa"] = null;
  let permissions = grantedPermissions;

  if (sessionUser && current.id === sessionUser.id) {
    // Organisation switch off (testing): nobody is required to use it.
    const required =
      isMfaRequiredFor({ roleCodes, permissions: grantedPermissions }) &&
      (await isMfaEnforced(sessionUser.organizationId));
    const status = resolveMfaEnrolmentStatus({
      required,
      enrolled: sessionUser.mfaEnrolled,
      graceStartedAt: sessionUser.mfaGraceStartedAt,
    });
    const withheld =
      required &&
      (status === "blocked" ||
        (sessionUser.mfaEnrolled && !sessionUser.sessionMfaVerifiedAt));

    if (withheld) {
      permissions = grantedPermissions.filter(
        (code) => !isPrivilegedPermission(code),
      );
    }

    mfa = {
      required,
      enrolled: sessionUser.mfaEnrolled,
      status,
      graceEndsAt: mfaGraceEndsAt(sessionUser.mfaGraceStartedAt),
      privilegedAccessWithheld: withheld,
    };
  }

  const isSystemAdmin =
    isSystemAdministrator(roleCodes) && !mfa?.privilegedAccessWithheld;
  const isHrAdmin = isHrAdministrator(roleCodes);

  return {
    userId: current.id,
    employeeId: current.employeeId,
    permissions,
    roleCodes,
    isSystemAdmin,
    isHrAdmin,
    isEmployeeOnly: isEmployeeOnlyAccess(roleCodes, permissions),
    mfa,
    // No role short-circuit: SYSTEM_ADMINISTRATOR holds explicit grants.
    can(permission: string) {
      return permissions.includes(permission);
    },
    canAny(...required: string[]) {
      return required.some((permission) => permissions.includes(permission));
    },
  };
}

/**
 * Deduped per React request. Prefer calling without args so layout + pages
 * share the same cache entry as the root layout session path.
 */
export const getUserCapabilities = requestCache(
  async (userId?: string): Promise<UserCapabilities | null> =>
    loadUserCapabilities(userId),
);

export async function requireCapability(
  ...permissions: string[]
): Promise<UserCapabilities> {
  // Session + must-change-password gate before capability checks.
  await assertSession();

  const capabilities = await getUserCapabilities();

  if (!capabilities) {
    throw new Error("Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.");
  }

  if (permissions.length > 0 && !capabilities.canAny(...permissions)) {
    throw new Error("You don't have access to do this. Ask an administrator if you need it.");
  }

  return capabilities;
}

export async function requireActor(...permissions: string[]): Promise<
  | {
      ok: true;
      actor: UserCapabilities;
    }
  | {
      ok: false;
      message: string;
    }
> {
  try {
    const actor = await requireCapability(...permissions);
    return {
      ok: true,
      actor,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "You don't have access to do this. Ask an administrator if you need it.",
    };
  }
}
