import { prisma } from "@/lib/prisma";
import type {
  EmploymentStatus,
  WorkforceCategory,
} from "@/generated/prisma/client";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type StartersLeaversMovement = "STARTER" | "LEAVER";

export type StartersLeaversRow = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  positionTitle: string | null;
  workforceCategory: WorkforceCategory;
  employmentStatus: EmploymentStatus;
  movement: StartersLeaversMovement;
  eventDate: string;
  hireDate: string;
  terminationDate: string | null;
};

export type StartersLeaversReport = {
  dateFrom: string;
  dateTo: string;
  summary: {
    starters: number;
    leavers: number;
    net: number;
  };
  rows: StartersLeaversRow[];
};

function parseDateParam(value: string | undefined, fallback: Date): string {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  return fallback.toISOString().slice(0, 10);
}

/** Employees who started or left within the selected date range. */
export async function getStartersLeaversReport(input?: {
  dateFrom?: string;
  dateTo?: string;
}): Promise<StartersLeaversReport> {
  const now = new Date();
  const defaultFrom = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const defaultTo = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  );

  const dateFrom = parseDateParam(input?.dateFrom, defaultFrom);
  const dateTo = parseDateParam(input?.dateTo, defaultTo);

  const rangeStart = new Date(`${dateFrom}T00:00:00.000Z`);
  const rangeEnd = new Date(`${dateTo}T23:59:59.999Z`);

  const [starters, leavers] = await Promise.all([
    prisma.employee.findMany({
      where: {
        isArchived: false,
        hireDate: { gte: rangeStart, lte: rangeEnd },
        ...staffOnlyEmployeeWhere(),
      },
      orderBy: [{ hireDate: "asc" }, { lastName: "asc" }, { firstName: "asc" }],
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        employmentStatus: true,
        workforceCategory: true,
        hireDate: true,
        terminationDate: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
        contracts: {
          where: { isCurrent: true },
          take: 1,
          select: { jobTitle: true },
        },
      },
    }),
    prisma.employee.findMany({
      where: {
        terminationDate: { gte: rangeStart, lte: rangeEnd },
        ...staffOnlyEmployeeWhere(),
      },
      orderBy: [
        { terminationDate: "asc" },
        { lastName: "asc" },
        { firstName: "asc" },
      ],
      select: {
        id: true,
        employeeNumber: true,
        firstName: true,
        lastName: true,
        employmentStatus: true,
        workforceCategory: true,
        hireDate: true,
        terminationDate: true,
        department: { select: { name: true } },
        position: { select: { title: true } },
        contracts: {
          where: { isCurrent: true },
          take: 1,
          select: { jobTitle: true },
        },
      },
    }),
  ]);

  const starterRows: StartersLeaversRow[] = starters.map((employee) => ({
    employeeId: employee.id,
    employeeNumber: employee.employeeNumber,
    displayName: `${employee.firstName} ${employee.lastName}`.trim(),
    departmentName: employee.department?.name ?? null,
    positionTitle:
      employee.position?.title ?? employee.contracts[0]?.jobTitle ?? null,
    workforceCategory: employee.workforceCategory,
    employmentStatus: employee.employmentStatus,
    movement: "STARTER",
    eventDate: employee.hireDate.toISOString().slice(0, 10),
    hireDate: employee.hireDate.toISOString().slice(0, 10),
    terminationDate: employee.terminationDate?.toISOString().slice(0, 10) ?? null,
  }));

  const leaverRows: StartersLeaversRow[] = leavers.map((employee) => ({
    employeeId: employee.id,
    employeeNumber: employee.employeeNumber,
    displayName: `${employee.firstName} ${employee.lastName}`.trim(),
    departmentName: employee.department?.name ?? null,
    positionTitle:
      employee.position?.title ?? employee.contracts[0]?.jobTitle ?? null,
    workforceCategory: employee.workforceCategory,
    employmentStatus: employee.employmentStatus,
    movement: "LEAVER",
    eventDate: employee.terminationDate!.toISOString().slice(0, 10),
    hireDate: employee.hireDate.toISOString().slice(0, 10),
    terminationDate: employee.terminationDate!.toISOString().slice(0, 10),
  }));

  const rows = [...starterRows, ...leaverRows].sort((a, b) => {
    const byDate = a.eventDate.localeCompare(b.eventDate);
    if (byDate !== 0) return byDate;
    if (a.movement !== b.movement) {
      return a.movement === "STARTER" ? -1 : 1;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return {
    dateFrom,
    dateTo,
    summary: {
      starters: starterRows.length,
      leavers: leaverRows.length,
      net: starterRows.length - leaverRows.length,
    },
    rows,
  };
}
