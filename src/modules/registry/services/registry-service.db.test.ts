/**
 * Database integration tests for the numbering engine and Registry.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production): the tests
 * create organisations and issue references. Example:
 *
 *   REGISTRY_TEST_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55441/hr \
 *     npx vitest run src/modules/registry/services/registry-service.db.test.ts
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("numbering engine and Registry (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
    data: typeof import("@/src/modules/registry/data/get-registry");
    access: typeof import("@/src/modules/registry/data/registry-access");
  };
  let m: Modules;
  let userA: string;
  let userB: string;
  const TZ = "America/Port_of_Spain";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      service: await import("@/src/modules/registry/services/registry-service"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
      data: await import("@/src/modules/registry/data/get-registry"),
      access: await import("@/src/modules/registry/data/registry-access"),
    };
    const users = await m.prisma.user.findMany({ take: 2, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (users.length < 2) throw new Error("The test database needs at least two users.");
    userA = users[0]!.id;
    userB = users[1]!.id;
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
      ...overrides,
    };
  }

  const baseConfig = {
    prefix: null as string | null,
    orgCode: null as string | null,
    suffix: null as string | null,
    padding: 3,
    resetPolicy: "CALENDAR_YEAR" as "CONTINUOUS" | "CALENDAR_YEAR" | "FINANCIAL_YEAR" | "MONTHLY",
    fyStartMonth: 10,
    fyStartDay: 1,
    fyFormat: "YYYY/YYYY" as const,
    scope: "ORGANISATION" as "ORGANISATION" | "DEPARTMENT",
    startValue: 1,
  };

  async function organisation(label: string) {
    const code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code, name: `${label} ${code}` } });
    const hr = await m.prisma.department.create({ data: { organizationId: org.id, name: "Human Resources", code: "HR" } });
    const fin = await m.prisma.department.create({ data: { organizationId: org.id, name: "Finance", code: "FIN" } });
    return { org, hr, fin };
  }

  async function sequence(
    organizationId: string,
    name: string,
    config: Partial<typeof baseConfig> & { pattern: string },
    typeCodes: string[],
    issuingDepartmentIds: string[] = [],
  ) {
    const actor = { userId: userA, organizationId, timeZone: TZ };
    const { sequenceId } = await m.admin.createOfficialSequence(
      actor,
      { name, code: name, description: null, config: { ...baseConfig, ...config } },
      {},
    );
    // Effective from long ago so fixed test dates fall inside it.
    await m.prisma.numberingSchemeVersion.updateMany({
      where: { sequenceId, status: "DRAFT" },
      data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") },
    });
    await m.admin.publishDraft(actor, sequenceId, {});
    await m.prisma.numberingSchemeVersion.updateMany({
      where: { sequenceId },
      data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") },
    });
    const types = [];
    for (const code of typeCodes) {
      types.push(
        await m.prisma.registryReferenceType.create({
          data: { organizationId, code, name: `${code} type`, sequenceId, issuingDepartmentIds },
        }),
      );
    }
    return { sequenceId, types, actor };
  }

  function input(typeId: string, extra: Record<string, unknown> = {}) {
    return {
      referenceTypeId: typeId,
      subject: "Procurement of Network Infrastructure",
      description: "Request for approval to procure network equipment for office expansion.",
      departmentId: null,
      destinationId: null,
      categoryId: null,
      responsibleOfficer: null,
      recordDate: null,
      confidentiality: "NORMAL" as const,
      idempotencyKey: randomUUID().replaceAll("-", ""),
      ...extra,
    };
  }

  const JUNE = new Date("2026-06-15T15:00:00Z");

  async function issue(v: Viewer, typeId: string, at: Date = JUNE, extra: Record<string, unknown> = {}) {
    const result = await m.service.generateReference(v, input(typeId, extra), {}, at);
    if (result.status !== "issued") throw new Error(`Expected issue, got ${JSON.stringify(result)}`);
    return result;
  }

  it("issues an independent Board Note and stores record, issuance and activity together", async () => {
    const { org } = await organisation("Independent");
    const { types, sequenceId } = await sequence(org.id, "BOARD_NOTES", { pattern: "{ORG}/{TYPE}/{YYYY}/{SEQ}", orgCode: "TURHC" }, ["BN"]);
    const result = await issue(viewer(org.id), types[0]!.id);
    expect(result.reference).toBe("TURHC/BN/2026/001");
    const record = await m.prisma.registryRecord.findUniqueOrThrow({
      where: { id: result.recordId },
      include: { issuance: true, activities: true },
    });
    expect(record.referenceNumber).toBe("TURHC/BN/2026/001");
    expect(record.issuanceStatus).toBe("ISSUED");
    expect(record.subject).toContain("Network");
    expect(record.issuance?.sequenceId).toBe(sequenceId);
    expect(record.issuance?.periodKey).toBe("Y2026");
    expect(record.issuance?.sequenceValue).toBe(BigInt(1));
    expect(record.issuance?.schemeVersionId).toBeTruthy();
    expect(record.activities.map((activity) => activity.kind)).toContain("ISSUED");
    const audit = await m.prisma.auditEvent.count({ where: { entityId: result.recordId, action: "ISSUE" } });
    expect(audit).toBe(1);
  });

  it("finds a record again by full and partial reference, subject, description, department and date", async () => {
    const { org, hr } = await organisation("Search");
    const { types } = await sequence(org.id, "EC_NOTES", { pattern: "EC/{YYYY}/{SEQ}" }, ["EC"]);
    const v = viewer(org.id);
    const issued = await issue(v, types[0]!.id, JUNE, {
      subject: "Rehabilitation of Community Infrastructure",
      description: "Approval for the rehabilitation of selected community facilities.",
      departmentId: hr.id,
    });
    const base = {
      query: "",
      view: "all" as const,
      status: "current" as const,
      typeIds: [],
      departmentIds: [],
      categoryIds: [],
      authorityIds: [],
      sources: [],
      approvalStatuses: [],
      tag: null,
      from: null,
      to: null,
      year: null,
      sort: "date" as const,
      order: "desc" as const,
      page: 1,
    };
    for (const query of [issued.reference, "2026/00", "rehabilitation", "community facilities"]) {
      const { rows } = await m.data.listRegister(v, { ...base, query });
      expect(rows.map((row) => row.id), query).toContain(issued.recordId);
    }
    expect((await m.data.listRegister(v, { ...base, departmentIds: [hr.id] })).rows).toHaveLength(1);
    // Created "now" in the database's clock, so filter on today's date.
    const today = new Date().toISOString().slice(0, 10);
    expect((await m.data.listRegister(v, { ...base, from: "2000-01-01", to: today })).total).toBeGreaterThanOrEqual(1);
    expect((await m.data.listRegister(v, { ...base, to: "2000-01-01" })).total).toBe(0);
  });

  it("never issues the same number to simultaneous requests", async () => {
    const { org } = await organisation("Concurrent");
    const { types } = await sequence(org.id, "CONCURRENT", { pattern: "C/{YYYY}/{SEQ}" }, ["CC"]);
    const v = viewer(org.id);
    const results = await Promise.all(Array.from({ length: 40 }, () => m.service.generateReference(v, input(types[0]!.id), {}, JUNE)));
    const references = results.map((result) => (result.status === "issued" ? result.reference : `FAIL ${result.message}`));
    expect(references.filter((reference) => reference.startsWith("FAIL"))).toEqual([]);
    expect(new Set(references).size).toBe(40);
    const values = (
      await m.prisma.numberIssuance.findMany({ where: { organizationId: org.id }, select: { sequenceValue: true } })
    ).map((row) => Number(row.sequenceValue));
    expect(values.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, index) => index + 1));
  });

  it("returns the same reference for repeated submissions of one form (double click, retry)", async () => {
    const { org } = await organisation("Idempotent");
    const { types } = await sequence(org.id, "IDEMPOTENT", { pattern: "I/{YYYY}/{SEQ}" }, ["ID"]);
    const v = viewer(org.id);
    const once = input(types[0]!.id);
    const results = await Promise.all(Array.from({ length: 10 }, () => m.service.generateReference(v, once, {}, JUNE)));
    const references = new Set(results.map((result) => (result.status === "issued" ? result.reference : result.status)));
    expect([...references]).toEqual(["I/2026/001"]);
    const later = await m.service.generateReference(v, once, {}, JUNE);
    expect(later.status === "issued" && later.repeated).toBe(true);
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id } })).toBe(1);
    expect(await m.service.generateReference(v, input(types[0]!.id), {}, JUNE)).toMatchObject({ reference: "I/2026/002" });
  });

  it("restarts at the calendar year in the organisation's time zone", async () => {
    const { org } = await organisation("Calendar");
    const { types } = await sequence(org.id, "CALENDAR", { pattern: "EC/{YYYY}/{SEQ}" }, ["EC"]);
    const v = viewer(org.id);
    await issue(v, types[0]!.id, new Date("2026-12-30T12:00:00Z"));
    // 03:00 UTC on 1 January is still 31 December in Port of Spain.
    expect((await issue(v, types[0]!.id, new Date("2027-01-01T03:00:00Z"))).reference).toBe("EC/2026/002");
    expect((await issue(v, types[0]!.id, new Date("2027-01-01T05:00:00Z"))).reference).toBe("EC/2027/001");
    expect((await issue(v, types[0]!.id, new Date("2027-02-01T05:00:00Z"))).reference).toBe("EC/2027/002");
  });

  it("restarts at the configured financial year", async () => {
    const { org } = await organisation("Financial");
    const { types } = await sequence(
      org.id,
      "FINANCIAL",
      { pattern: "FIN/BN/{FY}/{SEQ}", resetPolicy: "FINANCIAL_YEAR", fyStartMonth: 10, fyStartDay: 1 },
      ["FB"],
    );
    const v = viewer(org.id);
    expect((await issue(v, types[0]!.id, new Date("2026-09-30T15:00:00Z"))).reference).toBe("FIN/BN/2025/2026/001");
    expect((await issue(v, types[0]!.id, new Date("2026-10-01T15:00:00Z"))).reference).toBe("FIN/BN/2026/2027/001");
    expect((await issue(v, types[0]!.id, new Date("2027-01-05T15:00:00Z"))).reference).toBe("FIN/BN/2026/2027/002");
  });

  it("restarts each month when configured", async () => {
    const { org } = await organisation("Monthly");
    const { types } = await sequence(org.id, "MONTHLY", { pattern: "M/{YYYY}/{MM}/{SEQ}", resetPolicy: "MONTHLY" }, ["MO"]);
    const v = viewer(org.id);
    expect((await issue(v, types[0]!.id, new Date("2026-03-31T15:00:00Z"))).reference).toBe("M/2026/03/001");
    expect((await issue(v, types[0]!.id, new Date("2026-04-01T15:00:00Z"))).reference).toBe("M/2026/04/001");
    expect((await issue(v, types[0]!.id, new Date("2026-04-02T15:00:00Z"))).reference).toBe("M/2026/04/002");
  });

  it("continues indefinitely across calendar and financial years", async () => {
    const { org } = await organisation("Continuous");
    const { types } = await sequence(org.id, "CONTINUOUS", { pattern: "BN/{SEQ}", resetPolicy: "CONTINUOUS", padding: 5 }, ["BN"]);
    const v = viewer(org.id);
    expect((await issue(v, types[0]!.id, new Date("2026-09-30T15:00:00Z"))).reference).toBe("BN/00001");
    expect((await issue(v, types[0]!.id, new Date("2026-12-31T15:00:00Z"))).reference).toBe("BN/00002");
    expect((await issue(v, types[0]!.id, new Date("2027-01-01T15:00:00Z"))).reference).toBe("BN/00003");
  });

  it("continues an existing manual register; setting the number back skips numbers still in the register", async () => {
    const { org } = await organisation("Opening");
    const { types, sequenceId, actor } = await sequence(org.id, "OPENING", { pattern: "EC/{YYYY}/{SEQ}" }, ["EC"]);
    // Opening values apply to the current period, so issue "now".
    const now = new Date();
    const year = new Date().getUTCFullYear();
    await m.admin.setNextNumber(actor, sequenceId, { scopeKey: "ORG", nextValue: BigInt(49), reason: "Last issued EC/x/048 in the manual register" }, {});
    const first = await m.service.generateReference(viewer(org.id), input(types[0]!.id), {}, now);
    expect(first).toMatchObject({ status: "issued", reference: `EC/${year}/049` });
    await expect(
      m.admin.setNextNumber(actor, sequenceId, { scopeKey: "ORG", nextValue: BigInt(49), reason: "Going back to 49" }, {}),
    ).resolves.toMatchObject({ nextReference: `EC/${year}/050` });
    await m.admin.setNextNumber(actor, sequenceId, { scopeKey: "ORG", nextValue: BigInt(10), reason: "Going back to 10" }, {});
    expect(await m.service.generateReference(viewer(org.id), input(types[0]!.id), {}, now)).toMatchObject({ reference: `EC/${year}/010` });
  });

  it("shares one counter between reference types on the same sequence", async () => {
    const { org } = await organisation("Shared");
    const { types } = await sequence(org.id, "SHARED", { pattern: "{TYPE}/{YYYY}/{SEQ}" }, ["SEC", "SECX"]);
    const v = viewer(org.id);
    expect((await issue(v, types[0]!.id)).reference).toBe("SEC/2026/001");
    expect((await issue(v, types[1]!.id)).reference).toBe("SECX/2026/002");
    expect((await issue(v, types[0]!.id)).reference).toBe("SEC/2026/003");
  });

  it("keeps separate departmental counters and enforces departmental issuing rights", async () => {
    const { org, hr, fin } = await organisation("Departmental");
    const { types } = await sequence(
      org.id,
      "DEPT_BN",
      { pattern: "{DEPT}/BN/{YYYY}/{SEQ}", scope: "DEPARTMENT", padding: 4 },
      ["DBN"],
      [hr.id],
    );
    const hrOfficer = viewer(org.id, { departmentId: hr.id, canManage: false });
    const finOfficer = viewer(org.id, { departmentId: fin.id, canManage: false });
    expect((await issue(hrOfficer, types[0]!.id, JUNE, { departmentId: hr.id })).reference).toBe("HR/BN/2026/0001");
    expect((await issue(hrOfficer, types[0]!.id, JUNE, { departmentId: fin.id })).reference).toBe("FIN/BN/2026/0001");
    expect((await issue(hrOfficer, types[0]!.id, JUNE, { departmentId: hr.id })).reference).toBe("HR/BN/2026/0002");
    const refused = await m.service.generateReference(finOfficer, input(types[0]!.id, { departmentId: fin.id }), {}, JUNE);
    expect(refused.status).toBe("error");
    const missing = await m.service.generateReference(hrOfficer, input(types[0]!.id), {}, JUNE);
    expect(missing).toMatchObject({ status: "error" });
  });

  it("previews without consuming a number", async () => {
    const { org } = await organisation("Preview");
    const { types } = await sequence(org.id, "PREVIEW", { pattern: "P/{YYYY}/{SEQ}" }, ["PV"]);
    const v = viewer(org.id);
    const now = new Date();
    const year = now.getUTCFullYear();
    for (let index = 0; index < 5; index += 1) {
      expect((await m.data.previewNextReference(v, types[0]!.id, null, {}, now))?.next).toBe(`P/${year}/001`);
    }
    expect(await m.prisma.numberingCounter.count({ where: { organizationId: org.id } })).toBe(0);
    expect((await m.service.generateReference(v, input(types[0]!.id), {}, now)) as { reference: string }).toMatchObject({
      reference: `P/${year}/001`,
    });
  });

  it("publishing a new format leaves issued references unchanged", async () => {
    const { org } = await organisation("Versioning");
    const { types, sequenceId, actor } = await sequence(org.id, "VERSIONED", { pattern: "BN/{YYYY}/{SEQ}" }, ["VB"]);
    const v = viewer(org.id);
    const now = new Date();
    const year = now.getUTCFullYear();
    const old = await m.service.generateReference(v, input(types[0]!.id), {}, now);
    await m.admin.saveDraftVersion(
      actor,
      sequenceId,
      { config: { ...baseConfig, pattern: "{ORG}/BN/{YYYY}/{SEQ}", orgCode: "TURHC" }, effectiveFrom: null, notes: "Add org code" },
      {},
    );
    await m.admin.publishDraft(actor, sequenceId, {});
    const fresh = await m.service.generateReference(v, input(types[0]!.id), {}, new Date());
    expect(old).toMatchObject({ reference: `BN/${year}/001` });
    expect(fresh).toMatchObject({ reference: `TURHC/BN/${year}/002` });
    const rows = await m.prisma.numberIssuance.findMany({
      where: { sequenceId },
      orderBy: { issuedAt: "asc" },
      include: { schemeVersion: { select: { versionNumber: true } } },
    });
    expect(rows.map((row) => [row.reference, row.schemeVersion?.versionNumber])).toEqual([
      [`BN/${year}/001`, 1],
      [`TURHC/BN/${year}/002`, 2],
    ]);
  });

  it("refuses to publish a yearly format that would repeat references", async () => {
    const { org } = await organisation("Ambiguous");
    const actor = { userId: userA, organizationId: org.id, timeZone: TZ };
    await expect(
      m.admin.createOfficialSequence(actor, { name: "Bad", code: "BAD", description: null, config: { ...baseConfig, pattern: "BN/{SEQ}" } }, {}),
    ).rejects.toThrow(/calendar year/);
  });

  it("keeps a cancelled reference in the register and never reissues it", async () => {
    const { org } = await organisation("Cancel");
    const { types } = await sequence(org.id, "CANCEL", { pattern: "X/{YYYY}/{SEQ}" }, ["XC"]);
    const v = viewer(org.id);
    const first = await issue(v, types[0]!.id);
    await m.service.cancelReference(v, first.recordId, "CANCELLED", "Raised in error, duplicate of another note", {});
    const second = await issue(v, types[0]!.id);
    expect(second.reference).toBe("X/2026/002");
    const cancelled = await m.prisma.registryRecord.findUniqueOrThrow({ where: { id: first.recordId }, include: { issuance: true } });
    expect(cancelled.issuanceStatus).toBe("CANCELLED");
    expect(cancelled.issuance?.status).toBe("CANCELLED");
    expect(cancelled.issuance?.statusReason).toContain("duplicate");
    expect(cancelled.subject).toContain("Network");
  });

  it("the database refuses to delete or rewrite an issued reference", async () => {
    const { org } = await organisation("Immutable");
    const { types } = await sequence(org.id, "IMMUTABLE", { pattern: "Z/{YYYY}/{SEQ}" }, ["ZZ"]);
    const issued = await issue(viewer(org.id), types[0]!.id);
    await expect(m.prisma.numberIssuance.deleteMany({ where: { registryRecordId: issued.recordId } })).rejects.toThrow();
    await expect(
      m.prisma.numberIssuance.updateMany({ where: { registryRecordId: issued.recordId }, data: { reference: "Z/2026/999" } }),
    ).rejects.toThrow();
    await expect(m.prisma.registryRecord.delete({ where: { id: issued.recordId } })).rejects.toThrow();
  });

  it("amends the description with history and keeps follow-up updates separate", async () => {
    const { org } = await organisation("Amend");
    const { types } = await sequence(org.id, "AMEND", { pattern: "A/{YYYY}/{SEQ}" }, ["AM"]);
    const v = viewer(org.id);
    const issued = await issue(v, types[0]!.id);
    await expect(
      m.service.updateParticulars(v, issued.recordId, { expectedVersion: 1, reason: null, description: "Changed" }, {}),
    ).rejects.toThrow(/reason/);
    await m.service.updateParticulars(
      v,
      issued.recordId,
      { expectedVersion: 1, reason: "Clarified scope", description: "Network equipment for the Scarborough office expansion." },
      {},
    );
    await m.service.addRecordNote(v, issued.recordId, "Submitted to the Board Secretary.", {});
    await expect(
      m.service.updateParticulars(v, issued.recordId, { expectedVersion: 1, reason: "stale", subject: "Old tab" }, {}),
    ).rejects.toThrow(/Someone else/);
    const activities = await m.prisma.registryRecordActivity.findMany({ where: { recordId: issued.recordId } });
    const amendment = activities.find((activity) => activity.kind === "AMENDED");
    expect(amendment?.previousValue).toContain("procure network equipment");
    expect(amendment?.newValue).toContain("Scarborough");
    expect(amendment?.reason).toBe("Clarified scope");
    expect(activities.some((activity) => activity.kind === "NOTE")).toBe(true);
  });

  it("skips a reference already in the register (imported) instead of issuing it twice", async () => {
    const { org } = await organisation("Collision");
    const { types, sequenceId } = await sequence(org.id, "COLLIDE", { pattern: "K/{YYYY}/{SEQ}" }, ["KK"]);
    const v = viewer(org.id);
    const imported = await m.prisma.registryRecord.create({
      data: {
        organizationId: org.id,
        referenceTypeId: types[0]!.id,
        referenceNumber: "K/2026/001",
        subject: "From the manual register",
        issuanceStatus: "IMPORTED",
      },
    });
    await m.prisma.numberIssuance.create({
      data: { organizationId: org.id, sequenceId, reference: "K/2026/001", status: "IMPORTED", origin: "IMPORTED", registryRecordId: imported.id },
    });
    const result = await m.service.generateReference(v, input(types[0]!.id), {}, JUNE);
    expect(result).toMatchObject({ status: "issued", reference: "K/2026/002" });
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id } })).toBe(2);
  });

  it("isolates organisations that use the same format", async () => {
    const one = await organisation("Isolation A");
    const two = await organisation("Isolation B");
    const a = await sequence(one.org.id, "ISO", { pattern: "BN/{YYYY}/{SEQ}" }, ["BN"]);
    const b = await sequence(two.org.id, "ISO", { pattern: "BN/{YYYY}/{SEQ}" }, ["BN"]);
    const issuedA = await issue(viewer(one.org.id), a.types[0]!.id);
    await issue(viewer(one.org.id), a.types[0]!.id);
    const issuedB = await issue(viewer(two.org.id), b.types[0]!.id);
    expect(issuedA.reference).toBe("BN/2026/001");
    expect(issuedB.reference).toBe("BN/2026/001");
    expect(await m.data.getRegistryRecord(viewer(two.org.id), issuedA.recordId)).toBeNull();
    // Another organisation's type cannot be used.
    const crossed = await m.service.generateReference(viewer(two.org.id), input(a.types[0]!.id), {}, JUNE);
    expect(crossed.status).toBe("invalid");
    // Another organisation's department is refused.
    const crossDept = await m.service.generateReference(viewer(two.org.id), input(b.types[0]!.id, { departmentId: one.hr.id }), {}, JUNE);
    expect(crossDept.status).toBe("error");
  });

  it("hides confidential and other people's records according to permissions", async () => {
    const { org, hr, fin } = await organisation("Visibility");
    const { types } = await sequence(org.id, "VIS", { pattern: "V/{YYYY}/{SEQ}" }, ["VV"]);
    const author = viewer(org.id, { userId: userA, departmentId: hr.id });
    const secret = await issue(author, types[0]!.id, JUNE, { confidentiality: "CONFIDENTIAL", departmentId: hr.id });
    const open = await issue(author, types[0]!.id, JUNE, { departmentId: hr.id });
    const generalViewer = viewer(org.id, { userId: userB, canViewConfidential: false });
    const deptOnly = viewer(org.id, { userId: userB, canViewAll: false, canViewDepartment: true, canViewConfidential: false, departmentId: fin.id });
    const ownOnly = viewer(org.id, { userId: userB, canViewAll: false, canViewConfidential: false });
    expect(await m.data.getRegistryRecord(generalViewer, secret.recordId)).toBeNull();
    expect(await m.data.getRegistryRecord(generalViewer, open.recordId)).not.toBeNull();
    expect(await m.data.getRegistryRecord(deptOnly, open.recordId)).toBeNull();
    expect(await m.data.getRegistryRecord(ownOnly, open.recordId)).toBeNull();
    expect(await m.data.getRegistryRecord(author, secret.recordId)).not.toBeNull();
    // Palette search never offers confidential records, even to their author.
    const hits = await m.data.searchReferencesLive(author, "V/2026");
    expect(hits.map((hit) => hit.id)).not.toContain(secret.recordId);
    await expect(m.service.cancelReference(generalViewer, secret.recordId, "VOIDED", "Not allowed to see it", {})).rejects.toThrow(/not found|couldn't find/);
  });

  it("does not touch payroll, contracts or employees", async () => {
    const before = await Promise.all([
      m.prisma.payRun.count(),
      m.prisma.payslip.count(),
      m.prisma.employmentContract.count(),
      m.prisma.employee.count(),
      m.prisma.payrollLineItem.count(),
    ]);
    const { org } = await organisation("Payroll");
    const { types } = await sequence(org.id, "PAYROLL_SAFE", { pattern: "EA/{YYYY}/{SEQ}" }, ["EA"]);
    await issue(viewer(org.id), types[0]!.id);
    const after = await Promise.all([
      m.prisma.payRun.count(),
      m.prisma.payslip.count(),
      m.prisma.employmentContract.count(),
      m.prisma.employee.count(),
      m.prisma.payrollLineItem.count(),
    ]);
    expect(after).toEqual(before);
  });
});
