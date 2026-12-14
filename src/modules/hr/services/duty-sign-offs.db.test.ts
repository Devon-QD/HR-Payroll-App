/**
 * Assumption of duty against a real database.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

vi.mock("server-only", () => ({}));
const clock = vi.hoisted(() => ({ today: "2026-12-14" }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<typeof import("@/src/lib/today")>()), todayIsoDate: () => clock.today }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Assumption of duty (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let duty: typeof import("./duty-sign-offs");
  let data: typeof import("../data/get-duty-sign-offs");
  let notify: typeof import("./notify-duty-sign-offs").notifyDutySignOffs;
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    duty = await import("./duty-sign-offs");
    data = await import("../data/get-duty-sign-offs");
    notify = (await import("./notify-duty-sign-offs")).notifyDutySignOffs;
  });

  /** An organisation whose forms start on 14 December 2026. */
  async function setup() {
    const org = await makeDbOrg(prisma);
    const run = (today: string) => { clock.today = today; return duty.prepareDutySignOffs(today, org.organizationId); };
    await run("2026-12-14");
    const as = (who: Who, isHr = who === "adm") => ({ userId: org.user[who], employeeId: org.employee[who], organizationId: org.organizationId, isHr });
    const reader = (who: Who) => ({ userId: org.user[who], employeeId: org.employee[who], canAny: (...codes: string[]) => who === "adm" && codes.includes("leave.manage") });
    const forms = () => prisma.dutySignOff.findMany({ where: { organizationId: org.organizationId }, orderBy: { reference: "asc" } });
    const only = async () => { const all = await forms(); expect(all).toHaveLength(1); return all[0]!; };
    const request = (id: string) => prisma.leaveRequest.findUniqueOrThrow({ where: { id } });
    return { ...org, run, as, reader, forms, only, request };
  }

  it("starts one form on the day they are due back, and none for the past", async () => {
    const s = await setup();
    await s.away("ao2", "2026-11-02", "2026-11-06");
    const leave = await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-20");
    expect(await s.forms()).toHaveLength(0);
    await Promise.all([s.run("2026-12-21"), s.run("2026-12-21")]);
    const form = await s.only();
    expect(form).toMatchObject({ kind: "LEAVE", status: "AWAITING_EMPLOYEE", leaveRequestId: leave.id, expectedOn: day("2026-12-21"), supervisorUserId: s.user.sup, reference: "RD-2026-0001" });
    expect(form.details).toMatchObject({ name: "Ana One", supervisor: "Sam Uddin", about: "Vacation leave", from: "2026-12-14", to: "2026-12-18" });
    expect(await prisma.notification.count({ where: { relatedId: form.id } })).toBe(1);
  });

  it("employee signs, supervisor confirms, and the leave says they are back", async () => {
    const s = await setup();
    const leave = await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    const { id } = await s.only();
    const signed = { id, day: "2026-12-21", note: "" };
    expect(await duty.signDuty(s.as("sup"), signed)).toMatchObject({ ok: false });
    expect(await duty.confirmDuty(s.as("sup"), signed)).toMatchObject({ ok: false });
    expect((await Promise.all([duty.signDuty(s.as("ao1"), signed), duty.signDuty(s.as("ao1"), signed)])).filter((r) => r.ok)).toHaveLength(1);
    expect(await data.listDutyTodos(s.organizationId, s.reader("sup"), "2026-12-21")).toMatchObject([{ id, ask: "Confirm" }]);
    expect(await duty.confirmDuty(s.as("ao2"), signed)).toMatchObject({ ok: false });
    expect(await duty.confirmDuty(s.as("ao1", true), signed)).toMatchObject({ ok: false });
    expect(await duty.confirmDuty(s.as("sup"), signed)).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "COMPLETED", employeeSignedName: "Ana One", supervisorSignedName: "Sam Uddin", confirmedOn: day("2026-12-21") });
    expect(await s.request(leave.id)).toMatchObject({ returnConfirmedAt: day("2026-12-21"), returnConfirmedByUserId: s.user.sup });
    expect(await data.getDutyPage(s.organizationId, id, s.reader("ao2"))).toBeNull();
    await s.run("2026-12-22");
    expect(await s.forms()).toHaveLength(1);
  });

  it("a late day goes to HR, who must say what was done", async () => {
    const s = await setup();
    await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    const { id } = await s.only();
    await s.run("2026-12-23");
    expect(await duty.reportNotBack(s.as("sup"), { id, note: "No call" }, "2026-12-22")).toMatchObject({ ok: true });
    expect(await data.listDutyTodos(s.organizationId, s.reader("adm"), "2026-12-22")).toMatchObject([{ id, ask: "Not at work" }]);
    expect(await data.listReturnsNotConfirmed(s.organizationId, s.reader("sup"), "2026-12-22")).toMatchObject([{ id, notBack: true }]);
    expect(await data.listReturnsNotConfirmed(s.organizationId, s.reader("ao2"), "2026-12-22")).toEqual([]);
    expect(await duty.signDuty(s.as("ao1"), { id, day: "2026-12-21", note: "" })).toMatchObject({ ok: true });
    expect(await duty.confirmDuty(s.as("sup"), { id, day: "2026-12-23", note: "" })).toMatchObject({ ok: false });
    expect(await duty.confirmDuty(s.as("sup"), { id, day: "2026-12-23", note: "Came in on Wednesday" })).toMatchObject({ ok: true });
    expect((await s.only()).status).toBe("AWAITING_HR");
    expect(await duty.settleDuty(s.as("sup"), { id, day: null, note: "x" })).toMatchObject({ ok: false });
    expect(await duty.settleDuty(s.as("adm"), { id, day: null, note: "" })).toMatchObject({ ok: false });
    expect(await duty.settleDuty(s.as("adm"), { id, day: null, note: "Two days recorded as an absence" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "COMPLETED", confirmedOn: day("2026-12-23") });
  });

  it("back early, but the balance can't be moved: the day is kept and HR is asked", async () => {
    const s = await setup();
    const leave = await s.away("ao1", "2026-12-14", "2026-12-18");
    clock.today = "2026-12-16";
    expect(await duty.leaveDutyState(s.organizationId, leave.id)).toEqual({ replaces: true, early: true });
    expect(await duty.openEarlyReturn(s.as("ao2"), leave.id)).toMatchObject({ ok: false });
    const opened = await duty.openEarlyReturn(s.as("ao1"), leave.id);
    expect(opened).toMatchObject({ ok: true });
    expect(await data.listDutyTodos(s.organizationId, s.reader("ao1"), "2026-12-16")).toEqual([]);
    expect(await duty.signDuty(s.as("ao1"), { id: opened.id!, day: "2026-12-16", note: "" })).toMatchObject({ ok: true });
    expect(await duty.confirmDuty(s.as("sup"), { id: opened.id!, day: "2026-12-16", note: "" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "AWAITING_HR", expectedOn: day("2026-12-21") });
    expect((await s.request(leave.id)).returnConfirmedAt).toEqual(day("2026-12-16"));
  });

  /** Approved leave whose days are taken from the balance, as approval leaves it. */
  async function taken(s: Awaited<ReturnType<typeof setup>>, who: Who = "ao1") {
    const leave = await s.away(who, "2026-12-14", "2026-12-18");
    await prisma.employeeLeaveBalance.updateMany({ where: { employeeId: s.employee[who] }, data: { reserved: 0, taken: 5 } });
    expect(await s.balance(who)).toEqual({ reserved: 0, taken: 5, available: 15 });
    return leave;
  }

  it("back early: confirming it ends the leave and gives the days back; starting again undoes both", async () => {
    const s = await setup();
    const leave = await taken(s);
    clock.today = "2026-12-16";
    const { id } = (await duty.openEarlyReturn(s.as("ao1"), leave.id)) as { id: string };
    expect(await duty.signDuty(s.as("ao1"), { id, day: "2026-12-16", note: "" })).toMatchObject({ ok: true });
    expect(await s.balance("ao1")).toMatchObject({ taken: 5 });
    expect((await Promise.all([1, 2].map(() => duty.confirmDuty(s.as("sup"), { id, day: "2026-12-16", note: "" })))).filter((r) => r.ok)).toHaveLength(1);
    expect(await s.only()).toMatchObject({ status: "COMPLETED", leaveEndWas: day("2026-12-18") });
    expect(Number((await s.only()).leaveDaysReturned)).toBe(3);
    expect(await s.request(leave.id)).toMatchObject({ status: "APPROVED", endDate: day("2026-12-15"), returnConfirmedAt: day("2026-12-16") });
    expect(await s.balance("ao1")).toEqual({ reserved: 0, taken: 2, available: 18 });
    expect(await prisma.leaveRequestDay.count({ where: { leaveRequestId: leave.id } })).toBe(2);
    await s.run("2026-12-21");
    expect(await s.forms()).toHaveLength(1);

    expect(await duty.reopenDuty(s.as("adm"), { id, reason: "Wrong person" })).toMatchObject({ ok: true });
    expect(await s.request(leave.id)).toMatchObject({ endDate: day("2026-12-18"), returnConfirmedAt: null });
    expect(await s.balance("ao1")).toEqual({ reserved: 0, taken: 5, available: 15 });
  });

  it("leave that never came out of a balance is shortened without touching one", async () => {
    const s = await setup();
    const leave = await taken(s);
    await prisma.leaveRequest.update({ where: { id: leave.id }, data: { leaveBalanceId: null } });
    clock.today = "2026-12-16";
    const { id } = (await duty.openEarlyReturn(s.as("adm"), leave.id)) as { id: string };
    expect(await duty.recordPaperDuty(s.as("adm"), { id, day: "2026-12-16", note: "" })).toMatchObject({ ok: true, message: "Recorded. The leave now ends earlier." });
    expect(await s.request(leave.id)).toMatchObject({ endDate: day("2026-12-15"), leaveBalanceId: null });
    expect(await s.balance("ao1")).toEqual({ reserved: 0, taken: 5, available: 15 });
  });

  it("called back: told by the supervisor, asked on the day, and the leave ends when confirmed", async () => {
    const s = await setup();
    const leave = await taken(s);
    clock.today = "2026-12-15";
    const ask = { leaveRequestId: leave.id, day: "2026-12-17", reason: "Audit visit" };
    for (const who of ["ao1", "ao2"] as const) expect(await duty.recallFromLeave(s.as(who), ask)).toMatchObject({ ok: false });
    expect(await duty.recallFromLeave(s.as("ao1", true), ask)).toMatchObject({ ok: false });
    expect(await duty.recallFromLeave(s.as("sup"), { ...ask, day: "2026-12-21" })).toMatchObject({ ok: false });
    expect(await duty.recallFromLeave(s.as("sup"), ask)).toMatchObject({ ok: true });
    expect(await duty.recallFromLeave(s.as("sup"), ask)).toMatchObject({ ok: false });
    const { id } = await s.only();
    expect(await prisma.emailDelivery.count({ where: { relatedId: id } })).toBe(1);
    // The daily run keeps the day they were called for, and nothing is asked before it.
    await s.run("2026-12-16");
    expect(await s.only()).toMatchObject({ expectedOn: day("2026-12-17"), status: "AWAITING_EMPLOYEE" });
    const me = { userId: s.user.ao1, employeeId: s.employee.ao1 };
    expect(await data.getDutyDue(me, "2026-12-16")).toBeNull();
    expect(await data.getDutyDue(me, "2026-12-17")).toMatchObject({ id, kind: "LEAVE", recallReason: "Audit visit", day: "2026-12-17", max: "2026-12-17" });
    clock.today = "2026-12-17";
    await duty.signDuty(s.as("ao1"), { id, day: "2026-12-17", note: "" });
    expect(await duty.confirmDuty(s.as("sup"), { id, day: "2026-12-17", note: "" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "COMPLETED" });
    expect((await s.request(leave.id)).endDate).toEqual(day("2026-12-16"));
    expect(await s.balance("ao1")).toEqual({ reserved: 0, taken: 3, available: 17 });
  });

  it("a call back that is withdrawn leaves the leave alone", async () => {
    const s = await setup();
    const leave = await taken(s);
    clock.today = "2026-12-15";
    await duty.recallFromLeave(s.as("adm"), { leaveRequestId: leave.id, day: "2026-12-16", reason: "Audit visit" });
    const { id } = await s.only();
    expect(await duty.dropRecall(s.as("ao1"), { id })).toMatchObject({ ok: false });
    expect(await duty.dropRecall(s.as("sup"), { id })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ recalledFor: null, expectedOn: day("2026-12-21"), status: "AWAITING_EMPLOYEE" });
    expect(await s.balance("ao1")).toMatchObject({ taken: 5 });
    expect(await duty.recallFromLeave(s.as("sup"), { leaveRequestId: leave.id, day: "2026-12-17", reason: "Needed again" })).toMatchObject({ ok: true });
  });

  it("a new employee is asked for an assumption of duty until they sign, or for the day if not yet at work", async () => {
    const s = await setup();
    await prisma.employmentContract.update({ where: { id: s.contract.ao2 }, data: { startDate: day("2026-12-15"), changeType: "INITIAL" } });
    const me = { userId: s.user.ao2, employeeId: s.employee.ao2 };
    await s.run("2026-12-14");
    expect(await data.getDutyDue(me)).toBeNull();
    await s.run("2026-12-15");
    const form = await s.only();
    expect(form).toMatchObject({ kind: "CONTRACT", reference: "AD-2026-0001" });
    expect(await data.getDutyDue(me)).toMatchObject({ id: form.id, kind: "CONTRACT" });
    expect(await duty.reportNotBack(s.as("ao2"), { id: form.id, note: "Starting Thursday" })).toMatchObject({ ok: true });
    const said = (await s.only()).notBackAt!;
    const { isoDateInTimeZone } = await import("@/src/lib/today");
    const dayAfter = new Date(said.getTime() + 86_400_000);
    expect(await data.getDutyDue(me, isoDateInTimeZone(said))).toBeNull();
    expect(await data.getDutyDue(me, isoDateInTimeZone(dayAfter) > "2026-12-15" ? isoDateInTimeZone(dayAfter) : "2026-12-16")).toMatchObject({ id: form.id });
    clock.today = "2026-12-17";
    await duty.signDuty(s.as("ao2"), { id: form.id, day: "2026-12-16", note: "" });
    // Their supervisor has not confirmed yet, but the employee is not kept waiting.
    expect(await data.getDutyDue(me, "2026-12-18")).toBeNull();
    expect(await duty.signDuty(s.as("ao2"), { id: form.id, day: "2026-12-17", note: "I wrote the wrong day" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ resumedOn: day("2026-12-17"), status: "AWAITING_SUPERVISOR" });
  });

  it("deleted: gone everywhere, not started again by itself, and HR can start it again", async () => {
    const s = await setup();
    const leave = await taken(s);
    await s.run("2026-12-21");
    const { id } = await s.only();
    expect(await duty.removeDuty(s.as("ao1"), { id, reason: "Nope" })).toMatchObject({ ok: false });
    expect(await duty.removeDuty(s.as("adm"), { id, reason: "Started in error" })).toMatchObject({ ok: true });
    await s.run("2026-12-22");
    expect(await s.forms()).toHaveLength(1);
    expect(await data.getDutyPage(s.organizationId, id, s.reader("adm"))).toBeNull();
    expect(await data.getDutyFor(s.organizationId, { leaveRequestId: leave.id })).toBeNull();
    expect((await data.listDutyForms(s.organizationId, s.reader("adm"))).finished).toEqual([]);
    expect(await duty.startForm(s.as("sup"), { leaveRequestId: leave.id })).toMatchObject({ ok: false });
    expect(await duty.startForm(s.as("adm"), { leaveRequestId: leave.id })).toMatchObject({ ok: true, id });
    expect(await s.only()).toMatchObject({ status: "AWAITING_EMPLOYEE", deletedAt: null, cancelReason: null });
  });

  it("a renewed contract needs its own form, and an older signature on file is kept", async () => {
    const s = await setup();
    const before = day("2024-01-02");
    await prisma.employeeFileChecklistItem.create({ data: { organizationId: s.organizationId, employeeId: s.employee.ao1, itemType: "ASSUMPTION_OF_DUTY", assumptionOfDutySignedAt: before } });
    for (const [who, changeType] of [["ao1", "RENEWAL"], ["ao2", "AMENDMENT"]] as const) {
      await prisma.employmentContract.update({ where: { id: s.contract[who] }, data: { status: "SUPERSEDED", isCurrent: false } });
      await prisma.employmentContract.create({ data: { employeeId: s.employee[who], contractNumber: `C-${s.code}-${who}`, contractType: "FIXED_TERM", changeType, status: "ACTIVE", isCurrent: true, startDate: day("2027-01-01"), endDate: day("2027-12-31"), jobTitle: "Accounts Officer", baseSalary: 1000 } });
    }
    await prisma.organizationHoliday.create({ data: { organizationId: s.organizationId, name: "New Year's Day", holidayDate: day("2027-01-01") } });
    await s.run("2027-01-04");
    const form = await s.only();
    expect(form).toMatchObject({ kind: "CONTRACT", employeeId: s.employee.ao1, expectedOn: day("2027-01-04"), reference: "AD-2027-0001" });
    expect(await duty.recordPaperDuty(s.as("ao1", true), { id: form.id, day: "2027-01-04", note: "" })).toMatchObject({ ok: false });
    expect(await duty.recordPaperDuty(s.as("adm"), { id: form.id, day: "2027-01-04", note: "In the file room" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "COMPLETED", onPaper: true, employeeSignedName: "Ana One" });
    expect((await prisma.employeeFileChecklistItem.findFirstOrThrow({ where: { employeeId: s.employee.ao1 } })).assumptionOfDutySignedAt).toEqual(before);
  });

  it("follows the leave until it is signed: longer, then cancelled", async () => {
    const s = await setup();
    const leave = await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    await prisma.leaveRequest.update({ where: { id: leave.id }, data: { endDate: day("2026-12-23") } });
    await s.run("2026-12-21");
    expect(await s.only()).toMatchObject({ status: "AWAITING_EMPLOYEE", expectedOn: day("2026-12-24"), details: expect.objectContaining({ to: "2026-12-23" }) });
    expect(await data.listDutyTodos(s.organizationId, s.reader("ao1"), "2026-12-21")).toEqual([]);
    await prisma.leaveRequest.update({ where: { id: leave.id }, data: { status: "CANCELLED" } });
    await s.run("2026-12-21");
    expect(await s.only()).toMatchObject({ status: "CANCELLED", cancelReason: "The leave was cancelled." });
  });

  it("with nobody above them, HR confirms the day", async () => {
    const s = await setup();
    await s.away("gm", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    const { id } = await s.only();
    expect(await duty.signDuty(s.as("gm"), { id, day: "2026-12-21", note: "" })).toMatchObject({ ok: true });
    expect((await s.only()).status).toBe("AWAITING_HR");
    expect(await duty.settleDuty(s.as("adm"), { id, day: "2026-12-21", note: "" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "COMPLETED", confirmedOn: day("2026-12-21") });
  });

  it("can be started again, which takes back only what it wrote on the leave", async () => {
    const s = await setup();
    const leave = await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    const { id } = await s.only();
    await duty.recordPaperDuty(s.as("adm"), { id, day: "2026-12-21", note: "" });
    expect(await duty.reopenDuty(s.as("ao1"), { id, reason: "Wrong" })).toMatchObject({ ok: false });
    expect(await duty.reopenDuty(s.as("adm"), { id, reason: "Wrong person signed" })).toMatchObject({ ok: true });
    expect(await s.only()).toMatchObject({ status: "AWAITING_EMPLOYEE", employeeSignedAt: null, confirmedOn: null, onPaper: false });
    expect((await s.request(leave.id)).returnConfirmedAt).toBeNull();
    const log = await prisma.auditEvent.findFirstOrThrow({ where: { entityId: id, description: { contains: "again" } } });
    expect(log.oldValues).toMatchObject({ status: "COMPLETED", employeeSignedName: "Ana One" });
  });

  it("switched off, it starts nothing; on again, it does not ask about the gap", async () => {
    const s = await setup();
    const rules = { vacation: true, otherLeaveDays: 3, contracts: true, popup: true };
    await duty.saveDutySettings(s.as("adm"), { on: false, ...rules }, "2026-12-14");
    await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    await duty.saveDutySettings(s.as("adm"), { on: true, ...rules }, "2026-12-22");
    await s.run("2026-12-22");
    expect(await s.forms()).toHaveLength(0);
    expect(await duty.loadDutySettings(s.organizationId)).toMatchObject({ on: true, from: "2026-12-22" });
  });

  it("reminds once, not on every run, and payroll sees the name without the kind of leave", async () => {
    const s = await setup();
    await s.away("ao1", "2026-12-14", "2026-12-18");
    await s.run("2026-12-21");
    const { id } = await s.only();
    const count = () => prisma.notification.count({ where: { relatedId: id } });
    await notify("2026-12-22");
    const first = await count();
    expect(first).toBeGreaterThan(1);
    // Rows carry the real clock; put them on the day this test pretends it is.
    await prisma.notification.updateMany({ where: { relatedId: id }, data: { createdAt: new Date("2026-12-22T12:00:00.000Z") } });
    await notify("2026-12-22");
    expect(await count()).toBe(first);
    await notify("2026-12-28");
    expect(await count()).toBeGreaterThan(first);
    clock.today = "2026-12-22";
    const pay = await data.listDutyOpenForPay(s.organizationId, { employeeIds: [s.employee.ao1, s.employee.ao2], periodEnd: "2026-12-31" });
    expect(pay).toEqual([{ id, employeeId: s.employee.ao1, name: "Ana One", expectedOn: "2026-12-21", returning: true, notBack: false }]);
  });
});
