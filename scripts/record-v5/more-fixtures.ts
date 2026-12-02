/**
 * Extra fictional people and assets for the round 5 high-resolution sheets,
 * on top of scripts/record-v4/screenshot-fixtures.ts. Run ONLY against the
 * throwaway screenshot database (refuses unless DATABASE_URL names
 * "record_v4_shots"). Insert-only: it never updates or deletes anything, and
 * skips rows that already exist, so it can be re-run.
 *
 *   DATABASE_URL=postgresql://…/record_v4_shots npx tsx scripts/record-v5/more-fixtures.ts
 */
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../generated/prisma/client";

const url = process.env.DATABASE_URL ?? "";
if (!url.includes("record_v4_shots")) {
  throw new Error("Refusing to run: DATABASE_URL must name the throwaway record_v4_shots database.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const PEOPLE: Array<[string, string, "PERMANENT" | "CONTRACT", string]> = [
  ["Amara", "Okafor", "PERMANENT", "2018-03-05"],
  ["Ben", "Ramdial", "CONTRACT", "2025-09-01"],
  ["Carla", "Mendes", "PERMANENT", "2016-11-14"],
  ["Dev", "Persad", "CONTRACT", "2026-01-12"],
  ["Elena", "Joseph", "PERMANENT", "2020-06-22"],
  ["Felix", "Ali", "PERMANENT", "2021-02-01"],
  ["Grace", "Baptiste", "CONTRACT", "2024-04-15"],
  ["Hugo", "Charles", "PERMANENT", "2017-08-07"],
  ["Isla", "Mohammed", "CONTRACT", "2025-03-03"],
  ["Jonah", "Phillip", "PERMANENT", "2019-10-28"],
  ["Kira", "Singh", "PERMANENT", "2022-05-16"],
  ["Leo", "Thomas", "CONTRACT", "2026-02-02"],
];

const ASSETS: Array<[string, string, string, "LAPTOP" | "MONITOR" | "PHONE" | "DESKTOP", "COMPUTER_EQUIPMENT"]> = [
  ["AST-2026-0032", "Dell", "Latitude 7450", "LAPTOP", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0033", "Lenovo", "ThinkPad T14", "LAPTOP", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0034", "HP", "EliteDesk 800", "DESKTOP", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0035", "Dell", "P2723DE", "MONITOR", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0036", "Dell", "P2723DE", "MONITOR", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0037", "Samsung", "Galaxy A55", "PHONE", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0038", "Apple", "iPhone 15", "PHONE", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0039", "Lenovo", "ThinkCentre M70", "DESKTOP", "COMPUTER_EQUIPMENT"],
  ["AST-2026-0040", "HP", "ProBook 450", "LAPTOP", "COMPUTER_EQUIPMENT"],
];

async function main() {
  const org = await prisma.organization.findFirstOrThrow();
  const departments = await prisma.department.findMany({ where: { organizationId: org.id } });
  const created: string[] = [];
  for (const [index, [firstName, lastName, employmentType, hire]] of PEOPLE.entries()) {
    const department = departments[index % departments.length];
    const existing = await prisma.employee.findFirst({
      where: { organizationId: org.id, employeeNumber: String(30 + index) },
    });
    if (existing) {
      created.push(existing.id);
      continue;
    }
    const employee = await prisma.employee.create({
      data: {
        organizationId: org.id,
        employeeNumber: String(30 + index),
        firstName,
        lastName,
        workEmail: `${firstName}.${lastName}@example.com`.toLowerCase(),
        phone: `555-01${30 + index}`,
        employmentType,
        hireDate: d(hire),
        departmentId: department?.id,
      },
    });
    created.push(employee.id);
  }
  for (const [index, [assetNumber, manufacturer, modelName, assetType, category]] of ASSETS.entries()) {
    const assigned = index % 3 !== 2 ? created[index] : null;
    if (await prisma.asset.findFirst({ where: { organizationId: org.id, assetNumber } })) {
      continue;
    }
    await prisma.asset.create({
      data: {
        organizationId: org.id,
        assetNumber,
        assetTag: assetNumber.replace("AST-2026-", "TT-ICT-"),
        manufacturer,
        modelName,
        serialNumber: `SN${4100 + index}X`,
        assetType,
        category,
        status: assigned ? "ASSIGNED" : "AVAILABLE",
        condition: "GOOD",
        purchaseDate: d("2026-03-10"),
        receivedDate: d("2026-03-18"),
        purchaseCost: "4500.00",
        warrantyEndsOn: d("2029-03-10"),
        supplierName: "Example Computers Ltd",
        assignedEmployeeId: assigned,
        ...(assigned
          ? {
              assignments: {
                create: {
                  organizationId: org.id,
                  employeeId: assigned,
                  assignedAt: new Date("2026-04-01T12:00:00.000Z"),
                },
              },
            }
          : {}),
      },
    });
  }
  console.log(JSON.stringify({ people: created.length, assets: ASSETS.length }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
