/**
 * Leave without a balance and leave given for an event, through the real
 * actions, against a THROW-AWAY database (HR_TEST_DATABASE_URL).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

const me = vi.hoisted(() => ({ organizationId: "", userId: "", employeeId: null as string | null, permissions: ["leave.manage"], scope: { kind: "all" } as object }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2026-12-14" }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => {
  const actor = () => ({ userId: me.userId, employeeId: me.employeeId, permissions: me.permissions, can: (code: string) => me.permissions.includes(code), canAny: (...codes: string[]) => codes.some((code) => me.permissions.includes(code)) });
  return { requireActor: async () => ({ ok: true, actor: actor() }), getUserCapabilities: async () => actor() };
});
vi.mock("@/src/modules/auth/data/get-current-user", () => {
  const user = async () => ({ id: me.userId, organizationId: me.organizationId, employeeId: me.employeeId, isActive: true, firstName: "Test", lastName: "Person" });
  return { requireCurrentUser: user, getCurrentUser: user };
});
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => me.organizationId, requireSessionOrganizationId: async () => me.organizationId }));
vi.mock("@/src/modules/hr/data/leave-on-behalf-scope", () => ({ getLeaveOnBehalfScope: async () => me.scope }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("leave without a balance and leave for an event (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let create: typeof import("./create-leave-request").createLeaveRequest;
  let events: typeof import("./manage-leave-events");
  let detail: typeof import("@/src/modules/hr/data/get-leave-requests").getLeaveRequestDetail;
  let mayOpenDocuments: typeof import("@/src/modules/hr/data/can-access-leave-attachments").canAccessLeaveRequestAttachments;
  let formData: typeof import("@/src/modules/hr/data/get-new-leave-request-data").getNewLeaveRequestData;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let jury: string;
  let family: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    create = (await import("./create-leave-request")).createLeaveRequest;
    events = await import("./manage-leave-events");
    detail = (await import("@/src/modules/hr/data/get-leave-requests")).getLeaveRequestDetail;
    mayOpenDocuments = (await import("@/src/modules/hr/data/can-access-leave-attachments")).canAccessLeaveRequestAttachments;
    formData = (await import("@/src/modules/hr/data/get-new-leave-request-data")).getNewLeaveRequestData;
  }, 60_000);

  const as = (who: Who, permissions: string[] = [], scope: object = { kind: "none" }) => Object.assign(me, { userId: o.user[who], employeeId: o.employee[who], permissions, scope });
  const hr = () => as("adm", ["leave.manage"], { kind: "all" });

  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    me.organizationId = o.organizationId;
    hr();
    const type = (code: string, name: string) => prisma.leaveType.create({ data: { organizationId: o.organizationId, code, name, category: "OTHER", requiresBalance: false, sortOrder: 5 }, select: { id: true } });
    jury = (await type("JURY", "Jury duty")).id;
    family = (await type("BEREAVE", "Bereavement leave")).id;
    // One supervisor step, as the earlier engine routes it.
    await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId, code: "VAC" } })).id, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31"), entitlement: 20, availableBalance: 20 } });
  });

  const rules = (more: object = {}) => [{ key: "death", name: "Death in the family", helpText: null, relationships: ["Parent", "Spouse"], asksEventDate: true, daysAllowed: 3, dayBasis: "CHARGEABLE", maxEvents: null, period: null, periodMonths: null, startsWithinDaysBefore: null, startsWithinDaysAfter: null, needsDocument: false, documentKindId: null, ...more }];
  const act = (action: typeof events.saveLeaveEventDraft, values: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return action({ status: "idle", message: "" }, data);
  };
  const draftId = async () => (await prisma.leaveEventVersion.findFirstOrThrow({ where: { leaveTypeId: family, status: "DRAFT" } })).id;
  /** Puts events in force from 14 December 2026, through the settings actions. */
  const putInForce = async (more: object = {}, extra: Record<string, string> = {}, from = "2026-12-14") => {
    expect((await act(events.newLeaveEventDraft, { leaveTypeId: family })).status).toBe("success");
    const versionId = await draftId();
    expect(await act(events.saveLeaveEventDraft, { versionId, kinds: JSON.stringify(rules(more)), ...extra })).toMatchObject({ status: "success" });
    expect(await act(events.activateLeaveEventVersion, { versionId, effectiveFrom: from, reviewed: "on" })).toMatchObject({ status: "success" });
    return (await prisma.leaveEventKind.findFirstOrThrow({ where: { versionId } })).id;
  };
  const ask = async (values: Record<string, string>, who: Who = "ao1") => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ mode: "onBehalf", employeeId: o.employee[who], contractId: o.contract[who], startDate: "2026-12-21", endDate: "2026-12-22", ...values })) data.set(key, value);
    return create({ status: "idle", message: "" }, data).catch((error: Error) => ({ status: "sent" as const, message: error.message, fieldErrors: undefined }));
  };
  const about = (eventKindId: string, more: Record<string, string> = {}) => ({ leaveTypeId: family, eventKindId, eventRelationship: "Parent", eventDate: "2026-12-18", eventNote: "Funeral in Tobago", ...more });
  const requests = () => prisma.leaveRequest.findMany({ where: { employeeId: o.employee.ao1 }, orderBy: { startDate: "asc" }, include: { event: true } });

  it("lists leave without a balance on the form and takes nothing from any balance", async () => {
    const data = (await formData({ employeeId: o.employee.ao1, actingUserId: o.user.adm, organizationId: o.organizationId, mode: "self" }))!;
    expect(data.balances.map((row) => [row.leaveTypeName, row.requiresBalance])).toEqual([["Vacation", true], ["Bereavement leave", false], ["Jury duty", false]]);
    expect(data.balances[2]).toMatchObject({ id: `type:${jury}`, contractId: o.contract.ao1, leaveTypeId: jury });

    // Even when an old balance is still there.
    await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: jury, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31"), entitlement: 1, availableBalance: 1 } });
    expect(await ask({ leaveTypeId: jury })).toMatchObject({ status: "sent" });
    expect(await requests()).toMatchObject([{ leaveTypeId: jury, leaveBalanceId: null, status: "PENDING_APPROVAL", event: null }]);
    expect(await prisma.leaveBalanceTransaction.count({ where: { employeeId: o.employee.ao1 } })).toBe(0);
    const left = await prisma.employeeLeaveBalance.findMany({ where: { employeeId: o.employee.ao1 } });
    expect(left.map((row) => [Number(row.reserved), Number(row.availableBalance)]).sort((a, b) => a[1]! - b[1]!)).toEqual([[0, 1], [0, 20]]);
  });

  it("asks what the leave is for once events are in force, and not before that day", async () => {
    const kindId = await putInForce({}, {}, "2026-12-22");
    expect(await ask({ leaveTypeId: family, startDate: "2026-12-21", endDate: "2026-12-21" })).toMatchObject({ status: "sent" });
    const missing = await ask({ leaveTypeId: family, startDate: "2026-12-22", endDate: "2026-12-22" });
    expect(missing).toMatchObject({ status: "error", fieldErrors: { eventKindId: "Choose what this leave is for." } });
    expect((await ask(about(kindId, { startDate: "2026-12-22", eventRelationship: "Neighbour" }))).fieldErrors).toHaveProperty("eventRelationship");
    expect(await ask(about(kindId, { startDate: "2026-12-22" }))).toMatchObject({ status: "sent" });
    expect((await requests()).map((row) => row.event)).toMatchObject([null, { eventKindId: kindId, relationship: "Parent", eventDate: day("2026-12-18"), note: "Funeral in Tobago" }]);
  });

  it("counts every request for the same event, but not another event", async () => {
    const kindId = await putInForce();
    expect(await ask(about(kindId))).toMatchObject({ status: "sent" });
    const over = await ask(about(kindId, { startDate: "2026-12-28", endDate: "2026-12-29" }));
    expect(over).toMatchObject({ status: "error", message: "This event allows 3 working days, and 2 are already asked for or taken. These dates come to 2." });
    expect(await ask(about(kindId, { startDate: "2026-12-28", endDate: "2026-12-28" }))).toMatchObject({ status: "sent" });
    expect(await ask(about(kindId, { startDate: "2026-12-29", endDate: "2026-12-30", eventRelationship: "Spouse" }))).toMatchObject({ status: "sent" });
    expect(await requests()).toHaveLength(3);
  });

  it("two requests at the same moment can't both use the last days", async () => {
    const kindId = await putInForce();
    const both = await Promise.all([ask(about(kindId)), ask(about(kindId, { startDate: "2026-12-28", endDate: "2026-12-29" }))]);
    expect(both.map((row) => row.status).sort()).toEqual(["error", "sent"]);
    expect(await requests()).toHaveLength(1);
  });

  it("doesn't tell a supervisor about the person's earlier events", async () => {
    const kindId = await putInForce();
    await ask(about(kindId));
    as("sup", ["leave.approve"], { kind: "team", employeeIds: [o.employee.ao1] });
    const refused = await ask(about(kindId, { startDate: "2026-12-28", endDate: "2026-12-29" }));
    expect(refused.message).toBe("This is more than this event allows for these dates. Ask HR to check it.");
    // Nor what the leave already booked on those days is.
    const clash = await ask({ leaveTypeId: jury });
    expect(clash.message).toContain("Ana One already has leave on these days");
    expect(clash.message).not.toContain("Bereavement");
    const data = (await formData({ employeeId: o.employee.ao1, actingUserId: o.user.sup, organizationId: o.organizationId, mode: "onBehalf" }))!;
    expect(data.eventHistory).toBeNull();
  });

  it("HR can record leave already approved on paper without the event, and past its limits", async () => {
    const kindId = await putInForce({}, {}, "2026-12-14");
    await prisma.leaveEventVersion.updateMany({ where: { leaveTypeId: family }, data: { effectiveFrom: day("2026-01-01") } });
    const past = { historicalRecord: "on", startDate: "2026-11-02", endDate: "2026-11-06" };
    expect(await ask({ leaveTypeId: family, ...past })).toMatchObject({ status: "sent" });
    expect(await ask(about(kindId, { ...past, startDate: "2026-11-09", endDate: "2026-11-13", eventDate: "2026-11-07" }))).toMatchObject({ status: "sent" });
    expect((await requests()).map((row) => row.event?.eventKindId ?? null)).toEqual([null, kindId]);
  });

  it("keeps the event and its papers to the person and HR, unless approvers are let in", async () => {
    const document = await prisma.leaveDocumentKind.create({ data: { organizationId: o.organizationId, name: "Death certificate" } });
    const kindId = await putInForce({ needsDocument: true, documentKindId: document.id });
    expect(await ask(about(kindId))).toMatchObject({ status: "error", message: expect.stringContaining("document for the event") });
    expect(await ask(about(kindId, { physicalDocumentReceived: "on", physicalDocumentNote: "Certificate seen" }))).toMatchObject({ status: "sent" });
    const [request] = await requests();
    await prisma.leaveApprovalStep.deleteMany({ where: { leaveRequestId: request!.id } });
    await prisma.leaveApprovalStep.create({ data: { leaveRequestId: request!.id, stepNumber: 1, approverUserId: o.user.sup, status: "PENDING" } });
    await prisma.leaveAttachment.create({ data: { leaveRequestId: request!.id, fileName: "certificate.pdf", storageKey: "x", mimeType: "application/pdf", fileSize: 1 } });

    as("sup", ["leave.approve"]);
    const seen = (await detail(request!.id))!;
    expect(seen).toMatchObject({ event: null, eventHidden: true, attachments: [], physicalDocumentNote: null });
    expect(JSON.stringify(seen)).not.toMatch(/Death|Parent|Tobago|certificate/i);
    expect(await mayOpenDocuments(request!.id)).toBe(false);

    as("ao1", ["leave.request"]);
    expect((await detail(request!.id))!.event).toMatchObject({ name: "Death in the family", relationship: "Parent", eventDate: "2026-12-18", note: "Funeral in Tobago", documentName: "Death certificate" });
    hr();
    expect((await detail(request!.id))!.attachments).toHaveLength(1);
    expect(await mayOpenDocuments(request!.id)).toBe(true);

    await prisma.leaveEventVersion.updateMany({ where: { leaveTypeId: family }, data: { approversSeeDetails: true } });
    as("sup", ["leave.approve"]);
    expect((await detail(request!.id))!.event?.name).toBe("Death in the family");
    expect(await mayOpenDocuments(request!.id)).toBe(true);

    // Nothing private in the audit log, the request row or its saved check.
    const audit = await prisma.auditEvent.findMany({ where: { entityId: request!.id } });
    expect(audit.length).toBeGreaterThan(0);
    const { event: _event, physicalDocumentNote: _note, ...row } = request!;
    expect(JSON.stringify([audit, row])).not.toMatch(/Death|Parent|Tobago/);
  });

  it("colleagues see only that someone is away", async () => {
    const kindId = await putInForce();
    await ask(about(kindId));
    const { getLeaveOverlapHints } = await import("@/src/modules/hr/data/get-leave-calendar");
    const { getLeaveHub } = await import("@/src/modules/hr/data/get-leave-hub");
    const { parseLeaveListFilters } = await import("@/src/modules/hr/lib/leave-list-filters");
    const hints = await getLeaveOverlapHints({ employeeId: o.employee.ao2, startDate: "2026-12-21", endDate: "2026-12-21", organizationId: o.organizationId });
    expect(hints.map((row) => row.leaveTypeName)).toEqual(["Leave"]);
    const names = async (raw: Record<string, string> = {}) => (await getLeaveHub(parseLeaveListFilters(raw))).requests.map((row) => row.leaveTypeName);
    expect(await names()).toEqual(["Bereavement leave"]);
    as("ao2", ["people.directory.view"]);
    expect(await names()).toEqual(["Leave"]);
    const hub = await getLeaveHub(parseLeaveListFilters({ type: jury }));
    expect(hub.types.map((type) => type.name)).toEqual(["Jury duty", "Vacation"]);
    // Filtering by the private type must not single the person out.
    expect(await names({ type: family })).toEqual(await names());
  });

  it("changing the dates keeps the event and counts its limit; making it shorter always works", async () => {
    const kindId = await putInForce();
    await ask(about(kindId));
    const [request] = await requests();
    const { validateContractLeaveRequest } = await import("@/src/modules/hr/services/validate-contract-leave-request");
    const change = (startDate: string, endDate: string) =>
      validateContractLeaveRequest({ employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: family, startDate: day(startDate), endDate: day(endDate), requestId: request!.id, approved: { startDate: day("2026-12-21"), endDate: day("2026-12-22") }, givesBack: { leaveBalanceId: null, quantity: request!.requestedQuantity, vacationSliceQuantity: null } });
    expect(await change("2026-12-21", "2026-12-23")).toMatchObject({ leaveBalanceId: null, event: { answer: { eventKindId: kindId } } });
    await expect(change("2026-12-21", "2026-12-24")).rejects.toThrow("This event allows 3 working days");
    // More leave for the event while a change waits: agreeing it looks again.
    const { leaveEventPastLimits } = await import("@/src/modules/hr/services/leave-event");
    const longer = { startDate: day("2026-12-21"), endDate: day("2026-12-23"), quantity: 3 };
    const past = () => prisma.$transaction((tx) => leaveEventPastLimits(tx, request!, longer));
    expect(await past()).toBe(false);
    expect(await ask(about(kindId, { startDate: "2026-12-28", endDate: "2026-12-28" }))).toMatchObject({ status: "sent" });
    expect(await past()).toBe(true);
    expect(await prisma.$transaction((tx) => leaveEventPastLimits(tx, request!, { ...longer, endDate: day("2026-12-21"), quantity: 1 }))).toBe(false);
    // Rules tightened later don't stop days going back.
    await prisma.leaveEventKind.update({ where: { id: kindId }, data: { daysAllowed: 0.5 } });
    expect((await change("2026-12-21", "2026-12-21")).requestedQuantity.toString()).toBe("1");
  });

  it("a version in force is never edited, starts in order, and stays when replaced", async () => {
    const first = await putInForce();
    const version = await prisma.leaveEventVersion.findFirstOrThrow({ where: { leaveTypeId: family } });
    expect(await act(events.saveLeaveEventDraft, { versionId: version.id, kinds: "[]" })).toMatchObject({ status: "error", message: expect.stringContaining("no longer a draft") });
    expect(await act(events.discardLeaveEventDraft, { versionId: version.id })).toMatchObject({ status: "error" });

    await act(events.newLeaveEventDraft, { leaveTypeId: family });
    const versionId = await draftId();
    const copied = await prisma.leaveEventKind.findFirstOrThrow({ where: { versionId } });
    expect(copied).toMatchObject({ key: "death", relationships: ["Parent", "Spouse"] });
    expect(copied.id).not.toBe(first);
    const start = (effectiveFrom: string) => act(events.activateLeaveEventVersion, { versionId, effectiveFrom, reviewed: "on" });
    expect(await start("2026-12-13")).toMatchObject({ status: "error", message: expect.stringContaining("not in the past") });
    expect(await start("2026-12-14")).toMatchObject({ status: "error", message: expect.stringContaining("must start after it") });
    expect(await act(events.saveLeaveEventDraft, { versionId, kinds: JSON.stringify(rules({ daysAllowed: -1 })) })).toMatchObject({ status: "error" });
    expect(await start("2027-01-01")).toMatchObject({ status: "success" });
    expect(await prisma.leaveEventVersion.count({ where: { leaveTypeId: family, status: "ACTIVATED" } })).toBe(2);
  });

  it("another organisation can't touch the events, and the database holds the limits", async () => {
    await act(events.newLeaveEventDraft, { leaveTypeId: family });
    const versionId = await draftId();
    await expect(prisma.leaveEventKind.create({ data: { versionId, key: "bad", name: "Bad", maxEvents: 1 } })).rejects.toThrow();
    await expect(prisma.leaveEventVersion.create({ data: { leaveTypeId: family, version: 9 } })).rejects.toThrow();
    await expect(prisma.leaveEventVersion.create({ data: { leaveTypeId: family, version: 9, status: "ACTIVATED" } })).rejects.toThrow();
    me.organizationId = (await makeDbOrg(prisma)).organizationId;
    expect(await act(events.saveLeaveEventDraft, { versionId, kinds: "[]" })).toMatchObject({ status: "error" });
    expect(await act(events.newLeaveEventDraft, { leaveTypeId: family })).toMatchObject({ status: "error" });
  });

  it("asks for service, notice and a statement, which HR can waive for one person", async () => {
    const statement = "I intend to return to work";
    // Hired 1 January 2024; today is 14 December 2026.
    const eventKindId = await putInForce({ minimumServiceMonths: 36, noticeDaysBeforeEvent: 14, statement, daysAllowed: null });
    const sent = (more: Record<string, string>) => ask({ ...about(eventKindId, more), startDate: "2026-12-29", endDate: "2026-12-30" });
    expect(await sent({ eventDate: "2027-01-04" })).toMatchObject({ status: "error", fieldErrors: { eventStatement: expect.any(String) } });
    const confirmed = { eventStatement: "on" };
    expect((await sent({ ...confirmed, eventDate: "2026-12-27" })).message).toContain("at least 14 days before the event. This is 13 days before");
    expect((await sent({ ...confirmed, eventDate: "2026-12-31" })).message).toContain("36 months of service by the date of the event. It comes to 35");
    expect(await requests()).toHaveLength(0);
    // Service is counted to the event, not to today or the first day of leave.
    expect(await sent({ ...confirmed, eventDate: "2027-01-01" })).toMatchObject({ status: "sent" });
    expect((await requests())[0]!.event).toMatchObject({ statement });

    await prisma.leaveRequest.deleteMany({ where: { employeeId: o.employee.ao1 } });
    await prisma.leaveOverride.create({ data: { organizationId: o.organizationId, employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: family, kind: "WAIVE_WAITING_PERIOD", reason: "Born early", authority: "HR manager", recordedByUserId: o.user.adm } });
    expect(await sent({ ...confirmed, eventDate: "2026-12-20" })).toMatchObject({ status: "sent" });
  });

  it("lists leave with such an event among what HR can waive", async () => {
    const { getLeaveOverridePanelData } = await import("@/src/modules/hr/data/get-leave-overrides");
    expect((await getLeaveOverridePanelData(o.employee.ao1)).waivable.map((row) => row.leaveTypeId)).not.toContain(family);
    await putInForce({ minimumServiceMonths: 12 });
    expect((await getLeaveOverridePanelData(o.employee.ao1)).waivable).toContainEqual(expect.objectContaining({ leaveTypeId: family, months: 0, contractId: o.contract.ao1 }));
  });

  it("counts days worked for people paid by the day, and months when there are no time sheets", async () => {
    const eventKindId = await putInForce({ minimumServiceMonths: 60, minimumDaysWorked: 20, daysWorkedMonths: 12 });
    const sent = () => ask({ ...about(eventKindId, { eventDate: "2026-12-21" }), startDate: "2026-12-21", endDate: "2026-12-22" });
    await prisma.employmentContract.update({ where: { id: o.contract.ao1 }, data: { payBasis: "DAILY" } });
    expect((await sent()).message).toContain("60 months of service");
    const sheet = await prisma.timeSheet.create({ data: { organizationId: o.organizationId, employeeId: o.employee.ao1, periodKey: "2026-11", periodStart: day("2026-11-01"), periodEnd: day("2026-11-30"), status: "APPROVED", entries: { create: Array.from({ length: 15 }, (_, index) => ({ date: day(`2026-11-${String(index + 1).padStart(2, "0")}`), hours: index === 0 ? 0 : 8 })) } }, select: { id: true } });
    // 14 worked, and only 4 working days left before it.
    expect((await sent()).message).toContain("20 days worked in the 12 months before the event");
    await prisma.timeEntry.createMany({ data: ["2026-11-16", "2026-11-17"].map((date) => ({ timeSheetId: sheet.id, date: day(date), hours: 8 })) });
    expect(await sent()).toMatchObject({ status: "sent" });
  });
});
