/**
 * Database tests for the one-step reference type set-up (type + numbering).
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 *
 *   REGISTRY_TEST_DATABASE_URL=postgresql://postgres:pw@127.0.0.1:55441/hr \
 *     npx vitest run src/modules/registry/services/type-setup-service.db.test.ts
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("one-step reference type set-up (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    service: typeof import("@/src/modules/registry/services/registry-service");
    format: typeof import("@/src/modules/numbering/lib/simple-format");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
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
    };
    userId = (await m.prisma.user.findFirstOrThrow({ orderBy: { createdAt: "asc" }, select: { id: true } })).id;
  });

  async function organisation() {
    const code = `S${randomUUID().slice(0, 8).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code, name: `Setup ${code}` } });
    return { org, actor: { userId, organizationId: org.id, timeZone: TZ } };
  }

  type Input = import("@/src/modules/registry/services/type-setup-service").TypeSetupInput;
  function input(code: string, numbering: Input["numbering"], extra: Partial<Input> = {}): Input {
    return {
      typeId: null,
      name: `${code} note`,
      code,
      description: null,
      numbering,
      trackingMode: "TRACKING",
      descriptionRequired: false,
      defaultConfidentiality: "NORMAL",
      defaultDestinationId: null,
      defaultCategoryId: null,
      issuingDepartmentIds: [],
      isActive: true,
      sortOrder: 0,
      ...extra,
    };
  }
  const own = (code: string, overrides: Partial<import("@/src/modules/numbering/lib/simple-format").SimpleFormat> = {}, lastIssued: bigint | null = null, confirmChange = false) => ({
    mode: "own" as const,
    format: { ...m.format.defaultSimpleFormat(code), ...overrides },
    lastIssued,
    confirmChange,
  });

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
        subject: "Set-up check",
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
    return result.reference;
  }

  it("sets up a type and its published numbering in one step, continuing a register kept by hand", async () => {
    const { org, actor } = await organisation();
    const result = await m.setup.setupReferenceType(actor, input("BN", own("BN", {}, BigInt(48))), {});
    expect(result.created).toBe(true);
    expect(result.nextReference).toBe(`BN/${YEAR}/049`);
    const type = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: result.typeId } });
    const versions = await m.prisma.numberingSchemeVersion.findMany({ where: { sequenceId: type.sequenceId! } });
    expect(versions.map((row) => [row.versionNumber, row.status, row.pattern])).toEqual([[1, "PUBLISHED", "{PREFIX}/{YYYY}/{SEQ}"]]);
    const sequence = await m.prisma.numberingSequence.findUniqueOrThrow({ where: { id: type.sequenceId! } });
    expect(sequence.kind).toBe("OFFICIAL");
    expect(await issue(org.id, type.id)).toBe(`BN/${YEAR}/049`);
    expect(await issue(org.id, type.id)).toBe(`BN/${YEAR}/050`);
  });

  it("asks to confirm a format change after issuing; issued references keep their numbers", async () => {
    const { org, actor } = await organisation();
    const { typeId } = await m.setup.setupReferenceType(actor, input("MEMO", own("MEMO")), {});
    const first = await issue(org.id, typeId);
    expect(first).toBe(`MEMO/${YEAR}/001`);

    const change = input("MEMO", own("MEMO", { separator: "-", digits: 4 }), { typeId });
    await expect(m.setup.setupReferenceType(actor, change, {})).rejects.toMatchObject({ needsConfirm: true });
    const confirmed = await m.setup.setupReferenceType(
      actor,
      input("MEMO", own("MEMO", { separator: "-", digits: 4 }, null, true), { typeId }),
      {},
    );
    expect(confirmed.formatChanged).toBe(true);
    expect(confirmed.nextReference).toBe(`MEMO-${YEAR}-0002`);
    expect(await issue(org.id, typeId)).toBe(`MEMO-${YEAR}-0002`);
    const issued = await m.prisma.numberIssuance.findMany({ where: { organizationId: org.id }, orderBy: { issuedAt: "asc" } });
    expect(issued.map((row) => row.reference)).toEqual([first, `MEMO-${YEAR}-0002`]);
    const type = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } });
    const versions = await m.prisma.numberingSchemeVersion.findMany({ where: { sequenceId: type.sequenceId! }, orderBy: { versionNumber: "asc" } });
    expect(versions.map((row) => row.status)).toEqual(["SUPERSEDED", "PUBLISHED"]);
  });

  it("saving without a format change adds no version", async () => {
    const { actor } = await organisation();
    const { typeId } = await m.setup.setupReferenceType(actor, input("COR", own("COR")), {});
    await m.setup.setupReferenceType(actor, input("COR", own("COR"), { typeId, name: "Outgoing letter" }), {});
    const type = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } });
    expect(type.name).toBe("Outgoing letter");
    expect(await m.prisma.numberingSchemeVersion.count({ where: { sequenceId: type.sequenceId! } })).toBe(1);
  });

  it("publishes numbering that was only ever left as a draft when the type is saved unchanged", async () => {
    const { org, actor } = await organisation();
    // As set up through the earlier numbering pages: a sequence with a draft version that was never published.
    const sequence = await m.prisma.numberingSequence.create({
      data: { organizationId: org.id, sequenceCode: "REG_BN", name: "BN numbers", kind: "OFFICIAL" },
    });
    await m.prisma.numberingSchemeVersion.create({
      data: {
        organizationId: org.id,
        sequenceId: sequence.id,
        versionNumber: 1,
        status: "DRAFT",
        ...m.admin.versionData({ ...m.format.simpleFormatToConfig(m.format.defaultSimpleFormat("BN")), prefix: "BN" }),
      },
    });
    const type = await m.prisma.registryReferenceType.create({
      data: { organizationId: org.id, name: "Board note", code: "BN", sequenceId: sequence.id, isActive: true },
    });
    const saved = await m.setup.setupReferenceType(
      actor,
      input("BN", own("BN"), { typeId: type.id, name: "Board note" }),
      {},
    );
    expect(saved.nextReference).toBe(`BN/${YEAR}/001`);
    const versions = await m.prisma.numberingSchemeVersion.findMany({ where: { sequenceId: sequence.id } });
    expect(versions.map((row) => [row.versionNumber, row.status])).toEqual([[1, "PUBLISHED"]]);
    expect(await issue(org.id, type.id)).toBe(`BN/${YEAR}/001`);
  });

  it("refuses a format that would repeat another type's references or an imported reference", async () => {
    const { org, actor } = await organisation();
    await m.setup.setupReferenceType(actor, input("BN", own("BN")), {});
    await expect(m.setup.setupReferenceType(actor, input("BN2", own("BN2", { startsWith: "BN" })), {})).rejects.toThrow(
      /same references/,
    );

    // A register imported earlier already holds EC/<year>/049.
    const { typeId } = await m.setup.setupReferenceType(actor, input("EC", own("EC", { year: "NONE" })), {});
    const type = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } });
    const record = await m.prisma.registryRecord.create({
      data: {
        organizationId: org.id,
        referenceTypeId: typeId,
        referenceNumber: `EC2/${YEAR}/049`,
        subject: "Imported",
        issuanceStatus: "IMPORTED",
        adminStatus: "ISSUED",
        createdByUserId: userId,
      },
    });
    await m.prisma.numberIssuance.create({
      data: { organizationId: org.id, sequenceId: type.sequenceId!, reference: `EC2/${YEAR}/049`, status: "IMPORTED", origin: "IMPORTED", registryRecordId: record.id },
    });
    await expect(m.setup.setupReferenceType(actor, input("EC2", own("EC2", {}, BigInt(48))), {})).rejects.toThrow(
      /repeat ones already in the register/,
    );
    await expect(m.setup.setupReferenceType(actor, input("EC2", own("EC2", {}, BigInt(49))), {})).resolves.toMatchObject({
      nextReference: `EC2/${YEAR}/050`,
    });
  });

  it("shares another type's numbering, one counter for both", async () => {
    const { org, actor } = await organisation();
    const a = await m.setup.setupReferenceType(actor, input("SEC", own("SEC")), {});
    const sequenceId = (await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: a.typeId } })).sequenceId!;
    const b = await m.setup.setupReferenceType(actor, input("ADD", { mode: "shared", sequenceId }), {});
    expect(await issue(org.id, a.typeId)).toBe(`SEC/${YEAR}/001`);
    expect(await issue(org.id, b.typeId)).toBe(`SEC/${YEAR}/002`);
    expect(await m.prisma.numberingSequence.count({ where: { organizationId: org.id, kind: "OFFICIAL" } })).toBe(1);
  });

  it("refuses another organisation's numbering, a last number for per-department numbering, and a duplicate code", async () => {
    const one = await organisation();
    const two = await organisation();
    const a = await m.setup.setupReferenceType(one.actor, input("BN", own("BN")), {});
    const sequenceId = (await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: a.typeId } })).sequenceId!;
    await expect(m.setup.setupReferenceType(two.actor, input("BN", { mode: "shared", sequenceId }), {})).rejects.toThrow(/not found|couldn't find/);
    await expect(
      m.setup.setupReferenceType(two.actor, input("HR", own("HR", { splitBy: "DEPARTMENT" }, BigInt(5))), {}),
    ).rejects.toThrow(/kept separately/i);
    await expect(m.setup.setupReferenceType(one.actor, input("BN", own("BN")), {})).rejects.toThrow(/already uses the short code/);
  });

  it("assigns a type to named people: only they (and administrators) can issue it", async () => {
    const { org, actor } = await organisation();
    const person = await m.prisma.user.create({
      data: { organizationId: org.id, email: `assignee-${randomUUID()}@example.test`, firstName: "Cara", lastName: "Assignee" },
    });
    const other = await m.prisma.user.create({
      data: { organizationId: org.id, email: `other-${randomUUID()}@example.test`, firstName: "Dan", lastName: "Other" },
    });
    const { typeId } = await m.setup.setupReferenceType(actor, input("PA", own("PA"), { issuingUserIds: [person.id, person.id] }), {});
    const saved = await m.prisma.registryReferenceType.findUniqueOrThrow({ where: { id: typeId } });
    expect(saved.issuingUserIds).toEqual([person.id]);

    const plain = (userId: string) => ({ ...viewer(org.id), userId, canManage: false });
    const ask = (who: ReturnType<typeof plain>) =>
      m.service.generateReference(
        who,
        {
          referenceTypeId: typeId,
          subject: "Assigned check",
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
    expect((await ask(plain(person.id))).status).toBe("issued");
    expect((await ask(plain(other.id))).status).toBe("error");
    expect(await issue(org.id, typeId)).toMatch(/^PA/);

    // Someone from another organisation cannot be assigned.
    const elsewhere = await organisation();
    const stranger = await m.prisma.user.create({
      data: { organizationId: elsewhere.org.id, email: `stranger-${randomUUID()}@example.test`, firstName: "Eve", lastName: "Elsewhere" },
    });
    await expect(
      m.setup.setupReferenceType(actor, input("PB", own("PB"), { issuingUserIds: [stranger.id] }), {}),
    ).rejects.toThrow(/one of the people you chose/);
  });
});
