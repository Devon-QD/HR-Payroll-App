/**
 * Records & Governance R4a database tests: record kinds (correspondence,
 * meetings, decisions), replies, the action tracker, reminders and reports.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R4a (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    gov: typeof import("@/src/modules/registry/services/registry-governance");
    notes: typeof import("@/src/modules/registry/services/registry-notifications");
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    req: typeof import("@/src/modules/registry/services/registry-requisitions");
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
      setup: await import("@/src/modules/registry/services/type-setup-service"),
      req: await import("@/src/modules/registry/services/registry-requisitions"),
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

  it("adds a profile's types switched off, numbered and ready, and leaves existing types alone", async () => {
    const { org } = await organisation("Library");
    const actor = { userId: userA, organizationId: org.id, timeZone: TZ };
    await m.prisma.registryReferenceType.create({ data: { organizationId: org.id, code: "MEMO", name: "Our own memo", isActive: true } });
    const { STARTER_PROFILE_DETAILS } = await import("@/src/modules/registry/lib/type-library");
    const codes = STARTER_PROFILE_DETAILS.SME.codes;

    const first = await m.setup.installLibraryTypes(actor, codes, {});
    expect(first.skipped).toEqual(["MEMO"]);
    expect(first.added).toHaveLength(codes.length - 1);
    const types = await m.prisma.registryReferenceType.findMany({ where: { organizationId: org.id } });
    expect(types.find((row) => row.code === "MEMO")).toMatchObject({ name: "Our own memo", isActive: true });
    const added = types.filter((row) => row.code !== "MEMO");
    expect(added.every((row) => !row.isActive)).toBe(true);
    // Issued here: a numbering of its own, ready to use once switched on. Supplier invoices: registered only.
    expect(added.find((row) => row.code === "PO")?.sequenceId).toBeTruthy();
    expect(added.find((row) => row.code === "INV")).toMatchObject({ issuerMode: "EXTERNAL", sequenceId: null });
    expect(added.find((row) => row.code === "PR")?.recordKind).toBe("REQUISITION");
    expect(added.find((row) => row.code === "EMP")?.defaultConfidentiality).toBe("CONFIDENTIAL");

    const again = await m.setup.installLibraryTypes(actor, [...codes, "NOT-IN-LIBRARY"], {});
    expect(again.added).toEqual([]);
    expect(again.skipped).toHaveLength(codes.length);
  });

  it("refuses switched-off capabilities on the server and stops their reminders", async () => {
    const { org, staff } = await organisation("Switches");
    const on = viewer(org.id);
    const off = viewer(org.id, { settings: { enabled: true, displayName: "Registry", off: ["actions", "requisitions"], ceiling: "WARN" as const } });
    const act = await kindType(org.id, "SW", "GENERAL");
    const issued = await issue(on, act.id);
    const action = { title: "Follow up", details: null, ownerUserId: staff, ownerDepartmentId: null, dueDate: d("2026-06-20") };
    await expect(m.gov.addAction(off, issued.recordId, action, {})).rejects.toThrow(/switched off/);
    const actionId = await m.gov.addAction(on, issued.recordId, action, {});

    await m.prisma.domainSetting.updateMany({
      where: { organizationId: org.id, settingCode: "registry.settings" },
      data: { value: { enabled: true, off: ["actions"] } },
    });
    await m.notes.notifyDueActions(new Date("2026-06-18T15:00:00Z"));
    expect(await m.prisma.notification.count({ where: { relatedType: "RegistryAction", relatedId: actionId } })).toBe(0);
    await m.prisma.domainSetting.updateMany({
      where: { organizationId: org.id, settingCode: "registry.settings" },
      data: { value: { enabled: true } },
    });
    await m.notes.notifyDueActions(new Date("2026-06-18T15:00:00Z"));
    expect(await m.prisma.notification.count({ where: { relatedType: "RegistryAction", relatedId: actionId } })).toBe(1);

    await expect(m.req.submitRequisition(off, issued.recordId, {})).rejects.toThrow(/switched off/);
  });
});
