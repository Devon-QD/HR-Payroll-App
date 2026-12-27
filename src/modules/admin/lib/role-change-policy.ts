import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const SYSTEM_ADMINISTRATOR_ROLE_CODE = "SYSTEM_ADMINISTRATOR";
/** Role catalogue §2.4 #12 — platform level, split out of SYSTEM_ADMINISTRATOR. */
export const SUPER_ADMINISTRATOR_ROLE_CODE = "SUPER_ADMINISTRATOR";
/** Role catalogue §2.4 #11 — organisation configuration, users and roles. */
export const ADMINISTRATOR_ROLE_CODE = "ADMINISTRATOR";

export const SUPER_ADMINISTRATOR_DENIED =
  "Only a super administrator can assign or remove the Super Administrator role. A system administrator may assign the first one when no active super administrator exists.";

type PolicyActor = Pick<
  UserCapabilities,
  "userId" | "permissions" | "roleCodes" | "isSystemAdmin"
>;

/**
 * Super administrator assignment: a super administrator, or — first-time
 * bootstrap only — a system administrator while no active super
 * administrator exists. `isSystemAdmin` is false when MFA withholds
 * privileged access, so a session without a second factor never qualifies.
 */
export function superAdministratorChangeDeniedReason(input: {
  actor: PolicyActor;
  targetUserId: string;
  activeSuperAdministratorCount: number;
}): string | null {
  const { actor } = input;

  if (!actor.isSystemAdmin) {
    return SUPER_ADMINISTRATOR_DENIED;
  }

  if (actor.roleCodes.includes(SUPER_ADMINISTRATOR_ROLE_CODE)) {
    if (input.targetUserId === actor.userId) {
      return "You can't change your own Super Administrator role. Ask another super administrator.";
    }
    return null;
  }

  if (
    actor.roleCodes.includes(SYSTEM_ADMINISTRATOR_ROLE_CODE) &&
    input.activeSuperAdministratorCount === 0
  ) {
    return null;
  }

  return SUPER_ADMINISTRATOR_DENIED;
}

/**
 * Returns an error message when `actor` may not save changes to a role.
 * Nobody widens their own access by editing a role they hold, and only an
 * administrator can put permissions on a role that they don't hold
 * themselves. System administrators already hold everything.
 */
export function roleEditDeniedReason(input: {
  actor: PolicyActor;
  /** Null for a new role. */
  roleCode: string | null;
  currentPermissionCodes: readonly string[];
  nextPermissionCodes: readonly string[];
}): string | null {
  const { actor } = input;
  if (actor.isSystemAdmin) return null;
  if (input.roleCode && actor.roleCodes.includes(input.roleCode)) {
    return "You hold this role, so you can't change it yourself. Ask another administrator.";
  }
  if (actor.roleCodes.includes(ADMINISTRATOR_ROLE_CODE)) return null;
  const allowed = new Set([...actor.permissions, ...input.currentPermissionCodes]);
  const added = input.nextPermissionCodes.filter((code) => !allowed.has(code));
  return added.length > 0
    ? `You can't add permissions you don't hold yourself (${added.slice(0, 3).join(", ")}${added.length > 3 ? "…" : ""}). Ask an administrator.`
    : null;
}

/**
 * Returns an error message when `actor` may not grant/revoke `role`.
 * System (and super) administrators may change any role except Super
 * Administrator, which has its own gate. Administrators (§2.4 #11) manage
 * other people's roles without the permission ceiling, but not their own
 * roles and never System Administrator. Others may not touch their own
 * roles, the SYSTEM_ADMINISTRATOR role, or roles carrying permissions they
 * lack.
 */
export function roleChangeDeniedReason(input: {
  actor: PolicyActor;
  targetUserId: string;
  roleCode: string;
  rolePermissionCodes: readonly string[];
  /** Required when `roleCode` is SUPER_ADMINISTRATOR (bootstrap check). */
  activeSuperAdministratorCount?: number;
  /** The role is switched off, so it gives no access. */
  roleIsRetired?: boolean;
}): string | null {
  const { actor } = input;

  // Taking away a retired role changes nobody's access, and nobody can still
  // act as a retired Super Administrator, so its own gate would never open.
  if (input.roleIsRetired && actor.isSystemAdmin) {
    return null;
  }

  if (input.roleCode === SUPER_ADMINISTRATOR_ROLE_CODE) {
    return superAdministratorChangeDeniedReason({
      actor,
      targetUserId: input.targetUserId,
      // Unknown count fails closed (no bootstrap).
      activeSuperAdministratorCount:
        input.activeSuperAdministratorCount ?? Number.POSITIVE_INFINITY,
    });
  }

  if (actor.isSystemAdmin) {
    return null;
  }

  if (input.targetUserId === actor.userId) {
    return "You can't change your own roles. Ask another administrator.";
  }

  if (input.roleCode === SYSTEM_ADMINISTRATOR_ROLE_CODE) {
    return "Only a system administrator can grant or revoke the System Administrator role.";
  }

  if (actor.roleCodes.includes(ADMINISTRATOR_ROLE_CODE)) {
    return null;
  }

  const held = new Set(actor.permissions);
  const missing = input.rolePermissionCodes.filter((code) => !held.has(code));

  if (missing.length > 0) {
    return `This role includes permissions you don't hold (${missing
      .slice(0, 3)
      .join(", ")}${missing.length > 3 ? "…" : ""}), so you can't assign or revoke it.`;
  }

  return null;
}
