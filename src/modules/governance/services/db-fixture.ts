/** Fictional organisation in a THROW-AWAY database. Used only by *.db.test.ts. */
import { createHash, randomUUID } from "node:crypto";

import type { prisma as Client } from "@/lib/prisma";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import type { Stage, WorkflowGraph } from "@/src/modules/governance/lib/model";

export const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const NOW = new Date("2026-12-14T14:00:00.000Z");

export const PEOPLE = ["gm", "fin", "adm", "sup", "ao1", "ao2"] as const;
export type Who = (typeof PEOPLE)[number];
const SEATS: Record<Who, { title: string; code: string; dept: "exec" | "finance" | "admin" | "accounts"; up: Who | null; first: string; last: string }> = {
  gm: { title: "General Manager", code: "GM-001", dept: "exec", up: null, first: "Gita", last: "Moore" },
  fin: { title: "Finance Manager", code: "FM-001", dept: "finance", up: "gm", first: "Femi", last: "Noel" },
  adm: { title: "Administration Manager", code: "AM-001", dept: "admin", up: "gm", first: "Alicia", last: "Thompson" },
  sup: { title: "Accounts Supervisor", code: "AS-001", dept: "accounts", up: "fin", first: "Sam", last: "Uddin" },
  ao1: { title: "Accounts Officer", code: "AO-001", dept: "accounts", up: "sup", first: "Ana", last: "One" },
  ao2: { title: "Accounts Officer", code: "AO-002", dept: "accounts", up: "fin", first: "Ben", last: "Two" },
};

export async function makeDbOrg(prisma: typeof Client) {
  const code = randomUUID().slice(0, 8);
  const org = await prisma.organization.create({ data: { code, name: `Governance ${code}` } });
  const organizationId = org.id;
  const depts = {} as Record<string, string>;
  for (const [key, parent] of [["exec", null], ["finance", null], ["admin", null], ["accounts", "finance"]] as const) {
    depts[key] = (await prisma.department.create({ data: { organizationId, code: `${key}-${code}`, name: key, parentId: parent ? depts[parent] : null } })).id;
  }
  const seat = {} as Record<Who, string>, user = {} as Record<Who, string>, employee = {} as Record<Who, string>, contract = {} as Record<Who, string>;
  const leaveType = await prisma.leaveType.create({ data: { organizationId, code: "VAC", name: "Vacation", category: "VACATION" } });
  for (const who of PEOPLE) {
    const s = SEATS[who];
    seat[who] = (await prisma.position.create({ data: { departmentId: depts[s.dept]!, title: s.title, code: s.code, reportsToPositionId: s.up ? seat[s.up] : null } })).id;
    employee[who] = (await prisma.employee.create({ data: { organizationId, employeeNumber: `${who}-${code}`, firstName: s.first, lastName: s.last, employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: day("2024-01-01"), departmentId: depts[s.dept], positionId: seat[who] } })).id;
    await prisma.employeeAssignment.create({ data: { employeeId: employee[who], departmentId: depts[s.dept]!, positionId: seat[who], startDate: day("2024-01-01"), isCurrent: true } });
    user[who] = (await prisma.user.create({ data: { organizationId, employeeId: employee[who], email: `${who}-${code}@example.test`, firstName: s.first, lastName: s.last } })).id;
    contract[who] = (await prisma.employmentContract.create({ data: { employeeId: employee[who], contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: day("2026-01-01"), jobTitle: s.title, baseSalary: 1000 } })).id;
  }
  // The Administration Manager also administers leave.
  const permission = await prisma.permission.upsert({ where: { code: "leave.manage" }, update: {}, create: { code: "leave.manage", name: "Manage leave", moduleKey: "leave" } });
  const role = await prisma.role.create({ data: { code: `LEAVE_${code}`, name: `Leave ${code}`, permissions: { create: { permissionId: permission.id } } } });
  await prisma.userRole.create({ data: { userId: user.adm, roleId: role.id } });

  let n = 0;
  const leave = async (who: Who, input: { from?: string; to?: string; days?: number; status?: "PENDING_APPROVAL" | "APPROVED" } = {}) => {
    const days = input.days ?? 5;
    const balance = await prisma.employeeLeaveBalance.upsert({
      where: { contractId_leaveTypeId_cycleStart_cycleEnd: { contractId: contract[who], leaveTypeId: leaveType.id, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31") } },
      update: { reserved: { increment: days }, availableBalance: { decrement: days } },
      create: { employeeId: employee[who], contractId: contract[who], leaveTypeId: leaveType.id, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31"), entitlement: 20, reserved: days, availableBalance: 20 - days },
    });
    return prisma.leaveRequest.create({
      data: { organizationId, employeeId: employee[who], contractId: contract[who], leaveTypeId: leaveType.id, leaveBalanceId: balance.id, requestNumber: `LR-${code}-${(n += 1)}`, startDate: day(input.from ?? "2027-01-04"), endDate: day(input.to ?? "2027-01-08"), requestedQuantity: days, status: input.status ?? "PENDING_APPROVAL", submittedAt: NOW, createdByUserId: user[who] },
    });
  };
  const away = (who: Who, from = "2026-12-10", to = "2026-12-20") => leave(who, { from, to, status: "APPROVED" });
  const publish = async (stages: Stage[] | WorkflowGraph, version = 1) => {
    const graph = Array.isArray(stages) ? linearGraph(stages) : stages;
    return prisma.workflowDefinition.create({ data: { organizationId, workflowKey: "leave", name: "Vacation leave", sourceType: "TEMPLATE", sourceKey: randomUUID(), category: "*", kind: "APPROVE", contentHash: createHash("sha256").update(JSON.stringify(graph)).digest("hex").slice(0, 32), graph: graph as object, templateVersion: version } });
  };
  const balance = async (who: Who) => {
    const b = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId: employee[who] } });
    return { reserved: Number(b.reserved), taken: Number(b.taken), available: Number(b.availableBalance) };
  };
  return { organizationId, code, depts, seat, user, employee, contract, leave, away, publish, balance };
}
