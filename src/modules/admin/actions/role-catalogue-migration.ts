"use server";

import { revalidatePath } from "next/cache";

import { RoleAssignmentStatus, UserRoleSource } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { countActiveSuperAdministrators } from "@/src/modules/admin/lib/privilege-ceiling";
import {
  detectSeparationOfDutiesConflict,
  legacyRoleRetirementImpact,
  parseAssignmentSelections,
  RETIRABLE_LEGACY_ROLE_CODES,
  ROLE_CATALOGUE_MIGRATION_REASON,
  type ActiveAssignment,
} from "@/src/modules/admin/lib/role-catalogue-migration";
import {
  roleChangeDeniedReason,
  SUPER_ADMINISTRATOR_ROLE_CODE,
} from "@/src/modules/admin/lib/role-change-policy";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type RoleMigrationActionState = {
  status: "idle" | "success" | "error";
  message: string;
  /** Per-line problems (denied, SoD) shown under the form. */
  details?: string[];
  /** True when the only problem is an unacknowledged SoD warning. */
  needsSodAcknowledgement?: boolean;
};

const MIGRATION_PATH = "/administration/access/role-migration";

class AbortMigration extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
    readonly needsSodAcknowledgement = false,
  ) {
    super(message);
  }
}

/**
 * Approve the reviewed proposals: ADDS the ticked catalogue roles (source
 * MANUAL, reason "Role catalogue migration"). Never revokes or edits an
 * existing assignment. All-or-nothing: any denied line or unacknowledged
 * separation-of-duties conflict aborts the whole batch.
 */
