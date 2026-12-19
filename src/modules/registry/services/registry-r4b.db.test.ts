/**
 * Records & Governance R4b database tests: record kinds (correspondence,
 * meetings, decisions), replies, the action tracker, reminders and reports.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R4b (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    gov: typeof import("@/src/modules/registry/services/registry-governance");
    notes: typeof import("@/src/modules/registry/services/registry-notifications");
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    imports: typeof import("@/src/modules/registry/services/registry-import");
    views: typeof import("@/src/modules/registry/services/registry-saved-views");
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
      imports: await import("@/src/modules/registry/services/registry-import"),
      views: await import("@/src/modules/registry/services/registry-saved-views"),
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

  /** Records as the register import writes them, in one batch. */
  async function imported(organizationId: string, sequenceId: string, typeId: string, references: string[]) {
    const batch = await m.prisma.registryImportBatch.create({ data: { organizationId, rowCount: references.length, fileName: "old.xlsx", createdByUserId: userA } });
    for (const reference of references) {
      const record = await m.prisma.registryRecord.create({
        data: {
          organizationId,
          referenceTypeId: typeId,
          referenceNumber: reference,
          normalizedReference: reference.replace(/[^A-Z0-9]/gi, "").toUpperCase(),
          importBatchId: batch.id,
          subject: `Imported ${reference}`,
          issuanceStatus: "IMPORTED",
          adminStatus: "ISSUED",
          createdByUserId: userA,
        },
      });
      await m.prisma.numberIssuance.create({
        data: { organizationId, sequenceId, reference, status: "IMPORTED", origin: "IMPORTED", registryRecordId: record.id, issuedAt: new Date() },
      });
      await m.prisma.registryRecordActivity.create({ data: { organizationId, recordId: record.id, kind: "IMPORTED", message: "Imported", userId: userA } });
    }
    return batch.id;
  }

  it("undoes a whole import, but not once something was built on it", async () => {
    const { org } = await organisation("Undo");
    const v = viewer(org.id);
    const type = await kindType(org.id, "UI", "GENERAL");
    const clean = await imported(org.id, type.sequenceId!, type.id, ["UI/1990/1", "UI/1990/2"]);
    const touched = await imported(org.id, type.sequenceId!, type.id, ["UI/1991/1", "UI/1991/2"]);

    expect(await m.imports.undoImportBlockers(m.prisma, org.id, clean)).toEqual([]);
    const one = await m.prisma.registryRecord.findFirstOrThrow({ where: { importBatchId: touched } });
    await m.prisma.registryRecord.update({ where: { id: one.id }, data: { version: 2, legalHold: true } });
    const blockers = await m.imports.undoImportBlockers(m.prisma, org.id, touched);
    expect(blockers.join(" ")).toMatch(/changed since/);
    expect(blockers.join(" ")).toMatch(/legal hold/);
    await expect(m.imports.undoImport(v, touched, "Wrong file", {})).rejects.toThrow(/cannot be undone/);
    await expect(m.imports.undoImport(v, clean, "", {})).rejects.toThrow(/Say why/);

    expect(await m.imports.undoImport(v, clean, "Wrong file", {})).toBe(2);
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id, importBatchId: clean } })).toBe(0);
    expect(await m.prisma.numberIssuance.count({ where: { organizationId: org.id, reference: { startsWith: "UI/1990/" } } })).toBe(0);
    expect(await m.prisma.registryImportBatch.findUniqueOrThrow({ where: { id: clean } })).toMatchObject({ status: "UNDONE", undoReason: "Wrong file" });
    await expect(m.imports.undoImport(v, clean, "Again", {})).rejects.toThrow(/already been undone/);
    // The other import is untouched; another organisation cannot reach it.
    expect(await m.prisma.registryRecord.count({ where: { importBatchId: touched } })).toBe(2);
    const { org: other } = await organisation("Other");
    await expect(m.imports.undoImport(viewer(other.id), touched, "Not mine", {})).rejects.toThrow(/not found|couldn't find/);
    const listed = await m.imports.listImportBatches(org.id);
    expect(listed.map((row) => row.status).sort()).toEqual(["ACTIVE", "UNDONE"]);
  });

  it("keeps saved views per person, shares only from managers, and stores register filters only", async () => {
    const { org, staff } = await organisation("Views");
    const manager = viewer(org.id);
    const clerk = viewer(org.id, { userId: staff, canManage: false });
    await m.views.saveView(clerk, { name: "Mine", query: "query=fees&page=4&cols=type", shared: false });
    await expect(m.views.saveView(clerk, { name: "For all", query: "type=x", shared: true })).rejects.toThrow(/Only Registry managers/);
    await m.views.saveView(manager, { name: "Board", query: "type=x", shared: true });
    await m.views.saveView(manager, { name: "Private", query: "type=y", shared: false });

    const seen = await m.views.listSavedViews(clerk);
    expect(seen.map((row) => row.name).sort()).toEqual(["Board", "Mine"]);
    expect(seen.find((row) => row.name === "Mine")?.query).toBe("query=fees&cols=type");
    const board = seen.find((row) => row.name === "Board")!;
    await expect(m.views.deleteView(clerk, board.id)).rejects.toThrow(/only delete your own/);
    await m.views.saveView(clerk, { name: "Mine", query: "query=rent", shared: false });
    expect((await m.views.listSavedViews(clerk)).filter((row) => row.name === "Mine")).toHaveLength(1);
    await m.views.deleteView(manager, board.id);
    expect((await m.views.listSavedViews(clerk)).map((row) => row.name)).toEqual(["Mine"]);
  });
});
