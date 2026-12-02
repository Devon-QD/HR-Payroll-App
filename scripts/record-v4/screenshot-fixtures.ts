/**
 * Fictional fixtures for the round 4 before/after screenshots. Run ONLY
 * against a throwaway Postgres (refuses unless DATABASE_URL names
 * "record_v4_shots"). Creates people, a contract, leave, an asset and a pay
 * run; it never updates or deletes anything except the seeded bootstrap
 * administrator's password flags in that throwaway database.
 *
 *   DATABASE_URL=postgresql://…/record_v4_shots npx tsx scripts/record-v4/screenshot-fixtures.ts
 */
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../../generated/prisma/client";
import { hashPassword } from "../../src/modules/auth/lib/password";

const url = process.env.DATABASE_URL ?? "";
if (!url.includes("record_v4_shots")) {
  throw new Error("Refusing to run: DATABASE_URL must name the throwaway record_v4_shots database.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
const PASSWORD = process.env.SHOTS_PASSWORD ?? "Shots-Only-2026!";
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function main() {
  const org = await prisma.organization.findFirstOrThrow();
  const passwordHash = hashPassword(PASSWORD);

  // Bootstrap admin in the throwaway DB: usable without the first-sign-in
  // password change.
  await prisma.user.updateMany({
    where: { organizationId: org.id, email: "admin@q-nxus.local" },
    data: { passwordHash, mustChangePassword: false },
  });

  const dept = await prisma.department.create({
    data: { organizationId: org.id, name: "Information and Communication Technology", code: "ICT" },
  });
  const finance = await prisma.department.create({
    data: { organizationId: org.id, name: "Finance and Administration", code: "FIN" },
  });
  const managerSeat = await prisma.position.create({
    data: { departmentId: finance.id, title: "Manager, Finance & Admin", code: "FIN-MGR" },
  });
  const officerSeat = await prisma.position.create({
    data: {
      departmentId: dept.id,
      title: "Senior ICT Officer",
      code: "ICT-SO",
      reportsToPositionId: managerSeat.id,
    },
  });

  const joan = await prisma.employee.create({
    data: {
      organizationId: org.id,
      employeeNumber: "7",
      firstName: "Joan",
      lastName: "Paulson",
      workEmail: "joan.paulson@example.com",
      phone: "555-0107",
      employmentType: "PERMANENT",
      hireDate: d("2019-02-01"),
      departmentId: finance.id,
      positionId: managerSeat.id,
    },
  });
  const riley = await prisma.employee.create({
    data: {
      organizationId: org.id,
      employeeNumber: "19",
      firstName: "Riley",
      lastName: "Chen",
      personalEmail: "riley.chen@example.com",
      phone: "555-0119",
      address: "14 Example Avenue, Port of Spain",
      dateOfBirth: d("1985-05-03"),
      nisNumber: "00125849",
      birNumber: "1000026-2",
      idType: "NATIONAL_ID",
      idNumber: "19850503005",
      employmentType: "CONTRACT",
      hireDate: d("2026-07-01"),
      departmentId: dept.id,
      positionId: officerSeat.id,
    },
  });
  for (const [employee, seat, department] of [
    [joan, managerSeat, finance],
    [riley, officerSeat, dept],
  ] as const) {
    await prisma.employeeAssignment.create({
      data: {
        employeeId: employee.id,
        departmentId: department.id,
        positionId: seat.id,
        startDate: employee.hireDate,
        isCurrent: true,
      },
    });
  }

  const contract = await prisma.employmentContract.create({
    data: {
      employeeId: riley.id,
      contractNumber: "CT-2026-0019",
      contractType: "FIXED_TERM",
      status: "ACTIVE",
      isCurrent: true,
      startDate: d("2026-07-01"),
      endDate: d("2029-06-30"),
      probationEndDate: d("2027-01-01"),
      jobTitle: "Senior ICT Officer",
      baseSalary: "12500.00",
      positionId: officerSeat.id,
      departmentId: dept.id,
      signedDate: d("2026-06-20"),
      documentReference: "HR/CT/2026/19",
      allowances: undefined,
    },
  });

  const roleEmployee = await prisma.role.findFirst({ where: { code: "EMPLOYEE" } });
  const managerRole = await prisma.role.findFirst({ where: { code: "EMPLOYEE" } });
  const rileyUser = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: "riley.chen@example.com",
      firstName: "Riley",
      lastName: "Chen",
      passwordHash,
      mustChangePassword: false,
      employeeId: riley.id,
    },
  });
  const joanUser = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: "joan.paulson@example.com",
      firstName: "Joan",
      lastName: "Paulson",
      passwordHash,
      mustChangePassword: false,
      employeeId: joan.id,
    },
  });
  if (roleEmployee) {
    await prisma.userRole.create({ data: { userId: rileyUser.id, roleId: roleEmployee.id } });
  }
  if (managerRole) {
    await prisma.userRole.create({ data: { userId: joanUser.id, roleId: managerRole.id } });
  }

  const vac = await prisma.leaveType.findFirst({ where: { organizationId: org.id, code: "VAC" } });
  const sick = await prisma.leaveType.findFirst({ where: { organizationId: org.id, code: "SICK" } });
  let vacBalanceId: string | null = null;
  for (const [type, days] of [
    [vac, 20],
    [sick, 14],
  ] as const) {
    if (!type) continue;
    const balance = await prisma.employeeLeaveBalance.create({
      data: {
        employeeId: riley.id,
        contractId: contract.id,
        leaveTypeId: type.id,
        cycleStart: d("2026-07-01"),
        cycleEnd: d("2027-06-30"),
        entitlement: String(days),
        availableBalance: String(type.code === "VAC" ? days - 3 : days),
        reserved: type.code === "VAC" ? "3" : "0",
      },
    });
    if (type.code === "VAC") vacBalanceId = balance.id;
  }
  if (vac) {
    const request = await prisma.leaveRequest.create({
      data: {
        organizationId: org.id,
        employeeId: riley.id,
        contractId: contract.id,
        leaveTypeId: vac.id,
        leaveBalanceId: vacBalanceId,
        requestNumber: "LV-2026-0042",
        status: "PENDING_APPROVAL",
        startDate: d("2026-12-21"),
        endDate: d("2026-12-23"),
        requestedQuantity: "3",
        reason: "Family visit over the holidays.",
        submittedAt: new Date("2026-12-01T14:05:00.000Z"),
        createdByUserId: rileyUser.id,
      },
    });
    await prisma.leaveApprovalStep.create({
      data: {
        leaveRequestId: request.id,
        stepNumber: 1,
        approverUserId: joanUser.id,
        approverPositionId: managerSeat.id,
        status: "PENDING",
      },
    });
  }

  await prisma.asset.create({
    data: {
      organizationId: org.id,
      assetNumber: "AST-2026-0031",
      assetTag: "TT-ICT-0031",
      manufacturer: "Dell",
      modelName: "Latitude 7450",
      computerName: "ICT-RCHEN-LT",
      serialNumber: "5KQ8XY3",
      assetType: "LAPTOP",
      category: "COMPUTER_EQUIPMENT",
      status: "ASSIGNED",
      condition: "GOOD",
      purchaseDate: d("2026-06-10"),
      receivedDate: d("2026-06-18"),
      purchaseCost: "9800.00",
      warrantyEndsOn: d("2029-06-10"),
      supplierName: "Example Computers Ltd",
      supplierRef: "PO-55120",
      assignedEmployeeId: riley.id,
      assignments: {
        create: {
          organizationId: org.id,
          employeeId: riley.id,
          assignedAt: new Date("2026-07-01T12:00:00.000Z"),
        },
      },
    },
  });

  const period = await prisma.payrollPeriod.create({
    data: {
      organizationId: org.id,
      name: "November 2026",
      year: 2026,
      month: 11,
      periodKey: "2026-11",
      periodStart: d("2026-11-01"),
      periodEnd: d("2026-11-30"),
    },
  });
  await prisma.payRun.create({
    data: {
      organizationId: org.id,
      payrollPeriodId: period.id,
      runNumber: "PR-2026-0011",
      employeeCount: 2,
      totalGross: "27500.00",
      totalDeductions: "5310.40",
      totalNet: "22189.60",
    },
  });

  console.log(JSON.stringify({ riley: riley.id, joan: joan.id, contract: contract.id }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
