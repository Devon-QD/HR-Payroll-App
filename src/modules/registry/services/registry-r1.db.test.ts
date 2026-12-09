/**
 * Records & Governance R1 database tests: concurrency at scale, tenants,
 * rollovers, registration of external and manual numbers, reservations,
 * batches, the recycle bin, legal hold, supersession and corrections.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R1 (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
    data: typeof import("@/src/modules/registry/data/get-registry");
  };
  let m: Modules;
  let userA: string;
  let userB: string;
  const TZ = "America/Port_of_Spain";
  const JUNE = new Date("2026-06-15T15:00:00Z");

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      service: await import("@/src/modules/registry/services/registry-service"),
      life: await import("@/src/modules/registry/services/registry-lifecycle-service"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
      data: await import("@/src/modules/registry/data/get-registry"),
    };
    const users = await m.prisma.user.findMany({ take: 2, orderBy: { createdAt: "asc" }, select: { id: true } });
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

  async function organisation(label: string) {
    const code = `R${randomUUID().slice(0, 8).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code, name: `${label} ${code}` } });
    const depts = await Promise.all(
      ["HR", "FIN", "ICT"].map((dc) => m.prisma.department.create({ data: { organizationId: org.id, name: dc, code: dc } })),
    );
    return { org, depts };
  }

  async function sequence(
    organizationId: string,
    name: string,
    config: Record<string, unknown> & { pattern: string },
    typeCodes: string[],
  ) {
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
          padding: 4,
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
    const types = [];
    for (const code of typeCodes) {
      types.push(await m.prisma.registryReferenceType.create({ data: { organizationId, code, name: `${code} type`, sequenceId } }));
    }
    return { sequenceId, types };
  }

  function input(typeId: string, extra: Record<string, unknown> = {}) {
    return {
      referenceTypeId: typeId,
      subject: "Departmental requisition",
      description: "Concurrency and lifecycle test.",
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

  async function issue(v: Viewer, typeId: string, at: Date = JUNE, extra: Record<string, unknown> = {}) {
    const result = await m.service.generateReference(v, input(typeId, extra), {}, at);
    if (result.status !== "issued") throw new Error(`Expected issue, got ${JSON.stringify(result)}`);
    return result;
  }

  async function authority(organizationId: string, code: string, normalization = "STANDARD") {
    return m.prisma.registryDestination.create({ data: { organizationId, code, name: `${code} authority`, kind: "EXECUTIVE_COUNCIL", normalization } });
  }

  // ------------------------------------------------------------ concurrency

  it("issues 100 simultaneous requests on one sequence as 100 distinct consecutive numbers", async () => {
    const { org } = await organisation("Hundred");
    const { types } = await sequence(org.id, "HUNDRED", { pattern: "PR-{YYYY}-{SEQ}" }, ["PR"]);
    const v = viewer(org.id);
    const results = await Promise.all(Array.from({ length: 100 }, () => m.service.generateReference(v, input(types[0]!.id), {}, JUNE)));
    const refs = results.map((r) => (r.status === "issued" ? r.reference : `FAIL:${JSON.stringify(r)}`));
    expect(refs.filter((r) => r.startsWith("FAIL"))).toEqual([]);
    expect(new Set(refs).size).toBe(100);
    const values = refs.map((r) => Number(r.split("-").pop())).sort((a, b) => a - b);
    expect(values).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  }, 120_000);

  it("keeps independent departmental counters under concurrent use", async () => {
    const { org, depts } = await organisation("Departments");
    const { types } = await sequence(org.id, "DEPTREQ", { pattern: "PR-{DEPT}-{YYYY}-{SEQ}", scope: "DEPARTMENT" }, ["PR"]);
    const v = viewer(org.id);
    const jobs = depts.flatMap((dept) =>
      Array.from({ length: 30 }, () => m.service.generateReference(v, input(types[0]!.id, { departmentId: dept.id }), {}, JUNE)),
    );
    const results = await Promise.all(jobs);
    const refs = results.map((r) => (r.status === "issued" ? r.reference : "FAIL"));
    expect(refs).not.toContain("FAIL");
    expect(new Set(refs).size).toBe(90);
    for (const code of ["HR", "FIN", "ICT"]) {
      const mine = refs.filter((r) => r.startsWith(`PR-${code}-`)).map((r) => Number(r.split("-").pop())).sort((a, b) => a - b);
      expect(mine).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    }
  }, 120_000);

  it("lets two organisations issue the same reference text concurrently, each once", async () => {
    const a = await organisation("TenantA");
    const b = await organisation("TenantB");
    const sa = await sequence(a.org.id, "TEN", { pattern: "BM-{YYYY}-{SEQ}", padding: 3 }, ["BM"]);
    const sb = await sequence(b.org.id, "TEN", { pattern: "BM-{YYYY}-{SEQ}", padding: 3 }, ["BM"]);
    const results = await Promise.all([
      ...Array.from({ length: 20 }, () => m.service.generateReference(viewer(a.org.id), input(sa.types[0]!.id), {}, JUNE)),
      ...Array.from({ length: 20 }, () => m.service.generateReference(viewer(b.org.id), input(sb.types[0]!.id), {}, JUNE)),
    ]);
    const refs = results.map((r) => (r.status === "issued" ? r.reference : "FAIL"));
    expect(refs).not.toContain("FAIL");
    expect(new Set(refs.slice(0, 20)).size).toBe(20);
    expect(new Set(refs.slice(20)).size).toBe(20);
    expect([...new Set(refs.slice(0, 20))].sort()).toEqual([...new Set(refs.slice(20))].sort());
    // Organisation A's register never shows B's records.
    const aRows = await m.data.listRegister(viewer(a.org.id), { ...(await import("@/src/modules/registry/lib/register-params")).parseRegisterParams({}) });
    expect(aRows.total).toBe(20);
  }, 120_000);

  it("returns one reference for ten simultaneous submissions of the same form", async () => {
    const { org } = await organisation("Double");
    const { types } = await sequence(org.id, "DOUBLE", { pattern: "SN-{YYYY}-{SEQ}" }, ["SN"]);
    const v = viewer(org.id);
    const form = input(types[0]!.id);
    const results = await Promise.all(Array.from({ length: 10 }, () => m.service.generateReference(v, form, {}, JUNE)));
    const refs = new Set(results.map((r) => (r.status === "issued" ? r.reference : "FAIL")));
    expect([...refs]).toEqual(["SN-2026-0001"]);
    expect(await m.prisma.numberIssuance.count({ where: { organizationId: org.id } })).toBe(1);
  }, 60_000);

  it("consumes no number when the transaction fails", async () => {
    const { org } = await organisation("Failure");
    const { types } = await sequence(org.id, "FAIL", { pattern: "F-{DEPT}-{SEQ}", scope: "DEPARTMENT", resetPolicy: "CONTINUOUS" }, ["F"]);
    const v = viewer(org.id);
    const bad = await m.service.generateReference(v, input(types[0]!.id, { departmentId: "does-not-exist" }), {}, JUNE);
    expect(bad.status).toBe("error");
    expect(await m.prisma.numberingCounter.count({ where: { organizationId: org.id } })).toBe(0);
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id } })).toBe(0);
  });

  it("rolls over by calendar year, financial year and month, also under concurrency", async () => {
    const { org } = await organisation("Rollover");
    const year = await sequence(org.id, "YR", { pattern: "Y-{YYYY}-{SEQ}" }, ["Y"]);
    const fy = await sequence(org.id, "FY", { pattern: "PO-{FY}-{SEQ}", resetPolicy: "FINANCIAL_YEAR", fyFormat: "YY/YY" }, ["PO"]);
    const month = await sequence(org.id, "MO", { pattern: "M-{YYYY}{MM}-{SEQ}", resetPolicy: "MONTHLY" }, ["M"]);
    const v = viewer(org.id);
    // 23:30 local on 31 Dec is still 2026 in Port of Spain (03:30 UTC next day).
    const lateDec = new Date("2027-01-01T03:30:00Z");
    const earlyJan = new Date("2027-01-01T04:30:00Z");
    const decRefs = await Promise.all(Array.from({ length: 5 }, () => issue(v, year.types[0]!.id, lateDec)));
    const janRefs = await Promise.all(Array.from({ length: 5 }, () => issue(v, year.types[0]!.id, earlyJan)));
    expect(decRefs.every((r) => r.reference.startsWith("Y-2026-"))).toBe(true);
    expect(janRefs.map((r) => r.reference).sort()).toEqual(["Y-2027-0001", "Y-2027-0002", "Y-2027-0003", "Y-2027-0004", "Y-2027-0005"]);
    expect((await issue(v, fy.types[0]!.id, new Date("2026-09-30T12:00:00Z"))).reference).toBe("PO-25/26-0001");
    expect((await issue(v, fy.types[0]!.id, new Date("2026-10-01T12:00:00Z"))).reference).toBe("PO-26/27-0001");
    const fyRecord = await m.prisma.registryRecord.findFirst({ where: { organizationId: org.id, referenceNumber: "PO-26/27-0001" } });
    expect(fyRecord?.financialPeriod).toBe("26/27");
    expect((await issue(v, month.types[0]!.id, new Date("2026-03-31T12:00:00Z"))).reference).toBe("M-202603-0001");
    expect((await issue(v, month.types[0]!.id, new Date("2026-04-01T12:00:00Z"))).reference).toBe("M-202604-0001");
  }, 60_000);

  it("keeps issuing unique numbers while the format is changed mid-stream", async () => {
    const { org } = await organisation("Change");
    const { types, sequenceId } = await sequence(org.id, "CHG", { pattern: "OLD-{YYYY}-{SEQ}", resetPolicy: "CONTINUOUS" }, ["C"]);
    const v = viewer(org.id);
    const actor = { userId: userA, organizationId: org.id, timeZone: TZ };
    const first = Promise.all(Array.from({ length: 20 }, () => m.service.generateReference(v, input(types[0]!.id), {})));
    const change = (async () => {
      await m.admin.saveDraftVersion(actor, sequenceId, {
        config: {
          prefix: null, orgCode: null, suffix: null, padding: 4, resetPolicy: "CONTINUOUS", fyStartMonth: 10, fyStartDay: 1,
          fyFormat: "YYYY/YYYY", scope: "ORGANISATION", startValue: 1, pattern: "NEW-{YYYY}-{SEQ}",
        },
        effectiveFrom: null,
        notes: null,
      }, {});
      await m.admin.publishDraft(actor, sequenceId, {});
    })();
    const [results] = await Promise.all([first, change.catch((error) => error)]);
    const after = await Promise.all(Array.from({ length: 10 }, () => m.service.generateReference(v, input(types[0]!.id), {})));
    const all = [...results, ...after].map((r) => (r.status === "issued" ? r.reference : "FAIL"));
    expect(all).not.toContain("FAIL");
    expect(new Set(all).size).toBe(30);
    // Each issuance keeps the version it was issued with.
    const issuances = await m.prisma.numberIssuance.findMany({ where: { organizationId: org.id }, include: { schemeVersion: true } });
    for (const row of issuances) {
      expect(row.reference.startsWith(row.schemeVersion!.pattern.split("-")[0]!)).toBe(true);
    }
  }, 120_000);

  // ------------------------------------------------------------ registration

  it("registers external references per authority without claiming them as internal", async () => {
    const { org } = await organisation("External");
    const exco = await authority(org.id, "EXCO", "IGNORE_SEPARATORS");
    const board = await authority(org.id, "BOARD");
    const minutes = await m.prisma.registryReferenceType.create({
      data: { organizationId: org.id, code: "ECM", name: "Executive Council Minute", issuerMode: "EXTERNAL", defaultDestinationId: exco.id },
    });
    const v = viewer(org.id);
    const reg = (number: string, authorityId: string | null) =>
      m.life.registerReference(v, { ...input(minutes.id), source: "EXTERNAL", referenceNumber: number, issuingAuthorityId: authorityId }, {});
    const first = await reg("ECM-228/2026", exco.id);
    expect(first.status).toBe("registered");
    // Same number from another authority is a different reference.
    expect((await reg("ECM-228/2026", board.id)).status).toBe("registered");
    // The same authority with other separators is a duplicate.
    expect((await reg("ecm 228 2026", exco.id)).status).toBe("duplicate");
    // The type default supplies the authority.
    expect((await reg("ECM-229/2026", null)).status).toBe("registered");
    const record = await m.prisma.registryRecord.findFirstOrThrow({ where: { organizationId: org.id, referenceNumber: "ECM-228/2026", issuingAuthorityId: exco.id } });
    expect(record.referenceSource).toBe("EXTERNAL");
    expect(record.namespaceKey).toBe(`AUTH:${exco.id}`);
    expect(record.approvalStatus).toBe("NOT_REQUIRED");
    expect(await m.prisma.numberIssuance.count({ where: { organizationId: org.id } })).toBe(0);
    // External types can never be generated.
    const gen = await m.service.generateReference(v, input(minutes.id), {});
    expect(gen.status).toBe("error");
  });

  it("skips a manually registered internal number when generating", async () => {
    const { org } = await organisation("Manual");
    const { types } = await sequence(org.id, "MAN", { pattern: "HR/CON/{YYYY}/{SEQ}" }, ["CON"]);
    const v = viewer(org.id);
    const manual = await m.life.registerReference(
      v,
      { ...input(types[0]!.id), source: "MANUAL", referenceNumber: "hr/con/2026/0001", issuingAuthorityId: null },
      {},
    );
    expect(manual.status).toBe("registered");
    expect((await issue(v, types[0]!.id)).reference).toBe("HR/CON/2026/0002");
    // And a generated number cannot be registered again by hand.
    const again = await m.life.registerReference(
      v,
      { ...input(types[0]!.id), source: "MANUAL", referenceNumber: "HR/CON/2026/0002", issuingAuthorityId: null },
      {},
    );
    expect(again.status).toBe("duplicate");
  });

  it("does not disclose a confidential record's subject through the duplicate check", async () => {
    const { org } = await organisation("Leak");
    const { types } = await sequence(org.id, "LEAK", { pattern: "L-{SEQ}", resetPolicy: "CONTINUOUS" }, ["L"]);
    const secret = await issue(viewer(org.id), types[0]!.id, JUNE, { subject: "Secret disciplinary matter", confidentiality: "CONFIDENTIAL" });
    const outsider = viewer(org.id, { userId: userB, canViewConfidential: false, canViewAll: true });
    const check = await m.life.checkDuplicate(m.prisma, outsider, secret.reference, null);
    expect(check.status).toBe("taken");
    expect(check.status === "taken" && check.existing).toBeNull();
  });

  // ------------------------------------------------------------ batches and reservations

  it("issues a batch atomically and returns the same batch on retry", async () => {
    const { org } = await organisation("Batch");
    const { types } = await sequence(org.id, "BATCH", { pattern: "INV{SEQ}", padding: 8, resetPolicy: "CONTINUOUS" }, ["INV"]);
    const v = viewer(org.id);
    const form = { ...input(types[0]!.id), count: 5, reserve: false };
    const [a, b] = await Promise.all([m.life.issueBatch(v, form, {}), m.life.issueBatch(v, form, {})]);
    expect(a.status).toBe("issued");
    expect(b.status).toBe("issued");
    const refsA = a.status === "issued" ? a.records.map((r) => r.reference) : [];
    const refsB = b.status === "issued" ? b.records.map((r) => r.reference) : [];
    expect(refsA).toEqual(refsB);
    expect(refsA).toEqual(["INV00000001", "INV00000002", "INV00000003", "INV00000004", "INV00000005"]);
    expect(await m.prisma.numberIssuance.count({ where: { organizationId: org.id } })).toBe(5);
  }, 60_000);

  it("reserves numbers, uses, releases and lapses them, and never reissues any", async () => {
    const { org } = await organisation("Reserve");
    const { types } = await sequence(org.id, "RES", { pattern: "BP-{YYYY}-{SEQ}", padding: 3 }, ["BP"]);
    const v = viewer(org.id);
    const now = new Date();
    const res = await m.life.issueBatch(v, { ...input(types[0]!.id, { subject: "" }), count: 3, reserve: true, holdDays: 7 }, {}, now);
    if (res.status !== "issued") throw new Error(JSON.stringify(res));
    const [r1, r2, r3] = res.records;
    expect((await m.prisma.registryRecord.findUniqueOrThrow({ where: { id: r1!.id } })).issuanceStatus).toBe("RESERVED");
    await m.life.issueFromReservation(v, r1!.id, { subject: "Board paper on fleet renewal", description: null }, {});
    await m.life.releaseReservation(v, r2!.id, "Paper withdrawn before drafting", {});
    await m.prisma.registryRecord.update({ where: { id: r3!.id }, data: { reservedUntil: new Date(Date.now() - 1000) } });
    expect(await m.life.lapseExpiredReservations()).toBeGreaterThanOrEqual(1);
    const states = await m.prisma.registryRecord.findMany({ where: { id: { in: [r1!.id, r2!.id, r3!.id] } }, select: { id: true, issuanceStatus: true } });
    const byId = Object.fromEntries(states.map((s) => [s.id, s.issuanceStatus]));
    expect([byId[r1!.id], byId[r2!.id], byId[r3!.id]]).toEqual(["ISSUED", "LAPSED", "LAPSED"]);
    const next = await m.service.generateReference(v, input(types[0]!.id), {}, now);
    expect(next.status === "issued" && next.reference).toBe(`BP-${new Date().getFullYear()}-004`);
  }, 60_000);

  // ------------------------------------------------------------ bin, hold, removal

  it("hides deleted records, keeps their number retired and restores them", async () => {
    const { org } = await organisation("Bin");
    const { types } = await sequence(org.id, "BIN", { pattern: "MEM-{SEQ}", resetPolicy: "CONTINUOUS" }, ["MEM"]);
    const v = viewer(org.id);
    const one = await issue(v, types[0]!.id, JUNE, { subject: "Recycle me" });
    await m.life.moveToRecycleBin(v, one.recordId, "Created in error by a trainee", {});
    const params = (await import("@/src/modules/registry/lib/register-params")).parseRegisterParams;
    expect((await m.data.listRegister(v, params({ query: "Recycle" }))).total).toBe(0);
    expect((await m.data.listRegister(v, params({ view: "bin" }))).total).toBe(1);
    expect(await m.data.searchReferencesLive(v, "Recycle")).toEqual([]);
    // Someone without delete/restore rights cannot open the bin or the record.
    const plain = viewer(org.id, { canDelete: false, canRestore: false });
    expect((await m.data.listRegister(plain, params({ view: "bin" }))).total).toBe(0);
    expect(await m.data.getRegistryRecord(plain, one.recordId)).toBeNull();
    expect((await issue(v, types[0]!.id)).reference).toBe("MEM-0002");
    await m.life.restoreFromRecycleBin(v, one.recordId, {});
    expect((await m.data.listRegister(v, params({ query: "Recycle" }))).total).toBe(1);
  });

  it("legal hold blocks deletion in the service and in the database", async () => {
    const { org } = await organisation("Hold");
    const { types } = await sequence(org.id, "HOLD", { pattern: "H-{SEQ}", resetPolicy: "CONTINUOUS" }, ["H"]);
    const v = viewer(org.id);
    const one = await issue(v, types[0]!.id);
    await m.life.setLegalHold(v, one.recordId, true, "Subject of an audit inquiry", {});
    await expect(m.life.moveToRecycleBin(v, one.recordId, "Trying to delete", {})).rejects.toThrow(/legal hold/);
    expect(await m.life.permanentRemovalBlockers(m.prisma, org.id, one.recordId)).toContain("It is under legal hold.");
    await expect(
      m.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.registry_delete', 'on', true)`;
        await tx.registryRecordActivity.deleteMany({ where: { recordId: one.recordId } });
        await tx.numberIssuance.deleteMany({ where: { registryRecordId: one.recordId } });
        await tx.registryRecord.delete({ where: { id: one.recordId } });
      }),
    ).rejects.toThrow(/legal hold/);
  });

  it("allows permanent removal only for a fresh mistake", async () => {
    const { org } = await organisation("Remove");
    const { types } = await sequence(org.id, "REM", { pattern: "R-{SEQ}", resetPolicy: "CONTINUOUS" }, ["R"]);
    const v = viewer(org.id);
    const fresh = await issue(v, types[0]!.id, new Date());
    expect(await m.life.permanentRemovalBlockers(m.prisma, org.id, fresh.recordId)).toEqual([]);
    const old = await issue(v, types[0]!.id, new Date());
    await m.prisma.registryRecord.update({ where: { id: old.recordId }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    const blockers = await m.life.permanentRemovalBlockers(m.prisma, org.id, old.recordId);
    expect(blockers.join(" ")).toMatch(/24 hours/);
  });

  // ------------------------------------------------------------ supersede and correct

  it("supersedes a generated reference and corrects only registered numbers", async () => {
    const { org } = await organisation("Supersede");
    const { types } = await sequence(org.id, "SUP", { pattern: "TURHC-BP-{YYYY}-{SEQ}", padding: 3 }, ["BP"]);
    const exco = await authority(org.id, "EXCO");
    const ext = await m.prisma.registryReferenceType.create({ data: { organizationId: org.id, code: "ECM", name: "EC Minute", issuerMode: "EXTERNAL" } });
    const v = viewer(org.id);
    const old = await issue(v, types[0]!.id);
    const replacement = await m.life.supersedeReference(v, old.recordId, { reason: "Issued under the wrong department", idempotencyKey: randomUUID().replaceAll("-", "") }, {});
    const oldRow = await m.prisma.registryRecord.findUniqueOrThrow({ where: { id: old.recordId }, include: { issuance: true } });
    expect(oldRow.issuanceStatus).toBe("SUPERSEDED");
    expect(oldRow.supersededByRecordId).toBe(replacement.recordId);
    expect(oldRow.issuance?.status).toBe("SUPERSEDED");
    expect(replacement.reference).toBe("TURHC-BP-2026-002");
    await expect(
      m.life.correctReferenceNumber(v, replacement.recordId, { referenceNumber: "X-1", reason: "Typo in the number", expectedVersion: 1 }, {}),
    ).rejects.toThrow(/Supersede/);
    const registered = await m.life.registerReference(
      v,
      { ...input(ext.id), source: "EXTERNAL", referenceNumber: "ECM-228/2O26", issuingAuthorityId: exco.id },
      {},
    );
    if (registered.status !== "registered") throw new Error(JSON.stringify(registered));
    const fixed = await m.life.correctReferenceNumber(
      v,
      registered.recordId,
      { referenceNumber: "ECM-228/2026", reason: "Letter O typed instead of zero", expectedVersion: 1 },
      {},
    );
    expect(fixed).toBe("ECM-228/2026");
    const activity = await m.prisma.registryRecordActivity.findFirstOrThrow({ where: { recordId: registered.recordId, kind: "CORRECTED" } });
    expect(activity.previousValue).toBe("ECM-228/2O26");
  });

  it("keeps department and location scopes working with the new tokens", async () => {
    const { org } = await organisation("Location");
    const loc = await m.prisma.location.create({ data: { organizationId: org.id, code: "SCA", name: "Scarborough", locationType: "OFFICE" } });
    const { types } = await sequence(org.id, "LOC", { pattern: "{LOC}/{YYYY}/{SEQ}", scope: "LOCATION", padding: 2 }, ["L"]);
    const v = viewer(org.id);
    const missing = await m.service.generateReference(v, input(types[0]!.id), {}, JUNE);
    expect(missing.status).toBe("error");
    expect((await issue(v, types[0]!.id, JUNE, { locationId: loc.id })).reference).toBe("SCA/2026/01");
  });
  it("sets up an external type that is ready to use without any numbering", async () => {
    const { org } = await organisation("ExtSetup");
    const setup = await import("@/src/modules/registry/services/type-setup-service");
    const base = {
      typeId: null,
      name: "Cabinet Minute",
      code: "CM",
      description: null,
      numbering: { mode: "own" as const, lastIssued: null, confirmChange: false, format: (await import("@/src/modules/numbering/lib/simple-format")).defaultSimpleFormat("CM") },
      trackingMode: "TRACKING" as const,
      descriptionRequired: false,
      defaultConfidentiality: "NORMAL" as const,
      defaultDestinationId: null,
      defaultCategoryId: null,
      issuingDepartmentIds: [],
      isActive: true,
      sortOrder: 0,
    };
    const actor = { userId: userA, organizationId: org.id, timeZone: TZ };
    const saved = await setup.setupReferenceType(actor, { ...base, issuerMode: "EXTERNAL" }, {});
    const row = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: saved.typeId } });
    expect(row.issuerMode).toBe("EXTERNAL");
    expect(row.isActive).toBe(true);
    expect(row.sequenceId).toBeNull();
    expect(saved.nextReference).toBeNull();
    expect(await m.prisma.numberingSequence.count({ where: { organizationId: org.id } })).toBe(0);
    // The same form for an internal type creates its numbering.
    const internal = await setup.setupReferenceType(actor, { ...base, code: "CN", name: "Cabinet Note", issuerMode: "INTERNAL" }, {});
    expect((await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: internal.typeId } })).sequenceId).not.toBeNull();
  });
});
