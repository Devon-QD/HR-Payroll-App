/**
 * Fictional organisation for trying the governance pages. For an EMPTY,
 * throw-away database only: it stops if any employee exists.
 *
 * Order: prisma migrate deploy, prisma/seed.ts, prisma/seed-access-roles.ts,
 * prisma/seed-leave-types.ts, then
 *   GOVERNANCE_DEMO_PASSWORD=… npx tsx scripts/governance/demo.ts [--live]
 * --live also switches leave to the governance engine.
 * --plain stops after the people, as an organisation that has not moved yet.
 */
import "dotenv/config";

import { prisma } from "../../lib/prisma";
import { hashPassword } from "../../src/modules/auth/lib/password";
import { loadOrgSnapshot } from "../../src/modules/governance/data/load-snapshot";
import { appraisalGraph, STARTERS } from "../../src/modules/governance/lib/graph-edit";
import type { WorkflowGraph } from "../../src/modules/governance/lib/model";
import { grantCover, setRules } from "../../src/modules/governance/services/authority-setup";
import { createTemplate, publishDraft } from "../../src/modules/governance/services/templates";
import { WORKFLOW_ENGINE_SETTING_CODE } from "../../src/modules/workflow/lib/workflow-engine-settings";

const organizationId = "org-q-nxus-main";
const DAY = 86_400_000;
const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
const plus = (days: number) => new Date(today.getTime() + days * DAY);
const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
const yearEnd = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));

const DEPARTMENTS = [["EXEC", "Executive", null], ["FIN", "Finance", "EXEC"], ["ACC", "Accounts", "FIN"], ["ADM", "Administration", "EXEC"], ["OPS", "Operations", "EXEC"], ["STO", "Stores", "OPS"]] as const;
// key, first, last, title, code, department, reports to, roles, signs in
const PEOPLE = [
  ["gm", "Gita", "Moore", "General Manager", "GM-001", "EXEC", null, ["EXECUTIVE"], true],
  ["fin", "Femi", "Noel", "Finance Manager", "FM-001", "FIN", "gm", ["FINANCE_MANAGER"], true],
  ["adm", "Alicia", "Thompson", "Administration Manager", "AM-001", "ADM", "gm", ["HR_OFFICER", "SYSTEM_ADMINISTRATOR"], true],
  ["ops", "Omar", "Pierre", "Operations Manager", "OM-001", "OPS", "gm", ["SUPERVISOR"], true],
  ["sup", "Sam", "Uddin", "Accounts Supervisor", "AS-001", "ACC", "fin", ["SUPERVISOR"], true],
  ["maya", "Maya", "James", "Accounts Officer", "AO-001", "ACC", "sup", [], true],
  ["ben", "Ben", "Charles", "Accounts Officer", "AO-002", "ACC", "fin", [], true],
  ["hr", "Hema", "Ramlal", "HR Officer", "HR-001", "ADM", "adm", ["HR_OFFICER"], true],
  ["cl1", "Carla", "Baptiste", "Clerk", "CL-001", "ADM", "hr", [], true],
  ["cl2", "Dev", "Maharaj", "Clerk", "CL-002", "ADM", "adm", [], false],
  ["st1", "Rita", "Alleyne", "Stores Supervisor", "SS-001", "STO", "ops", ["SUPERVISOR"], true],
  ["st2", "Kofi", "George", "Stores Clerk", "SC-001", "STO", "st1", [], true],
] as const;

