/**
 * Records & Governance R3b database tests: requisitions with lines and their
 * approval route from Settings → Approval policies.
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R3b (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    req: typeof import("@/src/modules/registry/services/registry-requisitions");
    policy: typeof import("@/src/modules/approvals/services/policy-versions");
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
      req: await import("@/src/modules/registry/services/registry-requisitions"),
      policy: await import("@/src/modules/approvals/services/policy-versions"),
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
    const person = async (first: string) =>
      (await m.prisma.user.create({ data: { organizationId: org.id, email: `${first}.${code}@example.test`.toLowerCase(), firstName: first, lastName: "Tester" } })).id;
    return { org, dept, code, person, staff: await person("Alex"), other: await person("Sam") };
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
      subject: "Laptops for the Registry",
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

  async function kindType(organizationId: string, code: string) {
    const type = await sequence(organizationId, `${code}SEQ`, { pattern: `${code}/{YYYY}/{SEQ}` }, code);
    return m.prisma.registryReferenceType.update({ where: { id: type.id }, data: { recordKind: "REQUISITION" } });
  }

  /** A permission held by the given users through a new role. */
  async function grant(organizationId: string, code: string, userIds: string[]) {
    const permission = await m.prisma.permission.create({ data: { code, name: code, moduleKey: "registry" } });
    const role = await m.prisma.role.create({ data: { organizationId, code: `R-${code}`, name: `Role ${code}` } });
    await m.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    for (const userId of userIds) await m.prisma.userRole.create({ data: { userId, roleId: role.id, effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
  }

  async function route(organizationId: string, steps: unknown[]) {
    await m.prisma.domainSetting.create({
      data: {
        organizationId,
        settingCode: m.policy.REQUISITION_WORKFLOW_SETTING_CODE,
        moduleKey: "registry",
        name: "Requisition approval",
        description: "Test route",
        dataType: "JSON",
        value: { steps } as never,
        status: "ACTIVE",
      },
    });
  }

  const header = (extra: Record<string, unknown> = {}) => ({
    kind: "REQUISITION" as const,
    requisition: { mode: "DIGITAL" as const, neededBy: null, supplier: "Office Supplies Ltd", budgetCode: "IT-2026", currency: "TTD", totalAmount: null, ...extra },
  });
  const lines = (rows: [string, string, string][]) => m.req.parseLines(JSON.stringify(rows.map(([description, quantity, unitPrice]) => ({ description, quantity, unitPrice, unit: "each" }))));

  it("parses lines and rejects bad ones", () => {
    const ok = lines([["Laptop", "2", "4,500.00"], ["", "", ""]]);
    expect(ok.errors).toEqual({});
    expect(ok.lines).toHaveLength(1);
    expect(m.req.lineAmount(ok.lines[0]!).toFixed(2)).toBe("9000.00");
    expect(lines([["Laptop", "0", "10"]]).errors["line-1"]).toMatch(/quantity/);
    expect(lines([["Laptop", "1", "abc"]]).errors["line-1"]).toMatch(/price/);
    expect(m.req.parseLines("not json").errors.lines).toBeTruthy();
  });

  it("routes through two permission steps: approve, return, resubmit, approve; nobody approves their own", async () => {
    const { org, code, person, staff: requester } = await organisation("Req");
    const finance = await person("Fin");
    const director = await person("Dir");
    await grant(org.id, `rq.fin.${code}`.toLowerCase(), [finance, requester]);
    await grant(org.id, `rq.dir.${code}`.toLowerCase(), [director]);
    await route(org.id, [
      { assigneeKind: "CAPABILITY", capabilityCode: `rq.fin.${code}`.toLowerCase(), label: "Finance" },
      { assigneeKind: "CAPABILITY", capabilityCode: `rq.dir.${code}`.toLowerCase(), label: "Director" },
    ]);
    const type = await kindType(org.id, "RQ");
    const v = viewer(org.id, { userId: requester, canEdit: false, canViewAll: false });
    const issued = await issue(v, type.id, { details: header() });
    const req = await m.prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: issued.recordId } });
    expect(req).toMatchObject({ status: "DRAFT", requesterUserId: requester, supplier: "Office Supplies Ltd" });

    await expect(m.req.submitRequisition(v, issued.recordId, {})).rejects.toThrow(/at least one line/);
    const total = await m.req.saveRequisitionLines(v, issued.recordId, lines([["Laptop", "2", "4500"], ["Bag", "2", "150.50"]]).lines, {});
    expect(total.toFixed(2)).toBe("9301.00");
    await m.req.submitRequisition(v, issued.recordId, {});

    const actor = (userId: string) => ({ userId, organizationId: org.id });
    // The requester holds the Finance permission but cannot approve their own.
    await expect(m.req.decideRequisition(actor(requester), issued.recordId, "APPROVE", "", {})).rejects.toThrow(/own/);
    await expect(m.req.decideRequisition(actor(director), issued.recordId, "APPROVE", "", {})).rejects.toThrow(/not yours/);
    expect((await m.req.listApprovalsFor(actor(finance))).map((r) => r.recordId)).toEqual([issued.recordId]);
    expect(await m.req.listApprovalsFor(actor(requester))).toEqual([]);
    expect(await m.req.decideRequisition(actor(finance), issued.recordId, "APPROVE", "", {})).toBe("SUBMITTED");
    expect((await m.req.listApprovalsFor(actor(director))).map((r) => r.stepLabel)).toEqual(["Director"]);
    // The approver sees it without any Registry role.
    const seen = await m.req.getRequisition(actor(director), issued.recordId, null);
    expect(seen).toMatchObject({ canDecide: true, canChange: false, total: "9301.00" });
    expect(await m.req.getRequisition(actor(await person("Nobody")), issued.recordId, null)).toBeNull();

    await expect(m.req.decideRequisition(actor(director), issued.recordId, "RETURN", "", {})).rejects.toThrow(/what needs changing/);
    expect(await m.req.decideRequisition(actor(director), issued.recordId, "RETURN", "Get a second quote", {})).toBe("RETURNED");
    await m.req.saveRequisitionLines(v, issued.recordId, lines([["Laptop", "2", "4200"]]).lines, {});
    await m.req.submitRequisition(v, issued.recordId, {});
    await m.req.decideRequisition(actor(finance), issued.recordId, "APPROVE", "", {});
    expect(await m.req.decideRequisition(actor(director), issued.recordId, "APPROVE", "Within budget", {})).toBe("APPROVED");

    const done = await m.prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: issued.recordId } });
    expect(done).toMatchObject({ status: "APPROVED", round: 2 });
    expect(done.totalAmount.toFixed(2)).toBe("8400.00");
    const steps = await m.prisma.registryApprovalStep.findMany({ where: { recordId: issued.recordId }, orderBy: [{ round: "asc" }, { sequence: "asc" }] });
    expect(steps.map((s) => `${s.round}.${s.sequence}:${s.status}`)).toEqual(["1.1:APPROVED", "1.2:RETURNED", "2.1:APPROVED", "2.2:APPROVED"]);
    await expect(m.req.saveRequisitionLines(v, issued.recordId, lines([["More", "1", "1"]]).lines, {})).rejects.toThrow(/draft or returned/);
    const notices = await m.prisma.notification.count({ where: { relatedType: "RegistryRequisition", relatedId: issued.recordId } });
    expect(notices).toBeGreaterThanOrEqual(5);
    const activity = await m.prisma.registryRecordActivity.findMany({ where: { recordId: issued.recordId }, select: { kind: true } });
    expect(activity.map((a) => a.kind)).toEqual(expect.arrayContaining(["REQUISITION_SAVED", "REQUISITION_SUBMITTED", "REQUISITION_APPROVED", "REQUISITION_RETURNED"]));
  });

  it("reject ends it; a supervisor step with no reporting line falls back to Registry managers; number-only is not routed", async () => {
    const { org, code, person, staff: requester } = await organisation("Rej");
    const manager = await person("Mgr");
    await grant(org.id, `registry.manage`, [manager]).catch(async () => {
      // registry.manage already exists globally: give it through a new role.
      const permission = await m.prisma.permission.findUniqueOrThrow({ where: { code: "registry.manage" } });
      const role = await m.prisma.role.create({ data: { organizationId: org.id, code: `RM-${code}`, name: "Registry managers" } });
      await m.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
      await m.prisma.userRole.create({ data: { userId: manager, roleId: role.id, effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    });
    const type = await kindType(org.id, "RJ");
    const v = viewer(org.id, { userId: requester, canEdit: false, canViewAll: false });
    const issued = await issue(v, type.id, { details: header() });
    await m.req.saveRequisitionLines(v, issued.recordId, lines([["Chairs", "10", "300"]]).lines, {});
    await m.req.submitRequisition(v, issued.recordId, {});
    const [step] = await m.prisma.registryApprovalStep.findMany({ where: { recordId: issued.recordId } });
    expect(step).toMatchObject({ label: "Supervisor", assigneeUserId: null, capabilityCode: "registry.manage", status: "PENDING" });
    expect(step!.note).toMatch(/reporting line/);
    expect(await m.req.decideRequisition({ userId: manager, organizationId: org.id }, issued.recordId, "REJECT", "Not in this year's budget", {})).toBe("REJECTED");
    await expect(m.req.cancelRequisition(v, issued.recordId, "Changed my mind", {})).rejects.toThrow(/decided/);

    const paper = await issue(v, type.id, { details: header({ mode: "REFERENCE_ONLY", totalAmount: new (await import("@/generated/prisma/client")).Prisma.Decimal("1250.00") }) });
    const row = await m.prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: paper.recordId } });
    expect(row.totalAmount.toFixed(2)).toBe("1250.00");
    await expect(m.req.submitRequisition(v, paper.recordId, {})).rejects.toThrow(/paper/);
    await m.req.cancelRequisition(v, paper.recordId, "Raised in error", {});
    expect((await m.prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: paper.recordId } })).status).toBe("CANCELLED");
  });
});
