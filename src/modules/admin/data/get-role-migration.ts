import { prisma } from "@/lib/prisma";
import { catalogueRoleCodes } from "@/prisma/access-catalog";
import {
  countActiveSuperAdministrators,
} from "@/src/modules/admin/lib/privilege-ceiling";
import {
  catalogueRoleName,
  detectSeparationOfDutiesConflict,
  legacyRoleRetirementImpact,
  proposeCatalogueRoles,
  RETIRABLE_LEGACY_ROLE_CODES,
  type ActiveAssignment,
  type RetirementImpact,
  type SodConflict,
} from "@/src/modules/admin/lib/role-catalogue-migration";
import {
  superAdministratorChangeDeniedReason,
  SUPER_ADMINISTRATOR_ROLE_CODE,
} from "@/src/modules/admin/lib/role-change-policy";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";

export type RoleMigrationUserRow = {
  userId: string;
  name: string;
  email: string;
  currentRoles: { code: string; name: string; source: string }[];
  /** Proposed catalogue roles to add (pre-ticked). */
  proposed: { code: string; name: string; because: string[] }[];
  alreadyHeld: string[];
  untouched: string[];
  notes: { legacyCode: string; note: string }[];
  /** Conflict if every proposed role is approved. */
  sodConflict: SodConflict | null;
};

export type RoleMigrationRetirementRow = RetirementImpact & {
  roleId: string;
  roleName: string;
  isActive: boolean;
  dependentUserNames: string[];
  positionSourcedUserNames: string[];
};

export type RoleMigrationData = {
  users: RoleMigrationUserRow[];
  /** Catalogue roles available in this organisation (code → name). */
  catalogueRoles: { code: string; name: string }[];
  missingCatalogueRoles: string[];
  retirement: RoleMigrationRetirementRow[];
  activeSuperAdministratorCount: number;
  /** False once Super Administrator is retired: nothing to say about it. */
  superAdministratorInUse: boolean;
  /** Why the viewer cannot assign Super Administrator, or null. */
  superAdministratorDeniedReason: string | null;
};

export async function getRoleMigrationData(input: {
  organizationId: string;
  actor: UserCapabilities;
}): Promise<RoleMigrationData> {
  const { organizationId } = input;

  const [users, roles, positions, activeSuperAdministratorCount] =
    await Promise.all([
      prisma.user.findMany({
        where: { organizationId, isActive: true, archivedAt: null },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          roles: {
            where: { ...effectiveUserRoleWhere(), role: { isActive: true } },
            select: {
              source: true,
              role: { select: { code: true, name: true } },
            },
          },
        },
      }),
      prisma.role.findMany({
        where: { organizationId },
        select: { id: true, code: true, name: true, isActive: true },
      }),
      prisma.position.findMany({
        where: {
          isActive: true,
          systemRoleCode: { in: RETIRABLE_LEGACY_ROLE_CODES },
          department: { organizationId },
        },
        select: { systemRoleCode: true },
      }),
      countActiveSuperAdministrators(organizationId),
    ]);

  const roleByCode = new Map(roles.map((role) => [role.code, role]));
  const catalogueRoles = catalogueRoleCodes
    .map((code) => roleByCode.get(code))
    .filter((role): role is NonNullable<typeof role> => Boolean(role?.isActive))
    .map((role) => ({ code: role.code, name: role.name }));
  const missingCatalogueRoles = catalogueRoleCodes.filter(
    (code) => !roleByCode.get(code)?.isActive,
  );

  const userRows: RoleMigrationUserRow[] = users.map((user) => {
    const codes = user.roles.map((assignment) => assignment.role.code);
    const proposal = proposeCatalogueRoles(codes);
    const proposed = proposal.add
      .filter((item) => roleByCode.get(item.code)?.isActive)
      .map((item) => ({
        code: item.code,
        name: roleByCode.get(item.code)?.name ?? catalogueRoleName(item.code),
        because: item.because,
      }));

    return {
      userId: user.id,
      name: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      currentRoles: user.roles
        .map((assignment) => ({
          code: assignment.role.code,
          name: assignment.role.name,
          source: assignment.source,
        }))
        .sort((a, b) => a.code.localeCompare(b.code)),
      proposed,
      alreadyHeld: proposal.alreadyHeld,
      untouched: proposal.untouched,
      notes: proposal.notes,
      sodConflict: detectSeparationOfDutiesConflict([
        ...codes,
        ...proposed.map((item) => item.code),
      ]),
    };
  });

  const nameByUser = new Map(userRows.map((row) => [row.userId, row.name]));
  const assignments: ActiveAssignment[] = users.flatMap((user) =>
    user.roles.map((assignment) => ({
      userId: user.id,
      userIsActive: true,
      roleCode: assignment.role.code,
      source: assignment.source,
    })),
  );

  const retirement: RoleMigrationRetirementRow[] = RETIRABLE_LEGACY_ROLE_CODES
    .map((code) => roleByCode.get(code))
    .filter((role): role is NonNullable<typeof role> => Boolean(role))
    .map((role) => {
      const impact = legacyRoleRetirementImpact({
        legacyCode: role.code,
        assignments,
        linkedPositionCount: positions.filter(
          (position) => position.systemRoleCode === role.code,
        ).length,
        // Position sync now grants SUPERVISOR and drops LEAVE_APPROVER once it
        // is retired, so it no longer blocks retirement. Holders without
        // SUPERVISOR yet still count as dependants.
        autoGrantedByPositionSync: false,
      });
      const toNames = (ids: string[]) =>
        ids.map((id) => nameByUser.get(id) ?? id);

      return {
        ...impact,
        canRetire: impact.canRetire && role.isActive,
        roleId: role.id,
        roleName: role.name,
        isActive: role.isActive,
        dependentUserNames: toNames(impact.dependentUsers),
        positionSourcedUserNames: toNames(impact.positionSourcedUsers),
      };
    });

  return {
    users: userRows,
    catalogueRoles,
    missingCatalogueRoles,
    retirement,
    activeSuperAdministratorCount,
    superAdministratorInUse: Boolean(
      roleByCode.get(SUPER_ADMINISTRATOR_ROLE_CODE)?.isActive,
    ),
    superAdministratorDeniedReason: roleByCode.get(SUPER_ADMINISTRATOR_ROLE_CODE)
      ? superAdministratorChangeDeniedReason({
          actor: input.actor,
          targetUserId: "",
          activeSuperAdministratorCount,
        })
      : "The Super Administrator role is not set up yet.",
  };
}
