/**
 * Records & Governance R4c database tests: record kinds (correspondence,
 * meetings, decisions), replies, the action tracker, reminders and reports.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R4c (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    gov: typeof import("@/src/modules/registry/services/registry-governance");
    notes: typeof import("@/src/modules/registry/services/registry-notifications");
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    finance: typeof import("@/src/modules/registry/services/registry-finance");
    templates: typeof import("@/src/modules/registry/services/registry-templates");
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
      finance: await import("@/src/modules/registry/services/registry-finance"),
      templates: await import("@/src/modules/registry/services/registry-templates"),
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

  async function requisition(organizationId: string, recordId: string, status: string, total: string) {
    await m.prisma.registryRequisition.create({ data: { recordId, organizationId, status, totalAmount: total, currency: "TTD", requesterUserId: userA } });
  }
  async function authorises(organizationId: string, from: string, to: string) {
    await m.prisma.registryLink.create({ data: { organizationId, recordId: from, targetType: "REGISTRY_RECORD", targetId: to, relation: "AUTHORISES" } });
  }
  async function policy(organizationId: string, ceiling: "WARN" | "BLOCK") {
    await m.prisma.domainSetting.updateMany({ where: { organizationId, settingCode: "registry.settings" }, data: { value: { enabled: true, ceiling } } });
  }

  it("tracks an approved amount against requisitions and spending without counting anything twice", async () => {
    const { org } = await organisation("Funds");
    const v = viewer(org.id);
    const decisions = await kindType(org.id, "FD", "GENERAL");
    const reqs = await kindType(org.id, "FR", "REQUISITION");
    const authority = await issue(v, decisions.id);
    await m.prisma.registryRecord.update({ where: { id: authority.recordId }, data: { approvedAmount: "10000.00", currency: "TTD" } });
    const approved = await issue(v, reqs.id);
    const waiting = await issue(v, reqs.id);
    await requisition(org.id, approved.recordId, "APPROVED", "6000.00");
    await requisition(org.id, waiting.recordId, "SUBMITTED", "5000.00");
    await authorises(org.id, authority.recordId, approved.recordId);
    await authorises(org.id, authority.recordId, waiting.recordId);

    const day = "2026-06-20";
    await m.finance.addExpenditure(v, authority.recordId, { amount: "2000", spentOn: day, description: "First delivery", paymentReference: "PV/1", reconciled: true, requisitionRecordId: approved.recordId }, {});
    await m.finance.addExpenditure(v, authority.recordId, { amount: "1000", spentOn: day, description: "Fees", paymentReference: null, reconciled: false, requisitionRecordId: null }, {});
    const funds = (await m.finance.getFunds(m.prisma, org.id, authority.recordId))!;
    expect(funds).toMatchObject({ approved: "10000.00", spent: "3000.00", spentReconciled: "2000.00", spentRecorded: "1000.00", committed: "4000.00", pending: "5000.00", available: "3000.00" });

    // Approving the waiting requisition would take it 2000 over.
    expect((await m.finance.ceilingBreaches(m.prisma, org.id, waiting.recordId))[0]).toMatch(/exceeded by TTD 2000\.00/);
    // Spending inside an approved requisition's commitment does not reduce what is available.
    expect(await m.finance.addExpenditure(v, authority.recordId, { amount: "4000", spentOn: day, description: "Rest of the delivery", paymentReference: null, reconciled: false, requisitionRecordId: approved.recordId }, {})).toEqual([]);
    expect((await m.finance.getFunds(m.prisma, org.id, authority.recordId))!.available).toBe("3000.00");

    // Past the ceiling: a warning by default, refused when the organisation says so.
    const warned = await m.finance.addExpenditure(v, authority.recordId, { amount: "3500", spentOn: day, description: "Extra", paymentReference: null, reconciled: false, requisitionRecordId: null }, {});
    expect(warned[0]).toMatch(/over its approved amount by TTD 500\.00/);
    await policy(org.id, "BLOCK");
    await expect(
      m.finance.addExpenditure(v, authority.recordId, { amount: "1", spentOn: day, description: "More", paymentReference: null, reconciled: false, requisitionRecordId: null }, {}),
    ).rejects.toThrow(/over its approved amount/);
    await expect(
      m.finance.addExpenditure(v, authority.recordId, { amount: "1", spentOn: day, description: "Reconciled?", paymentReference: null, reconciled: true, requisitionRecordId: null }, {}),
    ).rejects.toThrow(/payment or voucher reference/);
    await expect(
      m.finance.addExpenditure(v, authority.recordId, { amount: "1", spentOn: day, description: "Wrong", paymentReference: null, reconciled: false, requisitionRecordId: authority.recordId }, {}),
    ).rejects.toThrow(/not authorised by this reference/);

    // Removing an entry takes it out of the totals, and recorded spending blocks permanent removal.
    const entry = (await m.finance.getFunds(m.prisma, org.id, authority.recordId))!.expenditures.find((row) => row.description === "Extra")!;
    await m.finance.removeExpenditure(v, authority.recordId, entry.id, "Entered twice", {});
    expect((await m.finance.getFunds(m.prisma, org.id, authority.recordId))!.available).toBe("3000.00");
    const life = await import("@/src/modules/registry/services/registry-lifecycle-service");
    expect((await life.permanentRemovalBlockers(m.prisma, org.id, authority.recordId)).join(" ")).toMatch(/Spending has been recorded/);
  });

  it("fills a document template from the reference, and hides authorities the viewer cannot see", async () => {
    const { org, staff } = await organisation("Docs");
    const v = viewer(org.id);
    const type = await kindType(org.id, "DM", "GENERAL");
    const memo = await issue(v, type.id, { responsibleOfficer: "J. Smith" });
    const open = await issue(v, type.id);
    const secret = await issue(v, type.id, { confidentiality: "RESTRICTED" });
    // Someone else's restricted reference (people always see their own).
    await m.prisma.registryRecord.update({ where: { id: secret.recordId }, data: { createdByUserId: staff } });
    await authorises(org.id, open.recordId, memo.recordId);
    await authorises(org.id, secret.recordId, memo.recordId);
    await m.prisma.registryRecord.update({ where: { id: memo.recordId }, data: { approvedAmount: "1250.5" } });

    const id = await m.templates.saveTemplate(v, { id: null, name: "Memo", referenceTypeId: type.id, body: "{{reference}} {{approved_amount}} {{authorised_by}} {{signatory}}", requiredFields: ["reference", "funding_source"], isActive: true }, {});
    await expect(m.templates.saveTemplate(v, { id: null, name: "Bad", referenceTypeId: null, body: "{{nope}}", requiredFields: [], isActive: true }, {})).rejects.toThrow(/Unknown placeholder/);
    await expect(m.templates.saveTemplate(viewer(org.id, { canManage: false }), { id: null, name: "X", referenceTypeId: null, body: "x", requiredFields: [], isActive: true }, {})).rejects.toThrow(/Only Registry managers/);
    expect((await m.templates.templatesFor(org.id, type.id)).map((row) => row.id)).toEqual([id]);

    const limited = viewer(org.id, { canViewConfidential: false });
    const data = (await m.templates.templateValues(limited, memo.recordId))!;
    expect(data.values.reference).toBe(memo.reference);
    expect(data.values.approved_amount).toMatch(/1,250\.50$/);
    expect(data.values.authorised_by).toBe(open.reference);
    expect(data.values.signatory).toBe("J. Smith");
    expect(await m.templates.templateValues(limited, secret.recordId)).toBeNull();
  });
});
