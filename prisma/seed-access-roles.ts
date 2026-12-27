import "dotenv/config"
import { createHash } from "node:crypto"
import { PrismaPg } from "@prisma/adapter-pg"

import { PrismaClient } from "../generated/prisma/client"

import {
  allRoleTemplates,
  permissions,
  type RoleTemplate,
} from "./access-catalog"

/**
 * Synchronizes permission catalog and role templates.
 *
 * Run after pulling access-model changes:
 *   npm run seed:access
 *
 * Then assign roles in Administration → Access (or via position
 * systemRoleCode).
 *
 * ADDITIVE ONLY (owner rule: never overwrite existing data). Existing roles
 * keep their name, description and isActive (a retired legacy role is never
 * reactivated) and no grant is ever removed. Retired roles missing from the
 * database are created switched off. A template's grants are written
 * when its role row is first created; role-catalogue (§2.4) templates also
 * receive any missing catalogue grants on later runs.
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

/** Same deterministic id as migration 20261201160000_role_catalogue_templates. */
function catalogueRoleId(code: string): string {
  return `role_${createHash("md5")
    .update(`${organizationId}:${code}`)
    .digest("hex")
    .slice(0, 24)}`
}

/** Create the role when missing; never update an existing row. */
async function ensureRole(
  template: RoleTemplate,
): Promise<{ id: string; created: boolean }> {
  const existing = await prisma.role.findUnique({
    where: {
      organizationId_code: {
        organizationId,
        code: template.code,
      },
    },
    select: { id: true },
  })

  if (existing) {
    return { id: existing.id, created: false }
  }

  const created = await prisma.role.create({
    data: {
      ...(template.legacy ? {} : { id: catalogueRoleId(template.code) }),
      organizationId,
      code: template.code,
      name: template.name,
      description: template.description,
      isSystem: true,
      // A new install starts with the roles on offer only; the retired ones
      // are there for restored history, switched off.
      isActive: !template.legacy && !template.retired,
    },
    select: { id: true },
  })

  return { id: created.id, created: true }
}

/** Insert-only: grant listed permissions; never remove existing grants. */
async function grantRolePermissions(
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
}

async function main() {
  for (const permission of permissions) {
    await prisma.permission.upsert({
      where: {
        code: permission.code,
      },
      // Existing permission rows keep their current values.
      update: {},
      create: {
        code: permission.code,
        name: permission.name,
        moduleKey: permission.moduleKey,
        isActive: true,
      },
    })
  }

  for (const template of allRoleTemplates) {
    const role = await ensureRole(template)
    // Legacy templates' grants are frozen once the role exists.
    if (role.created || !template.legacy) {
      await grantRolePermissions(role.id, template.permissionCodes)
    }
  }

  const adminRole = await prisma.role.upsert({
    where: {
      organizationId_code: {
        organizationId,
        code: "SYSTEM_ADMINISTRATOR",
      },
    },
    // Existing row kept as-is.
    update: {},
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
    `Templates: ${allRoleTemplates.map((role) => role.code).join(", ")}, SYSTEM_ADMINISTRATOR.`,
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
