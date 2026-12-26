/**
 * Records & Governance R2 database tests: links between references and
 * other records, link permissions, generate-and-link, project numbering,
 * link-aware removal, and the optional payroll approval check.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R2 (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    links: typeof import("@/src/modules/registry/services/registry-links");
    payroll: typeof import("@/src/modules/registry/services/registry-payroll-check");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
  };
  let m: Modules;
  let userA: string;
  let userB: string;
  const TZ = "America/Port_of_Spain";
  const JUNE = new Date("2026-06-15T15:00:00Z");
  const ALL_TARGETS = { EMPLOYEE: true, CONTRACT: true, ASSET: true, PAY_RUN: true, PAYROLL_RECURRING_ITEM: true };

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      service: await import("@/src/modules/registry/services/registry-service"),
      life: await import("@/src/modules/registry/services/registry-lifecycle-service"),
      links: await import("@/src/modules/registry/services/registry-links"),
      payroll: await import("@/src/modules/registry/services/registry-payroll-check"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
    };
    const code = randomUUID().slice(0, 8);
    const org = await m.prisma.organization.create({ data: { code, name: `Registry people ${code}` } });
    const person = (firstName: string) => m.prisma.user.create({ data: { organizationId: org.id, email: `${firstName}-${code}@example.test`, firstName, lastName: "Tester" } });
    userA = (await person("ada")).id;
    userB = (await person("bo")).id;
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
    return { org, dept };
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
      subject: "Salary advance approval",
      description: "R2 link test.",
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

  async function employee(organizationId: string, firstName: string) {
    return m.prisma.employee.create({
      data: {
        organizationId,
        employeeNumber: `E${randomUUID().slice(0, 6)}`,
        firstName,
        lastName: "Tester",
        employmentType: "PERMANENT",
        hireDate: new Date("2024-01-01T00:00:00Z"),
      },
    });
  }

  it("links a reference to an employee, lists it both ways, and keeps the removal in history", async () => {
    const { org } = await organisation("Links");
    const type = await sequence(org.id, "LNK", { pattern: "BN/{YYYY}/{SEQ}" }, "BN");
    const v = viewer(org.id);
    const person = await employee(org.id, "Alana");
    const { recordId } = await issue(v, type.id);

    const { linkId, target } = await m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: person.id, relation: "AUTHORISES" }, {});
    expect(target.label).toBe("Alana Tester");
    await expect(m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: person.id }, {})).rejects.toThrow("already linked");

    const onRecord = await m.links.listRecordLinks(v, recordId);
    expect(onRecord).toHaveLength(1);
    expect(onRecord[0]!.relationLabel).toBe("Authorises");
    const onEmployee = await m.links.listTargetReferences(v, [{ type: "EMPLOYEE", id: person.id }]);
    expect(onEmployee.map((row) => row.recordId)).toEqual([recordId]);

    await expect(m.links.removeLink(v, linkId, "no", {})).rejects.toThrow("reason");
    await m.links.removeLink(v, linkId, "Linked to the wrong person", {});
    expect(await m.links.listRecordLinks(v, recordId)).toHaveLength(0);
    const kept = await m.prisma.registryLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(kept.removedAt).not.toBeNull();
    expect(kept.removeReason).toBe("Linked to the wrong person");
    const kinds = (await m.prisma.registryRecordActivity.findMany({ where: { recordId }, select: { kind: true } })).map((row) => row.kind);
    expect(kinds).toEqual(expect.arrayContaining(["LINK_ADDED", "LINK_REMOVED"]));

    // Linking again after a removal works (the unique index covers live links only).
    await m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: person.id }, {});
  });

  it("needs the module permission for the target and refuses targets from another organisation", async () => {
    const { org } = await organisation("Perm");
    const other = await organisation("Other");
    const type = await sequence(org.id, "PRM", { pattern: "PM/{SEQ}", resetPolicy: "CONTINUOUS" }, "PM");
    const v = viewer(org.id);
    const { recordId } = await issue(v, type.id);
    const person = await employee(org.id, "Brian");
    const stranger = await employee(other.org.id, "Carla");

    const noPeople = viewer(org.id, { linkTargets: { ...ALL_TARGETS, EMPLOYEE: false } });
    await expect(m.links.addLink(noPeople, { recordId, targetType: "EMPLOYEE", targetId: person.id }, {})).rejects.toThrow("do not have access");
    await expect(m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: stranger.id }, {})).rejects.toThrow(/couldn't find/);

    // Without the permission, the link shows without the person's name.
    await m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: person.id }, {});
    const hidden = await m.links.listRecordLinks(noPeople, recordId);
    expect(hidden[0]!.target).toBeNull();
    expect(await m.links.searchLinkTargets(noPeople, "EMPLOYEE", "Brian")).toEqual([]);
    expect((await m.links.searchLinkTargets(v, "EMPLOYEE", "Brian")).map((row) => row.id)).toEqual([person.id]);

    // A viewer who can only edit their own references cannot link someone else's.
    const narrow = viewer(org.id, { userId: userB, canEdit: false, canManage: false, canViewAll: true });
    await expect(m.links.addLink(narrow, { recordId, targetType: "DEPARTMENT", targetId: (await m.prisma.department.findFirstOrThrow({ where: { organizationId: org.id } })).id }, {})).rejects.toThrow(
      "don't have access to change the links",
    );
  });

  it("links references to each other, shown on both, and never to itself", async () => {
    const { org } = await organisation("Pair");
    const type = await sequence(org.id, "PAR", { pattern: "MN/{SEQ}", resetPolicy: "CONTINUOUS" }, "MN");
    const v = viewer(org.id);
    const memo = await issue(v, type.id);
    const reply = await issue(v, type.id);
    await expect(m.links.addLink(v, { recordId: memo.recordId, targetType: "REGISTRY_RECORD", targetId: memo.recordId }, {})).rejects.toThrow("itself");
    await m.links.addLink(v, { recordId: reply.recordId, targetType: "REGISTRY_RECORD", targetId: memo.recordId, relation: "RESPONDS_TO" }, {});
    const onMemo = await m.links.listRecordLinks(v, memo.recordId);
    expect(onMemo).toHaveLength(1);
    expect(onMemo[0]!.direction).toBe("in");
    expect(onMemo[0]!.relationLabel).toBe("Answered by");
    expect(onMemo[0]!.target?.label).toBe(reply.reference);
  });

  it("generate-and-link is one transaction: a refused link issues no number", async () => {
    const { org } = await organisation("GenLink");
    const type = await sequence(org.id, "GEN", { pattern: "GL/{SEQ}", resetPolicy: "CONTINUOUS" }, "GL");
    const v = viewer(org.id);
    const person = await employee(org.id, "Dana");

    const linked = await issue(v, type.id, { link: { targetType: "EMPLOYEE", targetId: person.id } });
    expect(linked.reference).toBe("GL/001");
    expect((await m.links.listTargetReferences(v, [{ type: "EMPLOYEE", id: person.id }])).map((row) => row.reference)).toEqual(["GL/001"]);

    const refused = await m.service.generateReference(v, input(type.id, { link: { targetType: "EMPLOYEE", targetId: randomUUID() } }), {}, JUNE);
    expect(refused.status).toBe("error");
    const next = await issue(v, type.id);
    expect(next.reference).toBe("GL/002");
  });

  it("numbers each project separately with {PROJECT}", async () => {
    const { org } = await organisation("Project");
    const type = await sequence(org.id, "PRJ", { pattern: "PJ/{PROJECT}/{SEQ}", scope: "PROJECT", resetPolicy: "CONTINUOUS" }, "PJ");
    const v = viewer(org.id);
    expect((await issue(v, type.id, { projectCode: "ALPHA" })).reference).toBe("PJ/ALPHA/001");
    expect((await issue(v, type.id, { projectCode: "ALPHA" })).reference).toBe("PJ/ALPHA/002");
    expect((await issue(v, type.id, { projectCode: "BETA-2" })).reference).toBe("PJ/BETA-2/001");
    const missing = await m.service.generateReference(v, input(type.id), {}, JUNE);
    expect(missing.status).not.toBe("issued");
    const stored = await m.prisma.registryRecord.findFirstOrThrow({ where: { organizationId: org.id, referenceNumber: "PJ/BETA-2/001" } });
    expect(stored.projectCode).toBe("BETA-2");
  });

  it("blocks permanent removal while links exist, and keeps links of a record under legal hold", async () => {
    const { org } = await organisation("Remove");
    const type = await sequence(org.id, "REM", { pattern: "RM/{SEQ}", resetPolicy: "CONTINUOUS" }, "RM");
    const v = viewer(org.id);
    const { recordId } = await issue(v, type.id);
    const person = await employee(org.id, "Errol");
    const { linkId } = await m.links.addLink(v, { recordId, targetType: "EMPLOYEE", targetId: person.id }, {});
    expect((await m.life.permanentRemovalBlockers(m.prisma, org.id, recordId)).join(" ")).toContain("linked to 1 other record");
    await m.life.setLegalHold(v, recordId, true, "Audit query on the file", {});
    await expect(m.links.removeLink(v, linkId, "Clearing it up", {})).rejects.toThrow("legal hold");
    await m.life.setLegalHold(v, recordId, false, "Audit query closed", {});
    await m.links.removeLink(v, linkId, "Clearing it up", {});
    expect((await m.life.permanentRemovalBlockers(m.prisma, org.id, recordId)).join(" ")).not.toContain("linked");
  });

  it("payroll check: flagged pay items need an approved, live reference on the item or the run", async () => {
    const { org } = await organisation("Payroll");
    const type = await sequence(org.id, "PAY", { pattern: "AP/{SEQ}", resetPolicy: "CONTINUOUS" }, "AP");
    const v = viewer(org.id);
    const person = await employee(org.id, "Farah");
    const other = await employee(org.id, "Gavin");
    const definition = await m.prisma.payrollComponentDefinition.create({
      data: { organizationId: org.id, code: `ADV${randomUUID().slice(0, 4)}`, name: "Salary advance", kind: "DEDUCTION", category: "LOAN" },
    });
    const itemFor = (employeeId: string) =>
      m.prisma.employeePayrollRecurringItem.create({
        data: { organizationId: org.id, employeeId, definitionId: definition.id, amount: "500.00", startDate: new Date("2026-01-01T00:00:00Z") },
      });
    const item = await itemFor(person.id);
    await itemFor(other.id);
    const payRunId = randomUUID();
    const check = () =>
      m.payroll.findRegistryApprovalGaps(m.prisma, {
        organizationId: org.id,
        payRunId,
        employeeIds: [person.id, other.id],
        periodStart: new Date("2026-06-01T00:00:00Z"),
        periodEnd: new Date("2026-06-30T00:00:00Z"),
      });

    // Not flagged (the default): nothing to check.
    expect(await check()).toEqual([]);

    await m.prisma.payrollComponentDefinition.update({ where: { id: definition.id }, data: { requiresRegistryApproval: true } });
    expect((await check()).map((gap) => gap.employeeName).sort()).toEqual(["Farah Tester", "Gavin Tester"]);

    // A reference linked to the item that is not yet approved does not count.
    const { recordId } = await issue(v, type.id);
    await m.links.addLink(v, { recordId, targetType: "PAYROLL_RECURRING_ITEM", targetId: item.id }, {});
    expect(await check()).toHaveLength(2);
    await m.prisma.registryRecord.update({ where: { id: recordId }, data: { approvalStatus: "APPROVED" } });
    expect((await check()).map((gap) => gap.employeeName)).toEqual(["Gavin Tester"]);

    // A cancelled reference stops counting.
    await m.prisma.registryRecord.update({ where: { id: recordId }, data: { issuanceStatus: "CANCELLED" } });
    expect(await check()).toHaveLength(2);

    // An approved reference on the run itself covers everyone.
    const runWide = await issue(v, type.id);
    await m.prisma.registryRecord.update({ where: { id: runWide.recordId }, data: { approvalStatus: "APPROVED_WITH_CONDITIONS" } });
    await m.prisma.registryLink.create({
      data: { organizationId: org.id, recordId: runWide.recordId, targetType: "PAY_RUN", targetId: payRunId, createdByUserId: userA },
    });
    expect(await check()).toEqual([]);
    expect(m.payroll.describeRegistryApprovalGaps([{ employeeId: "x", employeeName: "Farah Tester", componentName: "Salary advance", recurringItemId: "y" }])).toContain(
      "Farah Tester (Salary advance)",
    );
  });

  it("does not list references the viewer may not see on a module card", async () => {
    const { org, dept } = await organisation("Visibility");
    const type = await sequence(org.id, "VIS", { pattern: "CF/{SEQ}", resetPolicy: "CONTINUOUS" }, "CF");
    const v = viewer(org.id);
    const person = await employee(org.id, "Hana");
    await issue(v, type.id, { confidentiality: "CONFIDENTIAL", link: { targetType: "EMPLOYEE", targetId: person.id } });
    const plain = viewer(org.id, { userId: userB, canViewAll: false, canViewDepartment: true, departmentId: dept.id, canViewConfidential: false });
    expect(await m.links.listTargetReferences(plain, [{ type: "EMPLOYEE", id: person.id }])).toEqual([]);
    expect(await m.links.listTargetReferences(v, [{ type: "EMPLOYEE", id: person.id }])).toHaveLength(1);
  });
});
