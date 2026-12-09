/**
 * Database tests for deleting Registry references and setting the next number.
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 *
 *   REGISTRY_TEST_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55441/hr \
 *     npx vitest run src/modules/registry/services/registry-delete.db.test.ts
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("deleting references and setting the next number (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    service: typeof import("@/src/modules/registry/services/registry-service");
    format: typeof import("@/src/modules/numbering/lib/simple-format");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
    removal: typeof import("@/src/modules/admin/services/record-removal");
  };
  let m: Modules;
  let userId: string;
  const TZ = "America/Port_of_Spain";
  const YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric" }).format(new Date());

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      setup: await import("@/src/modules/registry/services/type-setup-service"),
      service: await import("@/src/modules/registry/services/registry-service"),
      format: await import("@/src/modules/numbering/lib/simple-format"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
      removal: await import("@/src/modules/admin/services/record-removal"),
    };
    userId = (await m.prisma.user.findFirstOrThrow({ orderBy: { createdAt: "asc" }, select: { id: true } })).id;
  }, 60_000);

  async function typeWithNumbering(code: string) {
    const prefix = `D${randomUUID().slice(0, 6).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code: prefix, name: `Delete ${prefix}` } });
    const actor = { userId, organizationId: org.id, timeZone: TZ };
    const { typeId } = await m.setup.setupReferenceType(
      actor,
      {
        typeId: null,
        name: `${code} note`,
        code,
        description: null,
        numbering: { mode: "own", format: { ...m.format.defaultSimpleFormat(code), startsWith: prefix }, lastIssued: null, confirmChange: false },
        trackingMode: "TRACKING",
        descriptionRequired: false,
        defaultConfidentiality: "NORMAL",
        defaultDestinationId: null,
        defaultCategoryId: null,
        issuingDepartmentIds: [],
        isActive: true,
        sortOrder: 0,
      },
      {},
    );
    const sequenceId = (await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } })).sequenceId!;
    return { org, actor, typeId, sequenceId, prefix };
  }

  function viewer(organizationId: string) {
    return {
      userId,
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
    };
  }
  async function issue(organizationId: string, typeId: string) {
    const result = await m.service.generateReference(
      viewer(organizationId),
      {
        referenceTypeId: typeId,
        subject: "Delete check",
        description: "",
        departmentId: null,
        destinationId: null,
        categoryId: null,
        responsibleOfficer: null,
        recordDate: null,
        confidentiality: "NORMAL",
        idempotencyKey: randomUUID().replaceAll("-", ""),
      },
      {},
    );
    if (result.status !== "issued") throw new Error(JSON.stringify(result));
    return { reference: result.reference, recordId: (await m.prisma.registryRecord.findFirstOrThrow({ where: { organizationId, referenceNumber: result.reference } })).id };
  }
  const remove = (kind: "registryRecord" | "registryReferenceType", organizationId: string, id: string) =>
    m.prisma.$transaction((tx) => m.removal.REMOVAL_KINDS[kind].remove(tx, organizationId, id));

  it("the database still refuses a delete made outside the app's removal", async () => {
    const { org, typeId } = await typeWithNumbering("BN");
    const { recordId } = await issue(org.id, typeId);
    await expect(m.prisma.numberIssuance.deleteMany({ where: { registryRecordId: recordId } })).rejects.toThrow(/cannot be deleted/);
    await expect(m.prisma.registryRecord.deleteMany({ where: { id: recordId } })).rejects.toThrow(/cannot be deleted/);
  });

  it("deleting the latest reference hands its number back; an earlier one leaves a gap", async () => {
    const { org, typeId, prefix } = await typeWithNumbering("BN");
    const first = await issue(org.id, typeId);
    const second = await issue(org.id, typeId);
    expect(second.reference).toBe(`${prefix}/${YEAR}/002`);

    await remove("registryRecord", org.id, second.recordId);
    expect(await m.prisma.registryRecord.count({ where: { id: second.recordId } })).toBe(0);
    expect((await issue(org.id, typeId)).reference).toBe(`${prefix}/${YEAR}/002`);

    await remove("registryRecord", org.id, first.recordId);
    expect((await issue(org.id, typeId)).reference).toBe(`${prefix}/${YEAR}/003`);
    const audits = await m.prisma.numberIssuance.findMany({ where: { organizationId: org.id }, orderBy: { sequenceValue: "asc" } });
    expect(audits.map((row) => row.reference)).toEqual([`${prefix}/${YEAR}/002`, `${prefix}/${YEAR}/003`]);
  });

  it("the next number can be set back to 1; numbers still in the register are skipped", async () => {
    const { org, actor, typeId, sequenceId, prefix } = await typeWithNumbering("BN");
    const one = await issue(org.id, typeId);
    await issue(org.id, typeId);
    await issue(org.id, typeId);
    await remove("registryRecord", org.id, one.recordId);

    const reset = await m.admin.setNextNumber(actor, sequenceId, { scopeKey: "ORG", nextValue: BigInt(1), reason: "Start again after deleting test notes" }, {});
    expect(reset.nextReference).toBe(`${prefix}/${YEAR}/001`);
    expect((await issue(org.id, typeId)).reference).toBe(`${prefix}/${YEAR}/001`);
    // 002 and 003 are still in the register.
    expect((await issue(org.id, typeId)).reference).toBe(`${prefix}/${YEAR}/004`);

    // Setting it to a taken number moves to the first free one.
    const taken = await m.admin.setNextNumber(actor, sequenceId, { scopeKey: "ORG", nextValue: BigInt(2), reason: "Jump back to two" }, {});
    expect(taken.nextReference).toBe(`${prefix}/${YEAR}/005`);
  });

  it("the type form's next number restarts numbering", async () => {
    const { org, actor, typeId, prefix } = await typeWithNumbering("MEMO");
    const a = await issue(org.id, typeId);
    await remove("registryRecord", org.id, a.recordId);
    await issue(org.id, typeId); // 001 again, then the owner wants to restart after deleting it
    const latest = await m.prisma.registryRecord.findFirstOrThrow({ where: { organizationId: org.id } });
    await remove("registryRecord", org.id, latest.id);
    const type = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } });
    const saved = await m.setup.setupReferenceType(
      actor,
      {
        typeId,
        name: type.name,
        code: type.code,
        description: null,
        numbering: { mode: "own", format: { ...m.format.defaultSimpleFormat("MEMO"), startsWith: prefix }, lastIssued: BigInt(9), confirmChange: false },
        trackingMode: "TRACKING",
        descriptionRequired: false,
        defaultConfidentiality: "NORMAL",
        defaultDestinationId: null,
        defaultCategoryId: null,
        issuingDepartmentIds: [],
        isActive: true,
        sortOrder: 0,
      },
      {},
    );
    expect(saved.nextReference).toBe(`${prefix}/${YEAR}/010`);
    expect((await issue(org.id, typeId)).reference).toBe(`${prefix}/${YEAR}/010`);
  });

  it("deleting a type with nothing issued also removes its own numbering", async () => {
    const { org, typeId, sequenceId } = await typeWithNumbering("TMP");
    const record = await issue(org.id, typeId);
    await remove("registryRecord", org.id, record.recordId);
    await remove("registryReferenceType", org.id, typeId);
    expect(await m.prisma.registryReferenceType.count({ where: { id: typeId } })).toBe(0);
    expect(await m.prisma.numberingSequence.count({ where: { id: sequenceId } })).toBe(0);
  });
});
