import "dotenv/config"

import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "../generated/prisma/client"

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
})

const prisma = new PrismaClient({
  adapter,
})

/**
 * New categories are taxable until an administrator records a BIR dispensation.
 * The name does not create an exemption. Re-seeding does not change the tax
 * treatment of a category that already exists.
 */
const categories = [
  {
    code: "HOUSING",
    name: "Housing Allowance",
    description: "Cash allowance for accommodation. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "TRANSPORT",
    name: "Transport Allowance",
    description: "Cash transport allowance. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "TRAVEL",
    name: "Travelling Allowance",
    description:
      "Work travel allowance. Taxable unless the Board of Inland Revenue has granted a travelling dispensation. The published dispensation ceiling is $1,500 per month.",
    td4Category: "TRAVEL_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: true,
  },
  {
    code: "ACTING",
    name: "Acting Allowance",
    description: "Allowance for acting in another post. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "ENT",
    name: "Entertainment Allowance",
    description: "Allowance for approved business entertainment. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "RESP",
    name: "Responsibility Allowance",
    description: "Allowance for additional responsibility. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "PHONE",
    name: "Phone Allowance",
    description: "Telephone or mobile allowance. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "MEAL",
    name: "Meal Allowance",
    description: "Meal allowance. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "SUBSIST",
    name: "Subsistence Allowance",
    description: "Subsistence allowance. Taxable unless a recorded approval says otherwise.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "PROF",
    name: "Professional Allowance",
    description: "Allowance for professional duties, membership or development.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
  {
    code: "DUTY",
    name: "Duty Allowance",
    description: "Allowance for additional or special duties.",
    td4Category: "OTHER_ALLOWANCE" as const,
    subjectToTravellingDispensationCeiling: false,
  },
]

async function main() {
  const organization = await prisma.organization.findFirst({
    orderBy: {
      createdAt: "asc",
    },
    select: {
      id: true,
    },
  })

  if (!organization) {
    throw new Error("No organization is configured.")
  }

  for (const category of categories) {
    await prisma.allowanceCategory.upsert({
      where: {
        organizationId_name: {
          organizationId: organization.id,
          name: category.name,
        },
      },
      update: {
        code: category.code,
      },
      create: {
        organizationId: organization.id,
        code: category.code,
        name: category.name,
        description: category.description,
        isTaxableDefault: true,
        includedInGratuityDefault: false,
        isActive: true,
        taxClassification: "TAXABLE",
        payeApplicable: true,
        nisApplicable: true,
        healthApplicable: true,
        td1Treatment: "INCLUDE_IN_TAXABLE_EMOLUMENTS",
        td4Category: category.td4Category,
        exemptionRequiresApproval: true,
        subjectToTravellingDispensationCeiling:
          category.subjectToTravellingDispensationCeiling,
      },
    })
  }

  console.log(
    `Seeded ${categories.length} allowance categories.`,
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