export async function approveRoleCatalogueMigration(
  _previous: RoleMigrationActionState,
  formData: FormData,
): Promise<RoleMigrationActionState> {
  const actor = await requireActor("identity.role.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  // Step-up: role changes need MFA within the last 15 minutes.
  const stepUp = await requireRecentMfa({ next: MIGRATION_PATH });
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const selections = parseAssignmentSelections(
    formData.getAll("assign").filter((value): value is string =>
      typeof value === "string",
    ),
  );
  if (selections.length === 0) {
    return { status: "error", message: "Tick at least one role to add." };
  }

  const acknowledgeSod = formData.get("acknowledgeSod") === "on";
  const organizationId = await requireSessionOrganizationId();
  const metadata = await getAuditRequestMetadata(formData);

  try {
    const added = await prisma.$transaction(async (transaction) => {
      const userIds = [...new Set(selections.map((item) => item.userId))];
      const roleCodes = [...new Set(selections.map((item) => item.roleCode))];

      const [users, roles] = await Promise.all([
        transaction.user.findMany({
          where: { id: { in: userIds }, organizationId, isActive: true },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            roles: {
              where: {
                status: {
                  in: [RoleAssignmentStatus.ACTIVE, RoleAssignmentStatus.PENDING],
                },
              },
              select: {
                status: true,
                effectiveFrom: true,
                effectiveUntil: true,
                role: { select: { id: true, code: true, isActive: true } },
              },
            },
          },
        }),
        transaction.role.findMany({
          where: { organizationId, code: { in: roleCodes }, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            permissions: {
              where: { permission: { isActive: true } },
              select: { permission: { select: { code: true } } },
            },
          },
        }),
      ]);

      const userById = new Map(users.map((user) => [user.id, user]));
      const roleByCode = new Map(roles.map((role) => [role.code, role]));
      let superCount = await countActiveSuperAdministrators(
        organizationId,
        transaction,
      );

      const problems: string[] = [];
      const toCreate: {
        userId: string;
        userName: string;
        role: (typeof roles)[number];
        superBootstrap: boolean;
      }[] = [];
      const finalCodes = new Map<string, Set<string>>();

      for (const user of users) {
        const now = new Date();
        finalCodes.set(
          user.id,
          new Set(
            user.roles
              .filter(
                (assignment) =>
                  assignment.role.isActive &&
                  assignment.effectiveFrom <= now &&
                  (!assignment.effectiveUntil || assignment.effectiveUntil >= now),
              )
              .map((assignment) => assignment.role.code),
          ),
        );
      }

      for (const selection of selections) {
        const user = userById.get(selection.userId);
        const role = roleByCode.get(selection.roleCode);
        const userName = user
          ? `${user.firstName} ${user.lastName}`.trim()
          : selection.userId;

        if (!user) {
          problems.push(`${userName}: user not found or inactive.`);
          continue;
        }
        if (!role) {
          problems.push(`${userName}: role ${selection.roleCode} is not available.`);
          continue;
        }
        if (user.roles.some((assignment) => assignment.role.id === role.id)) {
          // Already active or pending — nothing to add (idempotent).
          continue;
        }

        const isSuper = role.code === SUPER_ADMINISTRATOR_ROLE_CODE;
        const denied = roleChangeDeniedReason({
          actor: actor.actor,
          targetUserId: user.id,
          roleCode: role.code,
          rolePermissionCodes: role.permissions.map(
            (entry) => entry.permission.code,
          ),
          activeSuperAdministratorCount: superCount,
        });
        if (denied) {
          problems.push(`${userName} → ${role.name}: ${denied}`);
          continue;
        }

        const superBootstrap =
          isSuper && !actor.actor.roleCodes.includes(SUPER_ADMINISTRATOR_ROLE_CODE);
        if (isSuper) {
          superCount += 1;
        }

        toCreate.push({ userId: user.id, userName, role, superBootstrap });
        finalCodes.get(user.id)!.add(role.code);
      }

      if (problems.length > 0) {
        throw new AbortMigration(
          "Nothing was added. Fix or untick these lines and approve again.",
          problems,
        );
      }

      const touchedUsers = new Set(toCreate.map((item) => item.userId));
      const conflicts = [...touchedUsers]
        .map((userId) => {
          const conflict = detectSeparationOfDutiesConflict([
            ...finalCodes.get(userId)!,
          ]);
          return conflict
            ? {
                userId,
                userName: toCreate.find((item) => item.userId === userId)!
                  .userName,
                conflict,
              }
            : null;
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      if (conflicts.length > 0 && !acknowledgeSod) {
        throw new AbortMigration(
          "Nothing was added. Separation-of-duties warning: tick the acknowledgement to approve anyway, or untick one of the roles.",
          conflicts.map((item) => `${item.userName}: ${item.conflict.message}`),
          true,
        );
      }

      const conflictUsers = new Set(conflicts.map((item) => item.userId));
      const createdIds: string[] = [];

      for (const item of toCreate) {
        const assignment = await transaction.userRole.create({
          data: {
            userId: item.userId,
            roleId: item.role.id,
            status: RoleAssignmentStatus.ACTIVE,
            effectiveFrom: new Date(),
            reason: ROLE_CATALOGUE_MIGRATION_REASON,
            source: UserRoleSource.MANUAL,
          },
        });
        createdIds.push(assignment.id);

        await recordAuditEvent(transaction, {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "identity",
          action: item.superBootstrap
            ? "ASSIGN_SUPER_ADMINISTRATOR_BOOTSTRAP"
            : item.role.code === SUPER_ADMINISTRATOR_ROLE_CODE
              ? "ASSIGN_SUPER_ADMINISTRATOR"
              : "ASSIGN_ROLE",
          entityType: "UserRole",
          entityId: assignment.id,
          description: `Role catalogue migration: assigned ${item.role.name} to ${item.userName}.`,
          newValues: {
            userId: item.userId,
            roleId: item.role.id,
            roleCode: item.role.code,
            status: assignment.status,
            effectiveFrom: assignment.effectiveFrom,
            reason: assignment.reason,
            source: assignment.source,
            roleCatalogueMigration: true,
            separationOfDutiesAcknowledged: conflictUsers.has(item.userId),
            superAdministratorBootstrap: item.superBootstrap,
            stepUpVerified: true,
          },
          ...metadata,
        });
      }

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "identity",
        action: "ROLE_CATALOGUE_MIGRATION_APPROVED",
        entityType: "RoleCatalogueMigration",
        entityId: null,
        description: `Role catalogue migration approved: ${createdIds.length} role assignment(s) added for ${touchedUsers.size} user(s).`,
        newValues: {
          assignmentIds: createdIds,
          added: toCreate.map((item) => ({
            userId: item.userId,
            roleCode: item.role.code,
          })),
          separationOfDutiesAcknowledged: conflicts.map((item) => ({
            userId: item.userId,
            preparerRoles: item.conflict.preparerRoles,
            approverRoles: item.conflict.approverRoles,
          })),
        },
        ...metadata,
      });

      return { count: createdIds.length, users: touchedUsers.size };
    });

    revalidatePath(MIGRATION_PATH);
    revalidatePath("/administration/access");

    return {
      status: "success",
      message:
        added.count === 0
          ? "Nothing to add — everyone already holds the ticked roles."
          : `Added ${added.count} role assignment(s) for ${added.users} user(s). Existing roles were not changed.`,
    };
  } catch (error: unknown) {
    if (error instanceof AbortMigration) {
      return {
        status: "error",
        message: error.message,
        details: error.details,
        needsSodAcknowledgement: error.needsSodAcknowledgement,
      };
    }
    console.error("Role catalogue migration failed:", error);
    return {
      status: "error",
      message: "The roles could not be added. Nothing was changed.",
    };
  }
}

