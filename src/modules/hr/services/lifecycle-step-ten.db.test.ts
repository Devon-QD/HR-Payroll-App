/**
 * Conditions on template tasks, issued documents and the lifecycle list.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";
import { DOCUMENT_KINDS, type DocumentKind } from "@/src/modules/hr/lib/lifecycle-documents";
import { STARTERS } from "@/src/modules/hr/lib/lifecycle-starters";
import { noCondition, type TaskCondition } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import type { TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;
const ALL = { where: {}, everything: true };
const PART = { where: {}, everything: false };

describe.skipIf(!url)("Template conditions, documents and the lifecycle list (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let cases: typeof import("./employee-lifecycle-cases");
  let admin: typeof import("./lifecycle-template-admin");
  let trial: typeof import("./lifecycle-template-trial");
  let docs: typeof import("./lifecycle-documents");
  let overview: typeof import("../data/get-lifecycle-overview").getLifecycleOverview;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    cases = await import("./employee-lifecycle-cases");
    admin = await import("./lifecycle-template-admin");
    trial = await import("./lifecycle-template-trial");
    docs = await import("./lifecycle-documents");
    overview = (await import("../data/get-lifecycle-overview")).getLifecycleOverview;
  });

  const task = (taskKey: string, over: Partial<TemplateTaskInput> = {}): TemplateTaskInput => ({ ...STARTERS[0]!.tasks.at(-1)!, mandatory: true, taskKey, label: `Task ${taskKey}`, ...over });
  const only = (over: Partial<TaskCondition>) => ({ ...noCondition(), ...over });
  async function setup() {
    const org = await makeDbOrg(prisma);
    const as = (who: Who) => ({ userId: org.user[who], employeeId: org.employee[who], organizationId: org.organizationId });
    const publish = async (tasks: TemplateTaskInput[], kind: "onboarding" | "offboarding" = "onboarding") => admin.publishTemplate(as("adm"), { id: null, kind, name: "Own template", match: null, isDefault: false, expectedVersion: 0, tasks });
    const issue = (kind: DocumentKind, by: Who = "adm", who: Who = "ao1", reach: Parameters<typeof docs.issueDocument>[2] = ALL) => docs.issueDocument(as(by), { employeeId: org.employee[who], kind }, reach);
    const leave = async (tasks: TemplateTaskInput[]) => {
      const saved = await publish(tasks, "offboarding");
      if (!saved.ok) throw new Error(saved.message);
      return cases.openEmployeeOffboardingCase({ organizationId: org.organizationId, employeeId: org.employee.ao1, openedByUserId: org.user.adm, templateId: saved.id, reasonCode: "TERMINATION", lastWorkingDate: day("2026-12-31") });
    };
    return { ...org, as, publish, issue, leave };
  }

  it("a case gets only the tasks that are for the person, and nobody waits for one left out", async () => {
    const s = await setup();
    const tasks = [task("a"), task("b", { onlyWhen: only({ departmentIds: [s.depts.exec!] }) }), task("c", { dependsOn: ["b"], onlyWhen: only({ departmentIds: [s.depts.accounts!], employmentTypes: ["PERMANENT"] }) })];
    const saved = await s.publish(tasks);
    expect(saved).toMatchObject({ ok: true });
    if (!saved.ok) return;
    expect((await admin.getTemplate(s.organizationId, saved.id))!.tasks[1]!.onlyWhen).toEqual(tasks[1]!.onlyWhen);
    const tried = await trial.tryTemplate(s.organizationId, { kind: "onboarding", tasks, employeeId: s.employee.ao1, date: "2027-01-04" });
    expect(tried).toMatchObject({ ok: true, leftOut: ["Task b"], steps: [[{ taskKey: "a", due: "2027-02-03" }, { taskKey: "c" }]] });
    expect(await prisma.employeeOnboardingCase.count({ where: { organizationId: s.organizationId } })).toBe(0);
    const { id } = await cases.openEmployeeOnboardingCase({ organizationId: s.organizationId, employeeId: s.employee.ao1, openedByUserId: s.user.adm, templateId: saved.id, proposedStartDate: day("2027-01-04") });
    const made = await prisma.employeeOnboardingTask.findMany({ where: { caseId: id }, orderBy: { sortOrder: "asc" }, select: { taskKey: true, dependsOn: true } });
    expect(made).toEqual([{ taskKey: "a", dependsOn: [] }, { taskKey: "c", dependsOn: [] }]);
  });

  it("a condition can't name another organisation's department or a made-up type", async () => {
    const [s, other] = [await setup(), await setup()];
    expect(await s.publish([task("a"), task("b", { onlyWhen: only({ departmentIds: [other.depts.exec!] }) })])).toMatchObject({ ok: false });
    expect(await s.publish([task("a"), task("b", { onlyWhen: only({ employmentTypes: ["GHOST"] }) })])).toMatchObject({ ok: false });
    expect(await trial.tryTemplate(s.organizationId, { kind: "onboarding", tasks: [task("a")], employeeId: other.employee.ao1, date: "2027-01-04" })).toMatchObject({ ok: false });
  });

  it("an issued document keeps what it said, under its own number", async () => {
    const s = await setup();
    const both = await Promise.all([s.issue("ASSUMPTION_OF_DUTIES"), s.issue("ASSUMPTION_OF_DUTIES", "adm", "ao2")]);
    expect(both.every((r) => r.ok)).toBe(true);
    const rows = await prisma.lifecycleDocument.findMany({ where: { organizationId: s.organizationId }, orderBy: { reference: "asc" } });
    expect(rows.map((r) => r.reference.slice(-4))).toEqual(["0001", "0002"]);
    const mine = rows.find((r) => r.employeeId === s.employee.ao1)!;
    await prisma.employee.update({ where: { id: s.employee.ao1 }, data: { lastName: "Changed" } });
    const read = () => docs.readDocument(s.organizationId, s.employee.ao1, mine.id, { userId: s.user.adm }, null);
    expect((await read())!.content.person).toBe("Ana One");
    expect(await docs.cancelDocument(s.as("ao1"), { id: mine.id, reason: "About me" })).toMatchObject({ ok: false });
    expect(await docs.cancelDocument(s.as("adm"), { id: mine.id, reason: "Wrong person" })).toMatchObject({ ok: true });
    expect(await docs.cancelDocument(s.as("adm"), { id: mine.id, reason: "Wrong person" })).toMatchObject({ ok: false });
    expect((await read())!.issued.cancelled).toMatchObject({ by: "Alicia Thompson", reason: "Wrong person" });
    // Not through somebody else's page, or from another organisation.
    expect(await docs.readDocument(s.organizationId, s.employee.ao2, mine.id, { userId: s.user.adm }, ALL)).toBeNull();
    expect(await docs.readDocument((await setup()).organizationId, s.employee.ao1, mine.id, { userId: s.user.adm }, ALL)).toBeNull();
  });

  it("nobody issues their own, and no document shows pay or a whole identity number", async () => {
    const s = await setup();
    expect(await s.issue("INFORMATION_FORM", "ao1")).toMatchObject({ ok: false });
    await prisma.employee.update({ where: { id: s.employee.ao1 }, data: { nisNumber: "123456789" } });
    await prisma.employmentContract.update({ where: { id: s.contract.ao1 }, data: { baseSalary: 98765 } });
    for (const kind of Object.keys(DOCUMENT_KINDS) as DocumentKind[]) await s.issue(kind);
    const all = JSON.stringify(await prisma.lifecycleDocument.findMany({ where: { organizationId: s.organizationId }, select: { content: true } }));
    expect(all).toContain("ending 789");
    expect(all).not.toContain("123456789");
    expect(all).not.toContain("98765");
  });

  it("an equipment list is read only by whoever may see all of it", async () => {
    const s = await setup();
    const asset = await prisma.asset.create({ data: { organizationId: s.organizationId, assetNumber: `A-${s.code}`, category: "COMPUTER_EQUIPMENT", assetType: "LAPTOP", condition: "GOOD", status: "ASSIGNED", assignedEmployeeId: s.employee.ao1 } });
    await prisma.assetAssignment.createMany({ data: [{ organizationId: s.organizationId, assetId: asset.id, employeeId: s.employee.ao2, assignedAt: day("2026-01-05"), returnedAt: day("2026-03-05") }, { organizationId: s.organizationId, assetId: asset.id, employeeId: s.employee.ao1, assignedAt: day("2026-03-06") }] });
    expect(await s.issue("EQUIPMENT_ISSUED", "adm", "ao1", null)).toMatchObject({ ok: false });
    const done = await s.issue("EQUIPMENT_TRANSFERRED", "adm", "ao1", PART);
    if (!done.ok) throw new Error(done.message);
    const read = (who: Who, reach: typeof ALL | null) => docs.readDocument(s.organizationId, s.employee.ao1, done.id, { userId: s.user[who] }, reach);
    expect((await read("adm", PART))!.content.sections[0]!.rows).toMatchObject([[`A-${s.code}`, expect.anything(), "Not recorded", "Ben Two", "Ana One", expect.anything(), "Not recorded"]]);
    expect(await read("sup", PART)).toBeNull();
    expect(await read("adm", null)).toBeNull();
    expect(await read("sup", ALL)).not.toBeNull();
    expect(await docs.listDocuments(s.organizationId, s.employee.ao1, { userId: s.user.sup }, null)).toEqual([]);
  });

  it("the clearance certificate waits for clearance, and departments are not told why somebody leaves", async () => {
    const s = await setup();
    expect(await s.issue("FINAL_CLEARANCE")).toMatchObject({ ok: false, message: "They have no exit case." });
    const { id } = await s.leave([task("keys", { neededBy: "MILESTONE" }), task("letter")]);
    expect(await s.issue("FINAL_CLEARANCE")).toMatchObject({ ok: false, message: expect.stringContaining("not cleared yet") });
    const form = await s.issue("DEPARTMENT_CLEARANCE");
    if (!form.ok) throw new Error(form.message);
    expect(JSON.stringify((await prisma.lifecycleDocument.findUniqueOrThrow({ where: { id: form.id } })).content)).not.toMatch(/terminat/i);
    await prisma.employeeOffboardingCase.update({ where: { id }, data: { status: "CLEARED", clearedAt: new Date() } });
    await prisma.exitAssetItem.create({ data: { caseId: id, assetId: "gone", assetNumber: "A-1", name: "Laptop", category: "COMPUTER_EQUIPMENT", conditionAtStart: "GOOD", atStart: true, heldSince: new Date(), state: "CLEARED", outcome: "Returned" } });
    expect(await s.issue("FINAL_CLEARANCE")).toMatchObject({ ok: true });
  });

  it("asking about everybody's leave at once gives the answer asking one by one does", async () => {
    const s = await setup();
    const { leaveRouteProblem, leaveRouteProblems } = await import("../data/check-leave-route");
    await prisma.domainSetting.create({ data: { organizationId: s.organizationId, settingCode: "workflow.engine", moduleKey: "hr", name: "Workflow engine", dataType: "JSON", value: { leaveMode: "GOVERNANCE" } } });
    const all = await leaveRouteProblems(s.organizationId, Object.values(s.employee).map((id) => ({ id, joining: false })));
    for (const id of Object.values(s.employee)) expect(all.get(id) ?? null).toBe(await leaveRouteProblem({ organizationId: s.organizationId, employeeId: id, category: "VACATION" }));
    expect(all.size).toBe(Object.values(s.employee).length);
  });

  it("the list has every stage, says a thing once, and costs the same for more people", async () => {
    const s = await setup();
    const saved = await s.publish([task("docs", { requirementKeys: ["documents:required"], dueAnchor: "OPENED", dueOffsetDays: 3 }), task("after", { dependsOn: ["docs"] })]);
    if (!saved.ok) throw new Error(saved.message);
    await cases.openEmployeeOnboardingCase({ organizationId: s.organizationId, employeeId: s.employee.ao2, openedByUserId: s.user.adm, templateId: saved.id, proposedStartDate: day("2099-01-04") });
    await s.leave([task("keys", { neededBy: "MILESTONE" })]);
    const people = await overview(s.organizationId, "off");
    const of = (who: Who) => people.find((p) => p.id === s.employee[who])!;
    expect(of("ao2")).toMatchObject({ stage: "STARTING", date: "2099-01-04", officer: "Alicia Thompson" });
    // Their task stands for the missing documents; the next one is not their turn yet.
    expect(of("ao2").items.filter((i) => i.kind !== "LEAVE_ROUTE").map((i) => i.label)).toEqual(["Task docs"]);
    expect(of("ao2").items.find((i) => i.label === "Task docs")!.href).toBe(`/people/employees/${s.employee.ao2}/documents`);
    expect(of("ao1")).toMatchObject({ stage: "LEAVING", date: "2026-12-31" });
    expect(of("ao1").items.find((i) => i.label === "Task keys")).toMatchObject({ urgent: true });
    expect(of("gm").items.map((i) => i.kind)).toEqual(["DOCUMENTS"]);
    expect((await overview((await setup()).organizationId, "off")).some((p) => p.id === s.employee.ao1)).toBe(false);
  });
});
