import { prisma } from "@/lib/prisma";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type AccessUserRoleSummary = {
  id: string;
  name: string;
  code: string;
};

export type AccessUserListItem = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  isActive: boolean;
  lastLoginAt: Date | null;
  roleCount: number;
  roles: AccessUserRoleSummary[];
};

export type AccessRoleListItem = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  updatedAt: Date;
  /** People with an open account who hold it now, by name. */
  holders: { id: string; name: string }[];
};

export type PermissionOption = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  moduleKey: string;
};

export type RoleRecord = {
  id: string;
  organizationId: string | null;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  updatedAt: Date;
  permissionIds: string[];
};

export type RoleTemplateOption = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissionIds: string[];
};

async function getOrganizationId(): Promise<string | null> {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  return organization?.id ?? null;
}

export async function getAccessAdministration(): Promise<{
  users: AccessUserListItem[];
  roles: AccessRoleListItem[];
}> {
  const organizationId = await getOrganizationId();

  if (!organizationId) {
    return {
      users: [],
      roles: [],
    };
  }

  const [users, roles] = await Promise.all([
    prisma.user.findMany({
      where: {
        organizationId,
      },
      orderBy: [
        {
          lastName: "asc",
        },
        {
          firstName: "asc",
        },
      ],
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        isActive: true,
        lastLoginAt: true,
        roles: {
          where: {
            status: {
              in: ["ACTIVE", "PENDING"],
            },
            // A retired role gives no access, so it is not one of theirs.
            role: { isActive: true },
          },
          orderBy: {
            role: {
              name: "asc",
            },
          },
          select: {
            role: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
    }),

    prisma.role.findMany({
      where: {
        OR: [
          {
            organizationId,
          },
          {
            organizationId: null,
          },
        ],
      },
      orderBy: [
        {
          isSystem: "desc",
        },
        {
          name: "asc",
        },
      ],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        isSystem: true,
        isActive: true,
        updatedAt: true,
        users: {
          where: {
            ...effectiveUserRoleWhere(),
            // System roles are shared; count only this organisation's people.
            user: { organizationId, isActive: true },
          },
          orderBy: { user: { firstName: "asc" } },
          select: { user: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    }),
  ]);

  return {
    users: users.map((user) => {
      const roleSummaries = user.roles.map((assignment) => ({
        id: assignment.role.id,
        name: assignment.role.name,
        code: assignment.role.code,
      }));

      return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: user.status,
        isActive: user.isActive,
        lastLoginAt: user.lastLoginAt,
        roleCount: roleSummaries.length,
        roles: roleSummaries,
      };
    }),

    roles: roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      isActive: role.isActive,
      updatedAt: role.updatedAt,
      // Someone can hold a role twice (by hand and from their position).
      holders: [
        ...new Map(
          role.users.map(({ user }) => [
            user.id,
            { id: user.id, name: `${user.firstName} ${user.lastName}`.trim() },
          ]),
        ).values(),
      ],
    })),
  };
}

export async function getRole(id: string): Promise<RoleRecord | null> {
  const organizationId = await getOrganizationId();
  if (!organizationId) {
    return null;
  }

  // Own roles plus the shared system roles; never another organisation's.
  const role = await prisma.role.findFirst({
    where: {
      id,
      OR: [{ organizationId }, { organizationId: null }],
    },
    select: {
      id: true,
      organizationId: true,
      code: true,
      name: true,
      description: true,
      isSystem: true,
      isActive: true,
      updatedAt: true,
      permissions: {
        select: {
          permissionId: true,
        },
      },
    },
  });

  if (!role) {
    return null;
  }

  return {
    id: role.id,
    organizationId: role.organizationId,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isActive: role.isActive,
    updatedAt: role.updatedAt,
    permissionIds: role.permissions.map(
      (permission) => permission.permissionId,
    ),
  };
}

export async function getPermissionOptions(): Promise<PermissionOption[]> {
  return prisma.permission.findMany({
    where: {
      isActive: true,
    },
    orderBy: [
      {
        moduleKey: "asc",
      },
      {
        name: "asc",
      },
    ],
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      moduleKey: true,
    },
  });
}

/** Roles that can seed a new custom role (system + custom templates). */
export async function getRoleTemplates(): Promise<RoleTemplateOption[]> {
  const organizationId = await getOrganizationId();

  if (!organizationId) {
    return [];
  }

  const roles = await prisma.role.findMany({
    where: {
      isActive: true,
      OR: [
        {
          organizationId,
        },
        {
          organizationId: null,
        },
      ],
    },
    orderBy: [
      {
        isSystem: "desc",
      },
      {
        name: "asc",
      },
    ],
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      isSystem: true,
      permissions: {
        select: {
          permissionId: true,
        },
      },
    },
  });

  return roles.map((role) => ({
    id: role.id,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    permissionIds: role.permissions.map((entry) => entry.permissionId),
  }));
}

export type RoleProfileRecord = {
  id: string;
  organizationId: string | null;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  permissions: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    moduleKey: string;
  }[];
  assignments: {
    id: string;
    status: string;
    effectiveFrom: Date;
    effectiveUntil: Date | null;
    user: {
      id: string;
      firstName: string;
      lastName: string;
      email: string;
      isActive: boolean;
    };
  }[];
};

export async function getRoleProfile(
  id: string,
): Promise<RoleProfileRecord | null> {
  const organizationId = await getOrganizationId();
  if (!organizationId) {
    return null;
  }

  // Own roles plus the shared system roles; never another organisation's.
  const role = await prisma.role.findFirst({
    where: {
      id,
      OR: [{ organizationId }, { organizationId: null }],
    },
    select: {
      id: true,
      organizationId: true,
      code: true,
      name: true,
      description: true,
      isSystem: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      permissions: {
        orderBy: {
          permission: {
            name: "asc",
          },
        },
        select: {
          permission: {
            select: {
              id: true,
              code: true,
              name: true,
              description: true,
              moduleKey: true,
            },
          },
        },
      },
      users: {
        // System roles are shared; list only this organisation's people.
        where: {
          user: {
            organizationId,
          },
        },
        orderBy: {
          assignedAt: "desc",
        },
        select: {
          id: true,
          status: true,
          effectiveFrom: true,
          effectiveUntil: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!role) {
    return null;
  }

  return {
    id: role.id,
    organizationId: role.organizationId,
    code: role.code,
    name: role.name,
    description: role.description,
    isSystem: role.isSystem,
    isActive: role.isActive,
    createdAt: role.createdAt,
    updatedAt: role.updatedAt,
    permissions: role.permissions.map((assignment) => assignment.permission),
    assignments: role.users,
  };
}
