/**
 * Records & Governance R4d database tests: integration API keys (hashing,
 * scopes, the creator's live permissions, revocation) and the API reads and
 * generation (no confidential records, idempotent, normalised lookup).
 *
 * Skipped unless REGISTRY_TEST_DATABASE_URL points at a THROW-AWAY database
 * with the migrations applied (never staging or production).
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;

describe.skipIf(!url)("Records & Governance R4d (database)", () => {
  type Modules = {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    gov: typeof import("@/src/modules/registry/services/registry-governance");
    notes: typeof import("@/src/modules/registry/services/registry-notifications");
    setup: typeof import("@/src/modules/registry/services/type-setup-service");
    api: typeof import("@/src/modules/registry/services/registry-integration");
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
      api: await import("@/src/modules/registry/services/registry-integration"),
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

  /** The user holds these permissions through a new role in the organisation. */
  async function grant(organizationId: string, userId: string, codes: string[]) {
    const role = await m.prisma.role.create({ data: { organizationId, code: `API-${randomUUID().slice(0, 8)}`, name: "API test role" } });
    for (const code of codes) {
      const permission = await m.prisma.permission.upsert({ where: { code }, update: {}, create: { code, name: code, moduleKey: "registry" } });
      await m.prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
    }
    await m.prisma.userRole.create({ data: { userId, roleId: role.id, effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    return role;
  }

  const bearer = (token: string) => `Bearer ${token}`;
  const ORIGIN = "https://registry.example.test";

  it("keeps only a hash, checks scopes and the creator's current permissions, and stops on revoke", async () => {
    const { org, staff } = await organisation("API keys");
    const manager = viewer(org.id, { userId: staff });
    const role = await grant(org.id, staff, ["registry.view"]);

    await expect(m.api.createApiKey(viewer(org.id, { userId: staff, canManage: false }), "X", ["READ"], {})).rejects.toThrow(/managers/);
    await expect(m.api.createApiKey(manager, "  ", ["READ"], {})).rejects.toThrow(/Name the key/);
    await expect(m.api.createApiKey(manager, "X", ["DELETE"], {})).rejects.toThrow(/Choose what/);

    const { id, token } = await m.api.createApiKey(manager, "EdgeProjects", ["READ", "GENERATE", "BOGUS"], {});
    expect(token).toMatch(/^rgk_[a-f0-9]{12}_[A-Za-z0-9_-]{43}$/);
    const row = await m.prisma.registryApiKey.findUniqueOrThrow({ where: { id } });
    expect(row.scopes).toEqual(["READ", "GENERATE"]);
    expect(row.secretHash).toMatch(/^[a-f0-9]{64}$/);
    // The secret itself may hold underscores.
    expect(row.secretHash).not.toContain(token.slice("rgk_".length + 13));

    // Wrong or malformed keys.
    expect(await m.api.authenticateApiKey(null, "READ")).toEqual({ ok: false, status: 401, error: "invalid_key" });
    expect(await m.api.authenticateApiKey(bearer(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`), "READ")).toMatchObject({ status: 401 });

    const read = await m.api.authenticateApiKey(bearer(token), "READ");
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.caller.viewer).toMatchObject({ userId: staff, canViewAll: true, canGenerate: false, canViewConfidential: false, canManage: false });
    }
    expect((await m.prisma.registryApiKey.findUniqueOrThrow({ where: { id } })).lastUsedAt).not.toBeNull();
    // The key may generate, but its creator may not: refused.
    expect(await m.api.authenticateApiKey(bearer(token), "GENERATE")).toEqual({ ok: false, status: 403, error: "key_owner_lacks_permission" });

    // A read-only key cannot generate even when its creator can.
    await grant(org.id, staff, ["registry.generate"]);
    const readOnly = await m.api.createApiKey(manager, "Reports", ["READ"], {});
    expect(await m.api.authenticateApiKey(bearer(readOnly.token), "GENERATE")).toEqual({ ok: false, status: 403, error: "scope_not_granted" });
    expect((await m.api.authenticateApiKey(bearer(token), "GENERATE")).ok).toBe(true);

    // Losing the permission or the account stops the key.
    await m.prisma.userRole.updateMany({ where: { userId: staff, roleId: role.id }, data: { status: "REVOKED" } });
    expect(await m.api.authenticateApiKey(bearer(token), "READ")).toEqual({ ok: false, status: 403, error: "key_owner_lacks_permission" });
    await m.prisma.userRole.updateMany({ where: { userId: staff, roleId: role.id }, data: { status: "ACTIVE" } });
    await m.prisma.user.update({ where: { id: staff }, data: { isActive: false } });
    expect(await m.api.authenticateApiKey(bearer(token), "READ")).toEqual({ ok: false, status: 403, error: "key_owner_inactive" });
    await m.prisma.user.update({ where: { id: staff }, data: { isActive: true } });

    // The Registry switched off stops every key.
    await m.prisma.domainSetting.updateMany({ where: { organizationId: org.id, settingCode: "registry.settings" }, data: { value: { enabled: false } } });
    expect(await m.api.authenticateApiKey(bearer(token), "READ")).toEqual({ ok: false, status: 403, error: "registry_off" });
    await m.prisma.domainSetting.updateMany({ where: { organizationId: org.id, settingCode: "registry.settings" }, data: { value: { enabled: true } } });

    await m.api.revokeApiKey(manager, id, {});
    await expect(m.api.revokeApiKey(manager, id, {})).rejects.toThrow(/already revoked/);
    expect(await m.api.authenticateApiKey(bearer(token), "READ")).toEqual({ ok: false, status: 401, error: "invalid_key" });
    const keys = await m.api.listApiKeys(org.id);
    expect(keys.map((key) => [key.name, Boolean(key.revokedAt)])).toEqual([
      ["Reports", false],
      ["EdgeProjects", true],
    ]);
    expect(await m.prisma.auditEvent.count({ where: { entityType: "RegistryApiKey", entityId: id } })).toBe(2);
  });

  it("generates idempotently, finds references in any case and spacing, and never shows confidential ones", async () => {
    const { org, dept, staff } = await organisation("API calls");
    await grant(org.id, staff, ["registry.view", "registry.generate"]);
    const { token } = await m.api.createApiKey(viewer(org.id, { userId: staff }), "EdgeProjects", ["READ", "GENERATE"], {});
    const auth = await m.api.authenticateApiKey(bearer(token), "GENERATE");
    if (!auth.ok) throw new Error(JSON.stringify(auth));
    const caller = auth.caller;
    const type = await sequence(org.id, "APISEQ", { pattern: "API/{YYYY}/{SEQ}" }, "API");
    const secret = await sequence(org.id, "SECSEQ", { pattern: "SEC/{YYYY}/{SEQ}" }, "SEC");
    await m.prisma.registryReferenceType.update({ where: { id: secret.id }, data: { defaultConfidentiality: "CONFIDENTIAL" } });

    const body = { type: "api", subject: "Dock survey consultancy", description: "From EdgeProjects", department: "fin", idempotencyKey: "edgeprojects-task-1" };
    const first = await m.api.apiGenerate(caller, ORIGIN, body, {});
    expect(first).toMatchObject({ status: 201, repeated: false, reference: { subject: "Dock survey consultancy", type: { code: "API" }, department: { code: "FIN" } } });
    const number = first.status === 201 ? first.reference!.reference! : "";
    expect(number).toMatch(/^API\/\d{4}\/001$/);
    expect(first.status === 201 && first.reference!.url).toMatch(new RegExp(`^${ORIGIN}/registry/`));
    const again = await m.api.apiGenerate(caller, ORIGIN, body, {});
    expect(again).toMatchObject({ status: 200, repeated: true, reference: { reference: number } });
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id } })).toBe(1);

    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, type: "NOPE", idempotencyKey: "edgeprojects-task-x2" }, {})).toMatchObject({ status: 422, error: "unknown_type" });
    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, type: "SEC", idempotencyKey: "edgeprojects-task-x3" }, {})).toMatchObject({ status: 422, error: "confidential_type" });
    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, department: "Nowhere", idempotencyKey: "edgeprojects-task-x4" }, {})).toMatchObject({ status: 422, error: "unknown_department" });
    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, subject: "", idempotencyKey: "edgeprojects-task-x5" }, {})).toMatchObject({ status: 422, error: "not_generated" });
    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, idempotencyKey: "short" }, {})).toMatchObject({ status: 422, error: "invalid_idempotency_key" });
    expect(await m.api.apiGenerate(caller, ORIGIN, { ...body, idempotencyKey: undefined }, {})).toMatchObject({ status: 422, error: "invalid_idempotency_key" });
    expect(await m.prisma.registryRecord.count({ where: { organizationId: org.id } })).toBe(1);

    // A confidential reference made in the app is invisible to the API.
    const hidden = await issue(viewer(org.id, { userId: staff }), secret.id, { subject: "Hidden matter", confidentiality: "CONFIDENTIAL" });
    const spaced = `  ${number.toLowerCase()} `;
    expect(await m.api.apiGetReference(caller, ORIGIN, spaced)).toMatchObject({ reference: number });
    expect(await m.api.apiGetReference(caller, ORIGIN, hidden.reference)).toBeNull();
    expect(await m.api.apiGetReference(caller, ORIGIN, hidden.recordId)).toBeNull();

    const list = await m.api.apiListReferences(caller, ORIGIN, {});
    expect(list.references.map((row) => row.reference)).toEqual([number]);
    expect((await m.api.apiListReferences(caller, ORIGIN, { query: "dock" })).references).toHaveLength(1);
    expect((await m.api.apiListReferences(caller, ORIGIN, { query: "hidden" })).references).toHaveLength(0);
    expect((await m.api.apiListReferences(caller, ORIGIN, { type: "SEC" })).references).toHaveLength(0);
    await expect(m.api.apiListReferences(caller, ORIGIN, { since: "not a date" })).rejects.toThrow(/since/);

    // Paging.
    await issue(viewer(org.id, { userId: staff }), type.id, { subject: "Second" });
    await issue(viewer(org.id, { userId: staff }), type.id, { subject: "Third" });
    const page1 = await m.api.apiListReferences(caller, ORIGIN, { limit: 2 });
    expect(page1.references).toHaveLength(2);
    const page2 = await m.api.apiListReferences(caller, ORIGIN, { limit: 2, cursor: page1.nextCursor });
    expect(page2.references).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();
    expect(new Set([...page1.references, ...page2.references].map((row) => row.id)).size).toBe(3);

    const types = await m.api.apiListTypes(caller);
    expect(types.map((row) => row.code).sort()).toEqual(["API", "SEC"]);
  });
});