async function main() {
  const password = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
  if (password.length < 12) throw new Error("Set GOVERNANCE_DEMO_PASSWORD (12 characters or more).");
  if ((await prisma.employee.count()) > 0) throw new Error("This database already has employees. Use an empty, throw-away one.");
  const ids: Record<string, string> = {}, seat: Record<string, string> = {}, user: Record<string, string> = {}, dept: Record<string, string> = {}, level: Record<string, string> = {};
  for (const [code, name, parent] of DEPARTMENTS) dept[code] = (await prisma.department.create({ data: { organizationId, code: `D-${code}`, name, parentId: parent ? dept[parent] : null, minimumOnDuty: code === "ACC" ? 2 : null } })).id;
  for (const [code, name, n] of [["EXEC", "Executive", 1], ["MGR", "Manager", 2], ["SUP", "Supervisor", 3], ["OFF", "Officer", 4]] as const) level[code] = (await prisma.jobClassification.create({ data: { organizationId, code, name, managementLevel: n } })).id;
  const roles = await prisma.role.findMany({ where: { organizationId, isActive: true }, select: { id: true, code: true } });
  const vacation = await prisma.leaveType.findFirstOrThrow({ where: { organizationId, category: "VACATION" } });
  const passwordHash = hashPassword(password);
  for (const [key, firstName, lastName, title, code, d, up, codes, signsIn] of PEOPLE) {
    const k = key === "gm" ? "EXEC" : /Manager/.test(title) ? "MGR" : /Supervisor/.test(title) ? "SUP" : "OFF";
    seat[key] = (await prisma.position.create({ data: { departmentId: dept[d]!, title, code, reportsToPositionId: up ? seat[up] : null, jobClassificationId: level[k] } })).id;
    ids[key] = (await prisma.employee.create({ data: { organizationId, employeeNumber: `T${100 + Object.keys(ids).length}`, firstName, lastName, employmentType: "PERMANENT", employmentStatus: "ACTIVE", hireDate: new Date("2023-01-03T00:00:00Z"), departmentId: dept[d], positionId: seat[key] } })).id;
    await prisma.employeeAssignment.create({ data: { employeeId: ids[key]!, departmentId: dept[d]!, positionId: seat[key]!, startDate: new Date("2023-01-03T00:00:00Z"), isCurrent: true } });
    const contract = await prisma.employmentContract.create({ data: { employeeId: ids[key]!, contractType: "PERMANENT", status: "ACTIVE", isCurrent: true, startDate: yearStart, jobTitle: title, baseSalary: 8000 } });
    for (const start of [yearStart, new Date(Date.UTC(today.getUTCFullYear() + 1, 0, 1))]) await prisma.employeeLeaveBalance.create({ data: { employeeId: ids[key]!, contractId: contract.id, leaveTypeId: vacation.id, cycleStart: start, cycleEnd: new Date(Date.UTC(start.getUTCFullYear(), 11, 31)), entitlement: 20, availableBalance: 20 } });
    if (!signsIn) continue;
    user[key] = (await prisma.user.create({ data: { organizationId, employeeId: ids[key], email: `${firstName.toLowerCase()}@example.test`, firstName, lastName, passwordHash, status: "ACTIVE", mustChangePassword: false } })).id;
    for (const roleCode of ["EMPLOYEE", ...codes]) { const role = roles.find((r) => r.code === roleCode); if (!role) throw new Error(`No role ${roleCode} here.`); await prisma.userRole.create({ data: { userId: user[key]!, roleId: role.id, status: "ACTIVE" } }); }
  }
  for (const [d, head] of [["EXEC", "gm"], ["FIN", "fin"], ["ACC", "sup"], ["ADM", "adm"], ["OPS", "ops"], ["STO", "st1"]] as const) await prisma.department.update({ where: { id: dept[d] }, data: { managerPositionId: seat[head] } });

  if (process.argv.includes("--plain")) {
    await prisma.domainSetting.create({ data: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE, name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: "AUTHORITATIVE" } } });
    return console.log("Ready, on the earlier leave process.");
  }
  const actor = { userId: user.adm!, organizationId };
  const ok = <T extends { ok: boolean; message: string }>(r: T) => { if (!r.ok) throw new Error(r.message); return r as Extract<T, { ok: true }>; };
  const make = async (name: string, description: string, graph: WorkflowGraph) => {
    const t = ok(await createTemplate(actor, { name, description, family: "leave", graph }));
    ok(await publishDraft(actor, { templateId: t.templateId, org: await loadOrgSnapshot(organizationId) }));
    return t.templateId;
  };
  const starter = (id: string) => STARTERS.find((s) => s.id === id)!.graph();
  const everyone = await make("Vacation leave", "Officer recommends, next level approves, HR records.", starter("three"));
  const short = await make("Vacation leave, Accounts Officer AO-002", "One approval by the Finance Manager.", starter("one"));
  const sick = await make("Sick leave notice", "Acknowledged, then processed. Nobody approves.", starter("sick"));
  const absent = await make("Absence notice", "The officer acknowledges that someone is absent.", { ...starter("one"), stages: starter("one").stages.map((s) => ({ ...s, name: "Officer acknowledgement", action: "ACKNOWLEDGE" as const })) });
  ok(await setRules(actor, [
    { kind: "WORKFLOW", contextCode: "leave.notice", scopeType: "ORGANIZATION", scopeId: null, templateId: absent, effectiveFrom: today },
    { kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", scopeId: null, templateId: everyone, effectiveFrom: today },
    { kind: "WORKFLOW", contextCode: "leave.sick", scopeType: "ORGANIZATION", scopeId: null, templateId: sick, effectiveFrom: today },
    { kind: "WORKFLOW", contextCode: "leave.vacation", scopeType: "POSITION", scopeId: seat.ben!, templateId: short, effectiveFrom: today },
    { kind: "RELATIONSHIP", contextCode: "leave.sick", scopeType: "DEPARTMENT", scopeId: dept.ACC!, targetPositionId: seat.hr!, effectiveFrom: today },
    { kind: "RELATIONSHIP", contextCode: "technical", scopeType: "EMPLOYEE", scopeId: ids.maya!, targetPositionId: seat.fin!, effectiveFrom: today },
  ]));
  // Appraisals: today's route, plus a second reviewer the employee is not told about. Appeals go to the HR Officer.
  const both = appraisalGraph({ hr: { kind: "CAPABILITY", capabilityCode: "people.manage" }, final: { kind: "RELATIONSHIP", contextCode: null, level: 2 } });
  const second = { ...both.stages.find((s) => s.key === "evaluate")!, key: "second", name: "Second reviewer", selector: { kind: "POSITION" as const, positionId: seat.ops! }, privateNotes: true };
  const appraisal = ok(await createTemplate(actor, { name: "Performance appraisal", description: "Both rate, a second reviewer rates, then both sign.", family: "appraisal", graph: {
    ...both, stages: [...both.stages, second],
    transitions: [...both.transitions.filter((t) => t.to !== "finals"), ...["self", "evaluate"].map((from) => ({ from, to: "second", condition: null, otherwise: false })), { from: "second", to: "finals", condition: null, otherwise: false }],
  } })).templateId;
  const appeal = ok(await createTemplate(actor, { name: "Appraisal appeal", description: "Someone with no part in the appraisal decides.", family: "appraisal", graph: { ...starter("one"), stages: starter("one").stages.map((s) => ({ ...s, name: "Appeal decision", selector: { kind: "POSITION" as const, positionId: seat.hr! } })) } })).templateId;
  for (const templateId of [appraisal, appeal]) ok(await publishDraft(actor, { templateId, org: await loadOrgSnapshot(organizationId) }));
  ok(await setRules(actor, [["appraisal", appraisal], ["appraisal.appeal", appeal]].map(([contextCode, templateId]) => ({ kind: "WORKFLOW" as const, contextCode: contextCode!, scopeType: "ORGANIZATION" as const, scopeId: null, templateId: templateId!, effectiveFrom: today }))));
  await prisma.appraisalTemplate.create({ data: { organizationId, name: "Officer appraisal", status: "ACTIVE", ratingLabels: [], requireCommentAtExtremes: true, appealDays: 14, createdByUserId: user.adm!, sections: { create: [{ title: "Work", weight: 1, sortOrder: 0, questions: { create: ["Work is accurate and on time", "Works well with others"].map((prompt, sortOrder) => ({ prompt, weight: 1, sortOrder, allowComment: true })) } }] } } });

  // The Finance Manager is away now, with signing cover.
  const balance = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId: ids.fin, cycleEnd: yearEnd } });
  await prisma.leaveRequest.create({ data: { organizationId, employeeId: ids.fin!, contractId: balance.contractId, leaveTypeId: vacation.id, leaveBalanceId: balance.id, requestNumber: "LR-DEMO-1", startDate: plus(-2), endDate: plus(9), requestedQuantity: 8, status: "APPROVED", submittedAt: plus(-20), createdByUserId: user.fin } });
  const cover = ok(await grantCover({ userId: user.gm!, organizationId }, { fromUserId: user.fin!, toUserId: user.adm!, actions: ["APPROVE", "RECOMMEND"], requestTypes: ["leave"], scopeType: "ORGANIZATION", scopeId: null, startsOn: today, endsOn: plus(9), reason: "On vacation leave" } as Parameters<typeof grantCover>[1], true));
  if (process.argv.includes("--live")) await prisma.domainSetting.upsert({ where: { organizationId_settingCode: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE } }, update: { value: { leaveMode: "GOVERNANCE", appraisalMode: "GOVERNANCE" } }, create: { organizationId, settingCode: WORKFLOW_ENGINE_SETTING_CODE, name: "Workflow engine", moduleKey: "workflow", dataType: "JSON", value: { leaveMode: "GOVERNANCE", appraisalMode: "GOVERNANCE" } } });
  console.log(`Ready. Cover ${cover.reference}. Sign in as alicia@example.test, maya@example.test, sam@example.test, gita@example.test and so on.`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
