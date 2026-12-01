import "dotenv/config"
import { PrismaPg } from "@prisma/adapter-pg"

import { PrismaClient } from "../generated/prisma/client"

import { permissions, roleTemplates, type RoleTemplate } from "./access-catalog"

/**
 * Synchronizes permission catalog and role templates.
 *
 * Run after pulling access-model changes:
 *   npm run seed:access
 *
 * Then assign roles in Administration → Access (or via position
 * systemRoleCode). Existing HR_ADMINISTRATOR grants that previously
 * included payroll are revoked on re-seed.
 */

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error("DATABASE_URL is not configured.")
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
  log: ["error", "warn"],
})

const organizationId = "org-q-nxus-main"

async function upsertRole(template: RoleTemplate) {
  return prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: template.code,
      },
    },
    update: {
      name: template.name,
      description: template.description,
      isSystem: true,
      isActive: true,
    },
    create: {
      organizationId,
      code: template.code,
      name: template.name,
      description: template.description,
      isSystem: true,
      isActive: true,
    },
  })
}

/** Grant listed permissions and remove any extras for this role. */
async function syncRolePermissions(
  roleId: string,
  codes: readonly string[],
) {
  const desired = await prisma.permission.findMany({
    where: {
      code: { in: [...codes] },
      isActive: true,
    },
    select: { id: true, code: true },
  })

  const desiredIds = new Set(desired.map((permission) => permission.id))

  for (const permission of desired) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId,
        permissionId: permission.id,
      },
    })
  }

  const existing = await prisma.rolePermission.findMany({
    where: { roleId },
    select: { permissionId: true },
  })

  const staleIds = existing
    .map((entry) => entry.permissionId)
    .filter((permissionId) => !desiredIds.has(permissionId))

  if (staleIds.length > 0) {
    await prisma.rolePermission.deleteMany({
      where: {
        roleId,
        permissionId: { in: staleIds },
      },
    })
  }
}

async function main() {
  for (const permission of permissions) {
    await prisma.permission.upsert({
      where: {
        code: permission.code,
      },
      update: {
        name: permission.name,
        moduleKey: permission.moduleKey,
        isActive: true,
      },
      create: {
        code: permission.code,
        name: permission.name,
        moduleKey: permission.moduleKey,
        isActive: true,
      },
    })
  }

  for (const template of roleTemplates) {
    const role = await upsertRole(template)
    await syncRolePermissions(role.id, template.permissionCodes)
  }

  const adminRole = await prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "SYSTEM_ADMINISTRATOR",
      },
    },
    update: {
      name: "System Administrator",
      description: "Full platform administration access.",
      isSystem: true,
      isActive: true,
    },
    create: {
      organizationId,
      code: "SYSTEM_ADMINISTRATOR",
      name: "System Administrator",
      description: "Full platform administration access.",
      isSystem: true,
      isActive: true,
    },
  })

  // SYSTEM_ADMINISTRATOR has no runtime bypass (capability checks read grants
  // only), so it must hold an explicit grant for every active permission —
  // including every catalog code above. Insert-only: existing grants are kept.
  const allPermissions = await prisma.permission.findMany({
    where: {
      isActive: true,
    },
    select: {
      id: true,
    },
  })

  for (const permission of allPermissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId: adminRole.id,
        permissionId: permission.id,
      },
    })
  }

  console.log(
    "Access roles and permissions synchronized.",
    `Templates: ${roleTemplates.map((role) => role.code).join(", ")}, SYSTEM_ADMINISTRATOR.`,
  )
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
