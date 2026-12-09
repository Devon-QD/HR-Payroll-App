/**
 * Records & Governance R3a database tests: record kinds (correspondence,
 * meetings, decisions), replies, the action tracker, reminders and reports.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R3a (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    gov: typeof import("@/src/modules/registry/services/registry-governance");
    notes: typeof import("@/src/modules/registry/services/registry-notifications");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
  };
  let m: Modules;
  let userA: string;
  const TZ = "America/Port_of_Spain";
  const JUNE = new Date("2026-06-15T15:00:00Z");
  const ALL_TARGETS = { EMPLOYEE: true, CONTRACT: true, ASSET: true, PAY_RUN: true, PAYROLL_RECURRING_ITEM: true };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      service: await import("@/src/modules/registry/services/registry-service"),
      life: await import("@/src/modules/registry/services/registry-lifecycle-service"),
      gov: await import("@/src/modules/registry/services/registry-governance"),
      notes: await import("@/src/modules/registry/services/registry-notifications"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
    };
    const users = await m.prisma.user.findMany({ take: 2, orderBy: { createdAt: "asc" }, select: { id: true } });
    userA = users[0]!.id;
  });

  type Viewer = import("@/src/modules/registry/data/registry-access").RegistryViewer;
  function viewer(organizationId: string, overrides: Partial<Viewer> = {}): Viewer {
    return {
      userId: userA,
      organizationId,
      departmentId: null,
      timeZone: TZ,
      settings: { enabled: true, displayName: "Registry", off: [], ceiling: "WARN" as const },
      canGenerate: true,
      canViewDepartment: false,
      canViewAll: true,
      canViewConfidential: true,
      canEdit: true,
      canCancel: true,
      canExport: true,
      canManage: true,
      canManageNumbering: true,
      canRegister: true,
      canReserve: true,
      canCorrect: true,
      canDelete: true,
      canRestore: true,
      canLegalHold: true,
      canImport: true,
      canViewAudit: true,
      linkTargets: ALL_TARGETS,
      ...overrides,
    };
  }

  async function organisation(label: string) {
    const code = `R${randomUUID().slice(0, 8).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code, name: `${label} ${code}` } });
    const dept = await m.prisma.department.create({ data: { organizationId: org.id, name: "Finance", code: "FIN" } });
    // Reminders only go out where the Registry is switched on (R4).
    await m.prisma.domainSetting.create({
      data: { organizationId: org.id, settingCode: "registry.settings", moduleKey: "registry", name: "Registry", dataType: "JSON", value: { enabled: true } },
    });
    const person = async (first: string) =>
      (await m.prisma.user.create({ data: { organizationId: org.id, email: `${first}.${code}@example.test`.toLowerCase(), firstName: first, lastName: "Tester" } })).id;
    return { org, dept, staff: await person("Alex"), other: await person("Sam") };
  }

  async function sequence(organizationId: string, name: string, config: Record<string, unknown> & { pattern: string }, typeCode: string) {
    const actor = { userId: userA, organizationId, timeZone: TZ };
    const { sequenceId } = await m.admin.createOfficialSequence(
      actor,
      {
        name,
        code: name,
        description: null,
        config: {
          prefix: null,
          orgCode: null,
          suffix: null,
          padding: 3,
          resetPolicy: "CALENDAR_YEAR",
          fyStartMonth: 10,
          fyStartDay: 1,
          fyFormat: "YYYY/YYYY",
          scope: "ORGANISATION",
          startValue: 1,
          ...config,
        } as never,
      },
      {},
    );
    await m.prisma.numberingSchemeVersion.updateMany({ where: { sequenceId }, data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    await m.admin.publishDraft(actor, sequenceId, {});
    await m.prisma.numberingSchemeVersion.updateMany({ where: { sequenceId }, data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    return m.prisma.registryReferenceType.create({ data: { organizationId, code: typeCode, name: `${typeCode} type`, sequenceId } });
  }

  function input(typeId: string, extra: Record<string, unknown> = {}) {
    return {
      referenceTypeId: typeId,
      subject: "Letter from the Ministry",
      description: "R3a test.",
      departmentId: null,
      destinationId: null,
      categoryId: null,
      responsibleOfficer: null,
      recordDate: null,
      confidentiality: "NORMAL" as const,
      idempotencyKey: randomUUID().replaceAll("-", ""),
      ...extra,
    } as import("@/src/modules/registry/lib/registry-rules").GenerateInput;
  }

  async function issue(v: Viewer, typeId: string, extra: Record<string, unknown> = {}) {
    const result = await m.service.generateReference(v, input(typeId, extra), {}, JUNE);
    if (result.status !== "issued") throw new Error(`Expected issue, got ${JSON.stringify(result)}`);
    return result;
  }

  async function kindType(organizationId: string, code: string, kind: string) {
    const type = await sequence(organizationId, `${code}SEQ`, { pattern: `${code}/{YYYY}/{SEQ}` }, code);
    return m.prisma.registryReferenceType.update({ where: { id: type.id }, data: { recordKind: kind } });
  }

  const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const letter = (assignee: string, extra: Partial<import("@/src/modules/registry/services/registry-governance").CorrespondenceInput> = {}) => ({
    kind: "CORRESPONDENCE" as const,
    correspondence: {
      direction: "INCOMING" as const,
      channel: "LETTER" as const,
      counterpartName: "Permanent Secretary",
      counterpartOrganisation: "Ministry of Finance",
      theirReference: "MOF/12/2026",
      theirDate: d("2026-06-10"),
      transmittedOn: d("2026-06-12"),
      responseRequired: true,
      responseDueDate: d("2026-06-20"),
      assignedToUserId: assignee,
      ...extra,
    },
  });

  it("parses kind details from form values and reports field errors", () => {
    const values: Record<string, string> = { direction: "INCOMING", channel: "EMAIL", responseRequired: "on", responseDueDate: "" };
    const bad = m.gov.parseKindDetails("CORRESPONDENCE", (key) => values[key] ?? "");
    expect(bad.errors.responseDueDate).toBeTruthy();
    const meeting = m.gov.parseKindDetails("MEETING", (key) => ({ bodyName: "Board", meetingDate: "2026-07-01" })[key] ?? "");
    expect(meeting.errors).toEqual({});
    expect(meeting.details).toMatchObject({ kind: "MEETING", meeting: { bodyName: "Board", status: "SCHEDULED" } });
    expect(m.gov.parseKindDetails("GENERAL", () => "").details).toBeNull();
  });

  it("issues correspondence with its details, refuses mismatched details, and records the reply with a link", async () => {
    const { org, staff } = await organisation("Corr");
    const v = viewer(org.id);
    const inType = await kindType(org.id, "IN", "CORRESPONDENCE");
    const outType = await kindType(org.id, "OUT", "CORRESPONDENCE");
    const general = await kindType(org.id, "GEN", "GENERAL");
    const issued = await issue(v, inType.id, { details: letter(staff) });
    const row = await m.prisma.registryCorrespondence.findUnique({ where: { recordId: issued.recordId } });
    expect(row).toMatchObject({ direction: "INCOMING", counterpartName: "Permanent Secretary", responseRequired: true });

    expect((await m.service.generateReference(v, input(general.id, { details: letter(staff) }), {}, JUNE)).status).toBe("error");

    const now = new Date("2026-06-25T15:00:00Z");
    expect((await m.gov.listCorrespondence(v, "overdue", "", now)).map((r) => r.recordId)).toEqual([issued.recordId]);
    expect((await m.gov.listCorrespondence(v, "all", "MOF/12", now)).length).toBe(1);

    const reply = await issue(v, outType.id, { subject: "Reply to the Ministry", details: letter(staff, { direction: "OUTGOING", responseRequired: false, responseDueDate: null }) });
    await m.gov.recordResponse(v, issued.recordId, { responseRecordId: reply.recordId, respondedOn: d("2026-06-24") }, {});
    const after = await m.prisma.registryCorrespondence.findUnique({ where: { recordId: issued.recordId } });
    expect(after?.responseRecordId).toBe(reply.recordId);
    expect(await m.gov.listCorrespondence(v, "awaiting", "", now)).toEqual([]);
    const link = await m.prisma.registryLink.findFirst({ where: { recordId: reply.recordId, targetId: issued.recordId, removedAt: null } });
    expect(link?.relation).toBe("RESPONDS_TO");
    const report = await m.gov.registryReport(v, d("2026-06-01"), d("2026-06-30"), now);
    expect(report.correspondence).toMatchObject({ incoming: 1, outgoing: 1, answeredLate: 1, answeredOnTime: 0, awaiting: 0 });
  });

  it("ties decisions to a meeting and a submission and lists them on both", async () => {
    const { org } = await organisation("Board");
    const v = viewer(org.id);
    const bm = await kindType(org.id, "BM", "MEETING");
    const bd = await kindType(org.id, "BD", "DECISION");
    const bn = await kindType(org.id, "BN", "SUBMISSION");
    const meeting = await issue(v, bm.id, {
      subject: "Board meeting 7",
      details: { kind: "MEETING", meeting: { bodyName: "Board", meetingNumber: "7/2026", meetingDate: d("2026-07-02"), location: null, status: "SCHEDULED", minutesConfirmedOn: null } },
    });
    const note = await issue(v, bn.id, { subject: "Note on fleet renewal" });
    const decision = await issue(v, bd.id, {
      subject: "Fleet renewal approved",
      details: { kind: "DECISION", decision: { meetingRecordId: meeting.recordId, submissionRecordId: note.recordId, classification: "FOR_APPROVAL", agendaOrder: 3 } },
    });
    const onMeeting = await m.gov.getRecordGovernance(v, meeting.recordId, "MEETING");
    expect(onMeeting.meeting?.bodyName).toBe("Board");
    expect(onMeeting.decisions.map((row) => row.recordId)).toEqual([decision.recordId]);
    const onNote = await m.gov.getRecordGovernance(v, note.recordId, "SUBMISSION");
    expect(onNote.decisions.map((row) => row.recordId)).toEqual([decision.recordId]);
    expect((await m.gov.listMeetings(v, "upcoming", JUNE)).map((row) => row.decisionCount)).toEqual([1]);
    // A decision cannot point at a record of the wrong kind.
    const wrong = await m.service.generateReference(
      v,
      input(bd.id, { details: { kind: "DECISION", decision: { meetingRecordId: note.recordId, submissionRecordId: null, classification: "FOR_NOTING", agendaOrder: null } } }),
      {},
      JUNE,
    );
    expect(wrong.status).toBe("error");
  });

  it("tracks actions: owner updates, done needs evidence, only editors cancel, confidential actions stay hidden", async () => {
    const { org, dept, staff, other } = await organisation("Act");
    const editor = viewer(org.id);
    const type = await kindType(org.id, "ACT", "GENERAL");
    const issued = await issue(editor, type.id);
    const actionId = await m.gov.addAction(editor, issued.recordId, { title: "Write to the Ministry", details: null, ownerUserId: staff, ownerDepartmentId: dept.id, dueDate: d("2026-06-20") }, {});
    const owner = viewer(org.id, { userId: staff, canEdit: false, canCancel: false, canViewAll: false, canViewConfidential: false });
    const now = new Date("2026-06-25T15:00:00Z");
    const mine = await m.gov.listActions(owner, "mine", now);
    expect(mine.map((row) => row.id)).toEqual([actionId]);
    expect(mine[0]).toMatchObject({ overdue: true, canUpdate: true, canManage: false });

    await m.gov.updateAction(owner, actionId, { status: "IN_PROGRESS", progress: 40, progressNote: "Drafted", evidenceNote: null }, {});
    await expect(m.gov.updateAction(owner, actionId, { status: "DONE", progress: 100, progressNote: null, evidenceNote: null }, {})).rejects.toThrow(/evidence/);
    await expect(m.gov.cancelAction(owner, actionId, "No longer needed", {})).rejects.toThrow(/edit/);
    await m.gov.updateAction(owner, actionId, { status: "DONE", progress: 0, progressNote: null, evidenceNote: "Letter sent 24 June" }, {});
    const done = await m.prisma.registryAction.findUniqueOrThrow({ where: { id: actionId } });
    expect(done).toMatchObject({ status: "DONE", progress: 100, completedByUserId: staff });
    const activity = await m.prisma.registryRecordActivity.findMany({ where: { recordId: issued.recordId }, select: { kind: true } });
    expect(activity.map((row) => row.kind)).toEqual(expect.arrayContaining(["ACTION_ADDED", "ACTION_UPDATED", "ACTION_DONE"]));

    const secret = await issue(editor, type.id, { confidentiality: "CONFIDENTIAL", subject: "Personnel matter" });
    await m.gov.addAction(editor, secret.recordId, { title: "Confidential follow-up", details: null, ownerUserId: other, ownerDepartmentId: null, dueDate: null }, {});
    const outsider = viewer(org.id, { userId: staff, canViewAll: true, canViewConfidential: false, canEdit: false });
    expect((await m.gov.listActions(outsider, "open", now)).map((row) => row.title)).not.toContain("Confidential follow-up");
    expect((await m.gov.listActions(editor, "open", now)).map((row) => row.title)).toContain("Confidential follow-up");

    const second = await m.gov.addAction(editor, issued.recordId, { title: "Archive the file", details: null, ownerUserId: null, ownerDepartmentId: dept.id, dueDate: null }, {});
    await m.gov.cancelAction(editor, second, "Done by someone else", {});
    expect((await m.prisma.registryAction.findUniqueOrThrow({ where: { id: second } })).status).toBe("CANCELLED");
  });

  it("reminds action owners before the due date and then weekly, and reply handlers once each stage", async () => {
    const { org, staff } = await organisation("Remind");
    const v = viewer(org.id);
    const act = await kindType(org.id, "RM", "GENERAL");
    const inType = await kindType(org.id, "RI", "CORRESPONDENCE");
    const issued = await issue(v, act.id);
    const actionId = await m.gov.addAction(v, issued.recordId, { title: "Reminder test", details: null, ownerUserId: staff, ownerDepartmentId: null, dueDate: d("2026-06-20") }, {});
    const count = () => m.prisma.notification.count({ where: { relatedType: "RegistryAction", relatedId: actionId } });

    await m.notes.notifyDueActions(new Date("2026-06-16T15:00:00Z"));
    expect(await count()).toBe(0);
    await m.notes.notifyDueActions(new Date("2026-06-18T15:00:00Z"));
    expect(await count()).toBe(1);
    await m.notes.notifyDueActions(new Date("2026-06-21T15:00:00Z"));
    expect(await count()).toBe(1);
    await m.notes.notifyDueActions(new Date("2026-06-25T15:00:00Z"));
    expect(await count()).toBe(2);

    const letterRecord = await issue(v, inType.id, { details: letter(staff) });
    const replies = (type: string) => m.prisma.notification.count({ where: { relatedType: type, relatedId: letterRecord.recordId } });
    await m.notes.notifyRepliesDue(new Date("2026-06-18T15:00:00Z"));
    await m.notes.notifyRepliesDue(new Date("2026-06-19T15:00:00Z"));
    expect(await replies("RegistryReplyDueReminder")).toBe(1);
    await m.notes.notifyRepliesDue(new Date("2026-06-22T15:00:00Z"));
    await m.notes.notifyRepliesDue(new Date("2026-06-23T15:00:00Z"));
    expect(await replies("RegistryReplyOverdueReminder")).toBe(1);
  });
});
