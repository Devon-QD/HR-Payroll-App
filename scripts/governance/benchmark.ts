/**
 * How the governance engine behaves with many people. Makes a fictional
 * organisation, so it refuses any database that already has employees.
 *   DATABASE_URL=<throwaway> npx tsx scripts/governance/benchmark.ts [people] [open requests]
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";

import { prisma } from "../../lib/prisma";
import { loadOrgSnapshot } from "../../src/modules/governance/data/load-snapshot";
import { listGovernedTasks } from "../../src/modules/governance/data/my-tasks";
import { listExceptions } from "../../src/modules/governance/data/exceptions";
import { listWorkflowTodos } from "../../src/modules/governance/data/workflow-todos";
import { linearGraph } from "../../src/modules/governance/lib/graph";
import { newStage } from "../../src/modules/governance/lib/graph-edit";
import type { Stage } from "../../src/modules/governance/lib/model";
import { setRules } from "../../src/modules/governance/services/authority-setup";
import { decideTask, recheckOpenWorkflows, startWorkflow } from "../../src/modules/governance/services/engine";
import { previewImpact } from "../../src/modules/governance/services/impact";
import { remindOfficers } from "../../src/modules/governance/services/upkeep";
import { createTemplate, loadPublished, publishDraft } from "../../src/modules/governance/services/templates";

const PEOPLE = Number(process.argv[2] ?? 1000), OPEN = Number(process.argv[3] ?? 200);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
async function timed<T>(name: string, runs: number, work: (i: number) => Promise<T>): Promise<T> {
  const ms: number[] = [];
  let last!: T;
  for (let i = 0; i < runs; i += 1) { const t = performance.now(); last = await work(i); ms.push(performance.now() - t); }
  ms.sort((a, b) => a - b);
  console.log(`${name.padEnd(52)} median ${ms[Math.floor(runs / 2)]!.toFixed(0).padStart(6)} ms   slowest ${ms.at(-1)!.toFixed(0).padStart(6)} ms   (${runs} runs)`);
  return last;
}

async function main() {
  if (await prisma.employee.count()) throw new Error("This database has employees. Use an empty throwaway one.");
  const { id: organizationId } = await prisma.organization.create({ data: { code: `B${randomUUID().slice(0, 6)}`, name: "Benchmark" } });
  const departments = Array.from({ length: Math.ceil(PEOPLE / 12) }, (_, i) => ({ id: randomUUID(), organizationId, code: `D${i}`, name: `Department ${i}` }));
  await prisma.department.createMany({ data: departments });
  const ids = Array.from({ length: PEOPLE }, () => ({ seat: randomUUID(), employee: randomUUID(), user: randomUUID(), contract: randomUUID() }));
  const up = (i: number) => (i === 0 ? null : ids[Math.floor((i - 1) / 6)]!.seat);
  const dept = (i: number) => departments[i % departments.length]!.id;
  for (let i = 0; i < PEOPLE; i += 1) await prisma.position.create({ data: { id: ids[i]!.seat, departmentId: dept(i), title: `Officer ${i}`, code: `P-${i}`, reportsToPositionId: up(i) } });
  await prisma.employee.createMany({ data: ids.map((x, i) => ({ id: x.employee, organizationId, employeeNumber: `B${i}`, firstName: "Person", lastName: `${i}`, employmentType: "PERMANENT" as const, employmentStatus: "ACTIVE" as const, hireDate: day("2024-01-01"), departmentId: dept(i), positionId: x.seat })) });
  await prisma.employeeAssignment.createMany({ data: ids.map((x, i) => ({ employeeId: x.employee, departmentId: dept(i), positionId: x.seat, startDate: day("2024-01-01"), isCurrent: true })) });
  await prisma.user.createMany({ data: ids.map((x, i) => ({ id: x.user, organizationId, employeeId: x.employee, email: `b${i}@example.test`, firstName: "Person", lastName: `${i}` })) });
  await prisma.employmentContract.createMany({ data: ids.map((x) => ({ id: x.contract, employeeId: x.employee, contractType: "PERMANENT" as const, status: "ACTIVE" as const, isCurrent: true, startDate: day("2024-01-01"), jobTitle: "Officer", baseSalary: 1000 })) });
  const type = await prisma.leaveType.create({ data: { organizationId, code: "VAC", name: "Vacation", category: "VACATION" } });

  const actor = { userId: ids[0]!.user, organizationId };
  const level = (n: number): Stage => newStage({ version: 1, stages: [], transitions: [] }, { key: `s${n}`, name: `Level ${n}`, action: n === 2 ? "APPROVE" : "RECOMMEND", selector: { kind: "RELATIONSHIP", contextCode: null, level: n } });
  const made = await createTemplate(actor, { name: "Vacation", family: "leave", graph: linearGraph([level(1), level(2)]) });
  if (!made.ok) throw new Error(made.message);
  const live = await publishDraft(actor, { templateId: made.templateId, org: await loadOrgSnapshot(organizationId) });
  if (!live.ok) throw new Error(live.message);
  await setRules(actor, [{ kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Benchmark" }]);
  const { definitionId } = [...(await loadPublished(organizationId)).values()][0]!;

  console.log(`${PEOPLE} people, ${OPEN} open requests`);
  const request = (i: number) => prisma.leaveRequest.create({ data: { organizationId, employeeId: ids[PEOPLE - 1 - i]!.employee, contractId: ids[PEOPLE - 1 - i]!.contract, leaveTypeId: type.id, requestNumber: `B-${i}`, startDate: day("2027-03-01"), endDate: day("2027-03-05"), requestedQuantity: 5, status: "PENDING_APPROVAL", submittedAt: new Date(), createdByUserId: ids[PEOPLE - 1 - i]!.user } });
  await timed("Load the whole organisation", 10, () => loadOrgSnapshot(organizationId));
  await timed("Submit: choose officers and start", OPEN, async (i) => {
    const r = await request(i);
    return prisma.$transaction((tx) => startWorkflow(tx, { subjectType: "LeaveRequest", subjectId: r.id, definitionId, startedByUserId: ids[PEOPLE - 1 - i]!.user }), { timeout: 30_000 });
  });
  const task = await prisma.workflowTask.findMany({ where: { status: "PENDING" }, take: 20 });
  await timed("Sign one stage", task.length, async (i) => {
    const r = await decideTask({ taskId: task[i]!.id, organizationId, actorUserId: task[i]!.assigneeUserId!, decision: "COMPLETE", comment: null });
    if (!r.ok) throw new Error(r.message);
  });
  await timed("An officer's waiting list", 10, () => listGovernedTasks({ userId: task.at(-1)!.assigneeUserId!, organizationId, permissions: [] }, "mine"));
  await timed("Everyone's waiting list", 10, () => listGovernedTasks({ userId: actor.userId, organizationId, permissions: ["leave.manage"] }, "all"));
  await timed("Review a chart move (every route, before and after)", 3, () => previewImpact(organizationId, { kind: "REPORTING", positionId: ids[20]!.seat, reportsToPositionId: ids[1]!.seat }));
  await timed("Recheck every open request (15-minute job)", 3, () => recheckOpenWorkflows({ organizationId, reason: "Benchmark" }));
  const last = ids[PEOPLE - 1]!;
  await timed("Requests that are stuck or late", 10, () => listExceptions({ userId: actor.userId, organizationId, employeeId: null, permissions: ["leave.manage"] }));
  await timed("Needs you: returned, on hold, follow-ups", 10, () => listWorkflowTodos(actor.userId, organizationId, last.employee, "leave.manage"));
  await timed("Reminders and warnings (15-minute job)", 3, () => remindOfficers());
  console.log(`Memory ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
