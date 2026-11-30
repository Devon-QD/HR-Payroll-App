import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const SYSTEM_ADMINISTRATOR_ROLE_CODE = "SYSTEM_ADMINISTRATOR";

/**
 * Returns an error message when `actor` may not grant/revoke `role`.
 * System admins may do anything. Others may not touch their own roles, the
 * SYSTEM_ADMINISTRATOR role, or roles carrying permissions they lack.
 */
export function roleChangeDeniedReason(input: {
  actor: UserCapabilities;
  targetUserId: string;
  roleCode: string;
  rolePermissionCodes: readonly string[];
}): string | null {
  const { actor } = input;

  if (actor.isSystemAdmin) {
    return null;
  }

  if (input.targetUserId === actor.userId) {
    return "You can't change your own roles. Ask another administrator.";
  }

  if (input.roleCode === SYSTEM_ADMINISTRATOR_ROLE_CODE) {
    return "Only a system administrator can grant or revoke the System Administrator role.";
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