/**
 * Retire (deactivate) a legacy role: sets `isActive = false` on that one
 * role row. Never deletes the role, its grants or any assignment, so history
 * and audit stay intact. Refused while any active user depends on the role
 * alone, while a position links it, or while position sync grants it.
 */
export async function retireLegacyRole(
  _previous: RoleMigrationActionState,
  formData: FormData,
): Promise<RoleMigrationActionState> {
  const actor = await requireActor("identity.role.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const stepUp = await requireRecentMfa({ next: MIGRATION_PATH });
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const roleCode = String(formData.get("roleCode") ?? "").trim();
  const confirmation = String(formData.get("confirmCode") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();

  if (!RETIRABLE_LEGACY_ROLE_CODES.includes(roleCode)) {
    return { status: "error", message: "Only replaced built-in roles can be retired here." };
  }
  if (confirmation !== roleCode) {
    return {
      status: "error",
      message: `Type ${roleCode} exactly to confirm.`,
    };
  }
  if (reason.length < 10) {
    return { status: "error", message: "Give a reason (at least 10 characters)." };
  }

  const organizationId = await requireSessionOrganizationId();
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      const role = await transaction.role.findFirst({
        where: { organizationId, code: roleCode },
        select: {
          id: true,
          code: true,
          name: true,
          isActive: true,
          permissions: {
            where: { permission: { isActive: true } },
            select: { permission: { select: { code: true } } },
          },
        },
      });

      if (!role) {
        throw new AbortMigration("That role does not exist in this organisation.");
      }
      if (!role.isActive) {
        throw new AbortMigration(`${role.name} is already retired.`);
      }

      const denied = roleChangeDeniedReason({
        actor: actor.actor,
        targetUserId: "",
        roleCode: role.code,
        rolePermissionCodes: role.permissions.map((entry) => entry.permission.code),
        activeSuperAdministratorCount: await countActiveSuperAdministrators(
          organizationId,
          transaction,
        ),
      });
      if (denied) {
        throw new AbortMigration(denied);
      }

      const [assignmentRows, linkedPositionCount] = await Promise.all([
        transaction.userRole.findMany({
          where: {
            ...effectiveUserRoleWhere(),
            role: { isActive: true, organizationId },
            user: { organizationId, isActive: true },
          },
          select: {
            userId: true,
            source: true,
            role: { select: { code: true } },
          },
        }),
        transaction.position.count({
          where: {
            isActive: true,
            systemRoleCode: role.code,
            department: { organizationId },
          },
        }),
      ]);

      const assignments: ActiveAssignment[] = assignmentRows.map((row) => ({
        userId: row.userId,
        userIsActive: true,
        roleCode: row.role.code,
        source: row.source,
      }));

      const impact = legacyRoleRetirementImpact({
        legacyCode: role.code,
        assignments,
        linkedPositionCount,
        // Position sync grants SUPERVISOR now (v0.10.1); holders without it
        // still count as dependants, so this no longer blocks retirement.
        autoGrantedByPositionSync: false,
      });

      if (!impact.canRetire) {
        throw new AbortMigration(
          `${role.name} cannot be retired yet.`,
          impact.blockers,
        );
      }

      await transaction.role.update({
        where: { id: role.id },
        data: { isActive: false },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "identity",
        action: "RETIRE_ROLE",
        entityType: "Role",
        entityId: role.id,
        description: `Retired legacy role ${role.name} (${role.code}) after the role catalogue migration. ${reason}`,
        oldValues: { isActive: true },
        newValues: {
          isActive: false,
          reason,
          replacements: [...impact.replacements],
          holdersStillAssigned: impact.holders.length,
          stepUpVerified: true,
        },
        ...metadata,
      });
    });

    revalidatePath(MIGRATION_PATH);
    revalidatePath("/administration/access");

    return {
      status: "success",
      message: `${roleCode} retired. Its assignments and history are kept; it no longer grants access.`,
    };
  } catch (error: unknown) {
    if (error instanceof AbortMigration) {
      return { status: "error", message: error.message, details: error.details };
    }
    console.error("Unable to retire legacy role:", error);
    return { status: "error", message: "The role could not be retired." };
  }
}
