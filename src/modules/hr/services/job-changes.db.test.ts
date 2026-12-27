/**
 * Planned job changes: nobody moves early, someone else approves, the old
 * position stays on record, and an extra position ends by itself.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { JobChangeInput } from "@/src/modules/hr/lib/job-change";
import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;
const TODAY = "2026-12-14", START = "2027-01-04";
const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!url)("Job changes (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let jobs: typeof import("./job-changes");
  let impact: typeof import("./job-change-impact");
  let data: typeof import("../data/get-job-changes");
  let snapshot: typeof import("@/src/modules/governance/data/load-snapshot");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    jobs = await import("./job-changes");
    impact = await import("./job-change-impact");
    data = await import("../data/get-job-changes");
    snapshot = await import("@/src/modules/governance/data/load-snapshot");
  });

  /** gm and adm are in HR here. */
  async function setup(hr: Who[] = ["gm", "adm"], selfService = true) {
    const org = await makeDbOrg(prisma);
    if (selfService) await prisma.role.create({ data: { organizationId: org.organizationId, code: "EMPLOYEE", name: "Employee" } });
    const permission = await prisma.permission.upsert({ where: { code: "people.manage" }, update: {}, create: { code: "people.manage", name: "Manage people", moduleKey: "hr" } });
    const role = await prisma.role.create({ data: { code: `HR_${org.code}`, name: `HR ${org.code}`, permissions: { create: { permissionId: permission.id } } } });
    for (const who of hr) await prisma.userRole.create({ data: { userId: org.user[who], roleId: role.id } });
    const as = (who: Who) => ({ userId: org.user[who], employeeId: org.employee[who], organizationId: org.organizationId });
    const input = (who: Who, to: Who, over: Partial<JobChangeInput> = {}): JobChangeInput => ({ employeeId: org.employee[who], kind: "TRANSFER", effectiveFrom: START, effectiveTo: "", departmentId: "", positionId: org.seat[to], reportsToPositionId: "", referenceNumber: "", reason: "Needed there.", notes: "", ...over });
    const propose = async (by: Who, who: Who, to: Who, over: Partial<JobChangeInput> = {}) => jobs.proposeJobChange(as(by), { ...input(who, to, over), departmentId: over.departmentId ?? (await prisma.position.findUniqueOrThrow({ where: { id: org.seat[to] } })).departmentId }, TODAY);
    const row = (id: string) => prisma.employeeJobChange.findUniqueOrThrow({ where: { id } });
    const decide = async (by: Who, id: string, approve = true, today = TODAY) => jobs.decideJobChange(as(by), { id, approve, note: approve ? "" : "Not this year.", seen: (await row(id)).updatedAt.toISOString() }, [], today);
    const seats = (who: Who) => prisma.employeeAssignment.findMany({ where: { employeeId: org.employee[who] }, orderBy: { startDate: "asc" } });
    const person = (who: Who) => prisma.employee.findUniqueOrThrow({ where: { id: org.employee[who] } });
    const ok = (r: Awaited<ReturnType<typeof propose>>) => { if (!r.ok) throw new Error(r.message); return r.id; };
    return { ...org, as, input, propose, row, decide, seats, person, ok };
  }

  it("moves nobody before the day, then once, keeping the old position on record", async () => {
    const s = await setup();
    await prisma.employeeAssignment.updateMany({ where: { employeeId: s.employee.ao1 }, data: { reportsToPositionId: s.seat.adm } });
    const id = s.ok(await s.propose("gm", "ao1", "ao2"));
    expect(await s.decide("adm", id)).toMatchObject({ ok: true, message: expect.stringContaining("takes effect on") });
    await jobs.applyDueJobChanges("2027-01-03");
    expect((await s.person("ao1")).positionId).toBe(s.seat.ao1);
    expect(await Promise.all([jobs.applyJobChange(id, START), jobs.applyJobChange(id, START)])).toEqual(expect.arrayContaining(["APPLIED", "NOTHING"]));
    const [was, is, ...more] = await s.seats("ao1");
    expect(more).toEqual([]);
    expect(was).toMatchObject({ positionId: s.seat.ao1, isCurrent: false, endDate: day("2027-01-03") });
    // The line that was set for the old position does not follow them.
    expect(is).toMatchObject({ positionId: s.seat.ao2, isCurrent: true, startDate: day(START), reportsToPositionId: null });
    expect((await s.person("ao1")).positionId).toBe(s.seat.ao2);
    expect(await s.row(id)).toMatchObject({ status: "APPLIED", problem: null, appliedAssignmentId: is!.id });
    const salary = await prisma.employmentContract.findUniqueOrThrow({ where: { id: s.contract.ao1 } });
    expect(Number(salary.baseSalary)).toBe(1000);
  });

  it("needs a second person, and tells them", async () => {
    const s = await setup();
    const id = s.ok(await s.propose("gm", "ao1", "ao2"));
    expect(await s.decide("gm", id)).toMatchObject({ ok: false, message: expect.stringContaining("You proposed this") });
    const told = await prisma.notification.findFirstOrThrow({ where: { relatedId: id }, include: { recipients: true } });
    expect(told.recipients.map((r) => r.userId)).toEqual([s.user.adm]);
    expect(await data.listWaitingJobChanges(s.organizationId, { userId: s.user.adm, employeeId: s.employee.adm })).toMatchObject([{ id, mine: false }]);
    expect(await data.listWaitingJobChanges(s.organizationId, { userId: s.user.gm, employeeId: s.employee.gm })).toMatchObject([{ id, mine: true }]);
    expect(await s.decide("adm", id, false)).toMatchObject({ ok: true });
    expect(await s.decide("adm", id)).toMatchObject({ ok: false });
    expect(await s.row(id)).toMatchObject({ status: "DECLINED", decisionNote: "Not this year." });
  });

  it("the only person in HR may approve their own proposal, and the log says so", async () => {
    const s = await setup(["adm"]);
    const id = s.ok(await s.propose("adm", "ao1", "ao2"));
    expect(await s.decide("adm", id)).toMatchObject({ ok: true });
    expect(await prisma.auditEvent.findFirstOrThrow({ where: { entityId: id, action: "APPROVE" } })).toMatchObject({ description: expect.stringContaining("because nobody else could") });
  });

  it("nobody plans or decides their own", async () => {
    const s = await setup();
    expect(await s.propose("adm", "adm", "fin")).toMatchObject({ ok: false, message: expect.stringContaining("your own position") });
    const id = s.ok(await s.propose("gm", "adm", "fin"));
    expect(await s.decide("adm", id)).toMatchObject({ ok: false, message: expect.stringContaining("about you") });
    expect(await jobs.cancelJobChange(s.as("adm"), { id, reason: "No thank you." })).toMatchObject({ ok: false });
  });

  it("two administrators at once: one plan, one decision", async () => {
    const s = await setup(["gm", "adm", "fin"]);
    const both = await Promise.all([s.propose("gm", "ao1", "ao2"), s.propose("adm", "ao1", "sup")]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(both.find((r) => !r.ok)).toMatchObject({ message: expect.stringContaining("already planned") });
    const id = s.ok(both.find((r) => r.ok)!);
    const by = (await s.row(id)).proposedByUserId === s.user.gm ? (["adm", "fin"] as const) : (["gm", "fin"] as const);
    const answers = await Promise.all([s.decide(by[0], id, true), s.decide(by[1], id, false)]);
    expect(answers.filter((r) => r.ok)).toHaveLength(1);
    expect(answers.find((r) => !r.ok)).toMatchObject({ message: expect.stringMatching(/already decided|has changed/) });
  });

  it("does not apply over a change made meanwhile: it stops, says why once, and can be cancelled", async () => {
    const s = await setup();
    const id = s.ok(await s.propose("gm", "ao1", "ao2"));
    await s.decide("adm", id);
    const { assignEmployeeToPosition } = await import("./assign-employee-to-position");
    await assignEmployeeToPosition({ employeeId: s.employee.ao1, departmentId: s.depts.admin!, positionId: s.seat.adm, assignmentType: "REASSIGNMENT", startDate: day("2026-12-20"), actorUserId: s.user.gm, audit: { ipAddress: null, userAgent: null, clientHostName: null } });
    expect(await jobs.applyJobChange(id, START)).toBe("STOPPED");
    expect(await jobs.applyJobChange(id, START)).toBe("STOPPED");
    expect(await s.row(id)).toMatchObject({ status: "APPROVED", problem: expect.stringContaining("changed position since") });
    expect(await prisma.notification.count({ where: { relatedId: id, title: "A job change could not take effect" } })).toBe(1);
    expect((await s.person("ao1")).positionId).toBe(s.seat.adm);
    expect(await jobs.cancelJobChange(s.as("gm"), { id, reason: "Overtaken by the other move." })).toMatchObject({ ok: true });
    expect(await jobs.applyJobChange(id, START)).toBe("NOTHING");
  });

  it("acting: their own position stays, the extra one is live only on its days", async () => {
    const s = await setup();
    const id = s.ok(await s.propose("gm", "sup", "fin", { kind: "ACTING_APPOINTMENT", effectiveFrom: TODAY, effectiveTo: "2027-01-31" }));
    expect(await s.decide("adm", id)).toMatchObject({ ok: true, message: "Approved, and in effect now." });
    expect((await s.person("sup")).positionId).toBe(s.seat.sup);
    const [own, extra] = await s.seats("sup");
    expect(own).toMatchObject({ isCurrent: true, endDate: null });
    expect(extra).toMatchObject({ isSecondary: true, isCurrent: false, isActing: true, endDate: day("2027-01-31") });
    const holds = async (on: string) => (await snapshot.loadOrgSnapshot(s.organizationId, { asOf: day(on) })).positions.get(s.seat.fin)!.holderIds.includes(s.employee.sup);
    expect([await holds("2026-12-13"), await holds(TODAY), await holds("2027-01-31"), await holds("2027-02-01")]).toEqual([false, true, true, false]);
    expect(await s.propose("gm", "sup", "fin", { kind: "SECONDMENT", effectiveFrom: "2027-01-10", effectiveTo: "2027-02-10" })).toMatchObject({ ok: false, message: expect.stringContaining("already holds") });
    expect(await jobs.endExtraSeat(s.as("gm"), { id, lastDay: "2026-12-13", reason: "Came back early." }, "2026-12-16")).toMatchObject({ ok: false });
    expect(await jobs.endExtraSeat(s.as("gm"), { id, lastDay: "2026-12-15", reason: "Came back early." }, "2026-12-16")).toMatchObject({ ok: true });
    expect([await holds("2026-12-15"), await holds("2026-12-16")]).toEqual([true, false]);
  });

  it("acting: signs only what it was given, given before it starts, and never by the person themself", async () => {
    const s = await setup();
    const setup2 = await import("@/src/modules/governance/services/authority-setup");
    const { checkActor, resolveStage } = await import("@/src/modules/governance/lib/authority");
    const { request, stage } = await import("@/src/modules/governance/lib/fixture");
    const from = isoIn(5), to = isoIn(20);
    const id = s.ok(await s.propose("gm", "sup", "fin", { kind: "ACTING_APPOINTMENT", effectiveFrom: from, effectiveTo: to }));
    const give = (by: Who, over: object = {}) => setup2.grantAuthority({ userId: s.user[by], organizationId: s.organizationId }, { name: "Acting", holderType: "ACTING", holderId: id, actions: ["APPROVE"], requestTypes: ["leave"], scopeType: "ORGANIZATION", scopeId: null, maxDays: 5, effectiveFrom: day("2020-01-01"), canDelegate: true, reason: "Covers the vacancy.", ...over });
    expect(await give("adm")).toMatchObject({ ok: false });
    await s.decide("adm", id);
    expect(await give("adm", { reason: "" })).toMatchObject({ ok: false, message: "Give a reason." });
    expect(await give("sup")).toMatchObject({ ok: false, message: expect.stringContaining("yourself") });
    const given = await give("adm");
    if (!given.ok) throw new Error(given.message);
    const row = await prisma.signingAuthority.findFirstOrThrow({ where: { organizationId: s.organizationId, reference: given.reference } });
    expect(row).toMatchObject({ holderType: "ACTING", holderId: id, effectiveFrom: day(from), effectiveTo: null, canDelegate: false, grantedByUserId: s.user.adm });

    await prisma.employee.update({ where: { id: s.employee.fin }, data: { employmentStatus: "SUSPENDED" } });
    const asked = stage({ key: "a", selector: { kind: "POSITION", positionId: s.seat.fin } });
    const ask = async (on: string, days = 5) => {
      const r = resolveStage(await snapshot.loadOrgSnapshot(s.organizationId, { asOf: day(on) }), asked, request({ subjectEmployeeId: s.employee.ao2, initiatorUserId: s.user.ao2, days, asOf: day(on) }));
      return r.status === "RESOLVED" ? r.officers[0]!.capacity : r.status;
    };
    expect([await ask(isoIn(0)), await ask(from), await ask(from, 6), await ask(to), await ask(isoIn(21))]).toEqual(["SUPERIOR", "ACTING", "SUPERIOR", "ACTING", "SUPERIOR"]);
    expect(await jobs.applyJobChange(id, from)).toBe("APPLIED");
    expect([await ask(from), await ask(to), await ask(isoIn(21))]).toEqual(["ACTING", "ACTING", "SUPERIOR"]);
    expect(await setup2.revokeAuthority({ userId: s.user.adm, organizationId: s.organizationId }, row.id, "No longer needed")).toMatchObject({ ok: true });
    expect(await ask(from)).toBe("SUPERIOR");
    const org = await snapshot.loadOrgSnapshot(s.organizationId, { asOf: day(from) });
    expect(checkActor(org, s.user.sup, [], { assigneeUserId: s.user.sup, capabilityCode: null, delegationId: null, capacity: "ACTING", onBehalfOfUserId: s.user.fin, authorityReference: given.reference }, { action: "APPROVE", request: request({ subjectEmployeeId: s.employee.ao2, asOf: day(from) }) })).toMatchObject({ ok: false });
  });

  it("acting, then given the position for good: the acting time ends the day before", async () => {
    const s = await setup();
    const acting = s.ok(await s.propose("gm", "sup", "fin", { kind: "ACTING_APPOINTMENT", effectiveFrom: TODAY, effectiveTo: "2027-03-31" }));
    await s.decide("adm", acting);
    const id = s.ok(await s.propose("gm", "sup", "fin", { kind: "PROMOTION" }));
    await s.decide("adm", id);
    expect(await jobs.applyJobChange(id, START)).toBe("APPLIED");
    expect((await s.seats("sup")).filter((r) => r.isSecondary)).toMatchObject([{ endDate: day("2027-01-03") }]);
    expect((await s.row(acting)).effectiveTo).toEqual(day("2027-01-03"));
  });

  it("access that can't be changed does not undo the move, and is tried again", async () => {
    const s = await setup(["gm", "adm"], false);
    const id = s.ok(await s.propose("gm", "ao1", "ao2"));
    await s.decide("adm", id);
    expect(await jobs.applyJobChange(id, START)).toBe("APPLIED");
    expect((await s.person("ao1")).positionId).toBe(s.seat.ao2);
    expect((await s.row(id)).problem).toContain("access in the app could not be changed yet");
    await prisma.role.create({ data: { organizationId: s.organizationId, code: "EMPLOYEE", name: "Employee" } });
    await jobs.applyDueJobChanges(START);
    expect(await s.row(id)).toMatchObject({ status: "APPLIED", problem: null });
  });

  it("refuses what does not fit", async () => {
    const s = await setup();
    expect(await s.propose("gm", "ao1", "ao1")).toMatchObject({ ok: false, message: expect.stringContaining("already in that position") });
    expect(await s.propose("gm", "ao1", "ao2", { effectiveFrom: "2023-12-01" })).toMatchObject({ ok: false, message: expect.stringContaining("Choose a later day") });
    expect(await s.propose("gm", "ao1", "ao2", { departmentId: s.depts.admin! })).toMatchObject({ ok: false, message: expect.stringContaining("not in use in that department") });
    // fin answers to gm, so gm's seat can't answer to fin.
    expect(await s.propose("adm", "ao1", "gm", { reportsToPositionId: s.seat.fin })).toMatchObject({ ok: false, message: expect.stringContaining("answers to theirs") });
    const other = await setup();
    expect(await jobs.proposeJobChange(other.as("gm"), { ...s.input("ao1", "ao2"), departmentId: s.depts.accounts! }, TODAY)).toMatchObject({ ok: false, message: "We couldn't find this person. Their record may have been deleted — refresh the page." });
    await prisma.employeeOffboardingCase.create({ data: { organizationId: s.organizationId, employeeId: s.employee.ao1, lastWorkingDate: day("2026-12-31"), reason: "RESIGNATION" } });
    expect(await s.propose("gm", "ao1", "ao2")).toMatchObject({ ok: false, message: expect.stringContaining("is leaving") });
  });

  it("works out every area, changes nothing, and follows the same rules as the real move", async () => {
    const s = await setup();
    const { stage } = await import("@/src/modules/governance/lib/fixture");
    const before = await prisma.employeeAssignment.findMany({ where: { employee: { organizationId: s.organizationId } } });
    const definition = await s.publish([stage({ key: "boss" })]);
    const template = await prisma.workflowTemplate.create({ data: { organizationId: s.organizationId, name: "Leave", family: "leave", definitionId: definition.id, isActive: true } });
    await prisma.governanceRule.create({ data: { organizationId: s.organizationId, kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", templateId: template.id, effectiveFrom: day("2026-01-01") } });
    const asset = await prisma.asset.create({ data: { organizationId: s.organizationId, assetNumber: `A-${s.code}`, category: "COMPUTER_EQUIPMENT", assetType: "LAPTOP", condition: "GOOD", status: "ASSIGNED", assignedEmployeeId: s.employee.ao1 } });
    await prisma.assetAssignment.create({ data: { organizationId: s.organizationId, assetId: asset.id, employeeId: s.employee.ao1, assignmentType: "ISSUE" } });
    const rows = await impact.assessSeatChange(s.organizationId, s.employee.ao1, { placement: "MOVE", departmentId: s.depts.admin!, positionId: s.seat.adm, reportsToPositionId: null, from: START, to: null });
    const of = (area: string) => rows.find((r) => r.area === area)!;
    expect(rows).toHaveLength(12);
    expect(rows.filter((r) => r.state === "UNKNOWN")).toEqual([]);
    expect(of("REPORTING").text).toContain("General Manager (Gita Moore) instead of Accounts Supervisor (Sam Uddin)");
    expect(of("APPROVALS").lines.join()).toContain("Sam Uddin → Gita Moore");
    expect(of("EQUIPMENT")).toMatchObject({ state: "HAND", lines: ["1 item is in their name"] });
    expect(of("PAY").text).toContain("Salary, allowances and tax stay as they are");
    expect(JSON.stringify(rows)).not.toContain("1000");
    expect(of("JOB_DESCRIPTION").state).toBe("HAND");
    expect(await prisma.employeeAssignment.findMany({ where: { employee: { organizationId: s.organizationId } } })).toEqual(before);
  });
});
