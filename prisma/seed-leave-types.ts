import "dotenv/config"

import { PrismaPg } from "@prisma/adapter-pg"

import {
  LeaveAccrualMethod,
  LeaveTypeCategory,
  PrismaClient,
} from "../generated/prisma/client"

const connectionString = process.env.DATABASE_URL

if (!connectionString) {
  throw new Error("DATABASE_URL is required.")
}

const adapter = new PrismaPg({
  connectionString,
})

const prisma = new PrismaClient({
  adapter,
})

async function main() {
  const organization =
    await prisma.organization.findFirst({
      orderBy: {
        createdAt: "asc",
      },
      select: {
        id: true,
        name: true,
      },
    })

  if (!organization) {
    throw new Error(
      "Create an organization before seeding leave types.",
    )
  }

  const vacation = await prisma.leaveType.upsert({
    where: {
      organizationId_code: {
        organizationId: organization.id,
        code: "VAC",
      },
    },
    update: {
      name: "Vacation Leave",
      description:
        "Paid annual vacation leave available to eligible employees.",
      category: LeaveTypeCategory.VACATION,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: false,
      minimumNoticeDays: 7,
      allowsHalfDay: true,
      carryForwardAllowed: true,
      carryForwardLimit: 10,
      sortOrder: 10,
      isSystem: true,
      isActive: true,
    },
    create: {
      organizationId: organization.id,
      code: "VAC",
      name: "Vacation Leave",
      description:
        "Paid annual vacation leave available to eligible employees.",
      category: LeaveTypeCategory.VACATION,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: false,
      minimumNoticeDays: 7,
      allowsHalfDay: true,
      carryForwardAllowed: true,
      carryForwardLimit: 10,
      sortOrder: 10,
      isSystem: true,
    },
  })

  const sick = await prisma.leaveType.upsert({
    where: {
      organizationId_code: {
        organizationId: organization.id,
        code: "SICK",
      },
    },
    update: {
      name: "Sick Leave",
      description:
        "Leave used when an employee is unable to work because of illness or injury.",
      category: LeaveTypeCategory.SICK,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: true,
      documentRequiredAfter: 2,
      minimumNoticeDays: 0,
      allowsHalfDay: true,
      carryForwardAllowed: false,
      sortOrder: 20,
      isSystem: true,
      isActive: true,
    },
    create: {
      organizationId: organization.id,
      code: "SICK",
      name: "Sick Leave",
      description:
        "Leave used when an employee is unable to work because of illness or injury.",
      category: LeaveTypeCategory.SICK,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: true,
      documentRequiredAfter: 2,
      minimumNoticeDays: 0,
      allowsHalfDay: true,
      carryForwardAllowed: false,
      sortOrder: 20,
      isSystem: true,
    },
  })

  // Sick leave: a medical certificate for one absence longer than 2 days
  // (requests next to each other count as one). Added only when the type
  // has no document rules yet, so rules an administrator changed are kept.
  const sickRuleCount = await prisma.leaveDocumentRule.count({
    where: { leaveTypeId: sick.id },
  })
  if (sickRuleCount === 0) {
    const certificate = await prisma.leaveDocumentKind.findFirst({
      where: { organizationId: organization.id, name: "Medical certificate" },
      select: { id: true },
    })
    await prisma.leaveDocumentRule.create({
      data: {
        leaveTypeId: sick.id,
        kind: "CONTINUOUS_OVER",
        days: 2,
        dayBasis: "CHARGEABLE",
        documentKindId: certificate?.id ?? null,
      },
    })
  }

  // Personal leave is a contract-year allowance that slices vacation when
  // personalDays are set on the contract. Entitlement comes from the contract
  // leave-year rows — do not seed a universal annual rule.
  await prisma.leaveType.upsert({
    where: {
      organizationId_code: {
        organizationId: organization.id,
        code: "PERSONAL",
      },
    },
    update: {
      name: "Personal Leave",
      description:
        "Personal leave drawn from vacation entitlement when the contract year sets a personal allowance.",
      category: LeaveTypeCategory.PERSONAL,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: false,
      minimumNoticeDays: 0,
      allowsHalfDay: true,
      carryForwardAllowed: false,
      sortOrder: 15,
      isSystem: true,
      isActive: true,
    },
    create: {
      organizationId: organization.id,
      code: "PERSONAL",
      name: "Personal Leave",
      description:
        "Personal leave drawn from vacation entitlement when the contract year sets a personal allowance.",
      category: LeaveTypeCategory.PERSONAL,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: false,
      minimumNoticeDays: 0,
      allowsHalfDay: true,
      carryForwardAllowed: false,
      sortOrder: 15,
      isSystem: true,
    },
  })

  const currentYear = new Date().getUTCFullYear()
  const effectiveFrom = new Date(
    `${currentYear}-01-01T00:00:00.000Z`,
  )

  const rules = [
    {
      leaveTypeId: vacation.id,
      name: "Standard Vacation Entitlement",
      annualEntitlement: 15,
    },
    {
      leaveTypeId: sick.id,
      name: "Standard Sick Leave Entitlement",
      annualEntitlement: 14,
    },
  ]

  for (const rule of rules) {
    const existing =
      await prisma.leaveEntitlementRule.findFirst({
        where: {
          organizationId: organization.id,
          leaveTypeId: rule.leaveTypeId,
          name: rule.name,
          effectiveFrom,
        },
        select: {
          id: true,
        },
      })

    if (existing) {
      await prisma.leaveEntitlementRule.update({
        where: {
          id: existing.id,
        },
        data: {
          annualEntitlement:
            rule.annualEntitlement,
          accrualMethod:
            LeaveAccrualMethod.ANNUAL_GRANT,
          prorateFirstYear: true,
          prorateFinalYear: true,
          isActive: true,
        },
      })

      continue
    }

    await prisma.leaveEntitlementRule.create({
      data: {
        organizationId: organization.id,
        leaveTypeId: rule.leaveTypeId,
        name: rule.name,
        annualEntitlement:
          rule.annualEntitlement,
        accrualMethod:
          LeaveAccrualMethod.ANNUAL_GRANT,
        prorateFirstYear: true,
        prorateFinalYear: true,
        effectiveFrom,
        isActive: true,
      },
    })
  }

  console.log(
    `Leave types seeded for ${organization.name}.`,
  )
}

main()
  .catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
