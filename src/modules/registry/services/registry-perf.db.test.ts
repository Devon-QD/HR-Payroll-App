/**
 * Records & Governance performance check: 100,000 references in one
 * organisation, then the register, search, duplicate check, record page,
 * export and issuing a new number are timed.
 *
 * Runs only with REGISTRY_PERF=1 and REGISTRY_TEST_DATABASE_URL pointing at a
 * THROW-AWAY database (never staging or production). Takes about a minute.
 */
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

const url = process.env.REGISTRY_TEST_DATABASE_URL;
const ROWS = Number(process.env.REGISTRY_PERF_ROWS ?? 100_000);

describe.skipIf(!url || process.env.REGISTRY_PERF !== "1")(`Registry at ${ROWS} records (database)`, () => {
  type Viewer = import("@/src/modules/registry/data/registry-access").RegistryViewer;
  let m: {
    prisma: typeof import("@/lib/prisma").prisma;
    service: typeof import("@/src/modules/registry/services/registry-service");
    life: typeof import("@/src/modules/registry/services/registry-lifecycle-service");
    admin: typeof import("@/src/modules/numbering/services/numbering-admin-service");
    data: typeof import("@/src/modules/registry/data/get-registry");
    params: typeof import("@/src/modules/registry/lib/register-params");
  };
  let v: Viewer;
  let restricted: Viewer;
  let typeId: string;
  let authorityId: string;
  let sampleId: string;
  const timings: [string, number][] = [];

  async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
    // Warm once (plan cache, connection), then time the second run.
    await run();
    const start = performance.now();
    const result = await run();
    timings.push([label, Math.round(performance.now() - start)]);
    return result;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    m = {
      prisma: (await import("@/lib/prisma")).prisma,
      service: await import("@/src/modules/registry/services/registry-service"),
      life: await import("@/src/modules/registry/services/registry-lifecycle-service"),
      admin: await import("@/src/modules/numbering/services/numbering-admin-service"),
      data: await import("@/src/modules/registry/data/get-registry"),
      params: await import("@/src/modules/registry/lib/register-params"),
    };
    const user = await m.prisma.user.findFirstOrThrow({ orderBy: { createdAt: "asc" }, select: { id: true } });
    const code = `P${randomUUID().slice(0, 8).toUpperCase()}`;
    const org = await m.prisma.organization.create({ data: { code, name: `Perf ${code}` } });
    const depts = await Promise.all(
      ["HR", "FIN", "ICT", "LEG", "PRC"].map((dc) => m.prisma.department.create({ data: { organizationId: org.id, name: dc, code: dc } })),
    );
    const base = {
      organizationId: org.id,
      departmentId: null,
      timeZone: "America/Port_of_Spain",
      settings: { enabled: true, displayName: "Registry", off: [], ceiling: "WARN" as const },
    };
    const all = {
      canGenerate: true, canViewDepartment: false, canViewAll: true, canViewConfidential: true, canEdit: true, canCancel: true,
      canExport: true, canManage: true, canManageNumbering: true, canRegister: true, canReserve: true, canCorrect: true,
      canDelete: true, canRestore: true, canLegalHold: true, canImport: true, canViewAudit: true,
    };
    v = { ...base, userId: user.id, ...all };
    // A department officer: sees their department and their own, no confidential.
    restricted = { ...v, departmentId: depts[0]!.id, canViewAll: false, canViewDepartment: true, canViewConfidential: false };

    const actor = { userId: user.id, organizationId: org.id, timeZone: v.timeZone };
    const { sequenceId } = await m.admin.createOfficialSequence(
      actor,
      {
        name: "Perf",
        code: "PERF",
        description: null,
        config: {
          pattern: "BN/{YYYY}/{SEQ}", prefix: null, orgCode: null, suffix: null, padding: 6, resetPolicy: "CALENDAR_YEAR",
          fyStartMonth: 10, fyStartDay: 1, fyFormat: "YYYY/YYYY", scope: "ORGANISATION", startValue: 1,
        } as never,
      },
      {},
    );
    await m.prisma.numberingSchemeVersion.updateMany({ where: { sequenceId }, data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    await m.admin.publishDraft(actor, sequenceId, {});
    await m.prisma.numberingSchemeVersion.updateMany({ where: { sequenceId }, data: { effectiveFrom: new Date("2000-01-01T00:00:00Z") } });
    const type = await m.prisma.registryReferenceType.create({
      data: { organizationId: org.id, code: "BN", name: "Board Note", sequenceId, descriptionRequired: false },
    });
    typeId = type.id;
    const authority = await m.prisma.registryDestination.create({
      data: { organizationId: org.id, code: "EXCO", name: "Executive Council", kind: "EXECUTIVE_COUNCIL", normalization: "IGNORE_SEPARATORS" },
    });
    authorityId = authority.id;

    // 100k rows in one statement: a mix of sources, statuses, departments,
    // confidentiality, tags and a few in the recycle bin.
    const deptArray = `ARRAY[${depts.map((d) => `'${d.id}'`).join(",")}]`;
    await m.prisma.$executeRawUnsafe(`
      INSERT INTO core.registry_records (
        id, "organizationId", "referenceTypeId", subject, description, confidentiality, "issuanceStatus",
        "referenceNumber", "normalizedReference", "referenceSource", "namespaceKey", "issuingAuthorityId",
        "departmentId", "approvalStatus", "implementationStatus", tags, "createdByUserId", "createdAt", "updatedAt", "deletedAt"
      )
      SELECT
        'perf_' || g || '_' || substr(md5(random()::text), 1, 6),
        '${org.id}', '${type.id}',
        (ARRAY['Fleet renewal','Staff establishment','Procurement of laptops','Office lease','Training plan','Audit response'])[1 + g % 6] || ' ' || g,
        'Performance fixture ' || g,
        CASE WHEN g % 20 = 0 THEN 'CONFIDENTIAL' ELSE 'NORMAL' END,
        CASE WHEN g % 10 = 0 THEN 'REGISTERED' WHEN g % 50 = 1 THEN 'CANCELLED' ELSE 'ISSUED' END,
        CASE WHEN g % 10 = 0 THEN 'ECM-' || g || '/2026' ELSE 'BN/' || (2020 + g % 7) || '/' || lpad(g::text, 6, '0') END,
        CASE WHEN g % 10 = 0 THEN 'ECM' || g || '2026' ELSE 'BN/' || (2020 + g % 7) || '/' || lpad(g::text, 6, '0') END,
        CASE WHEN g % 10 = 0 THEN 'EXTERNAL' ELSE 'HISTORICAL' END,
        CASE WHEN g % 10 = 0 THEN 'AUTH:${authority.id}' ELSE 'INTERNAL' END,
        CASE WHEN g % 10 = 0 THEN '${authority.id}' ELSE NULL END,
        (${deptArray})[1 + g % 5],
        (ARRAY['NOT_REQUIRED','SUBMITTED','APPROVED','REJECTED','DEFERRED'])[1 + g % 5],
        (ARRAY['NOT_APPLICABLE','IN_PROGRESS','COMPLETED'])[1 + g % 3],
        CASE WHEN g % 7 = 0 THEN ARRAY['fleet','urgent'] ELSE ARRAY[]::text[] END,
        '${user.id}',
        now() - (g || ' minutes')::interval,
        now(),
        CASE WHEN g % 500 = 0 THEN now() ELSE NULL END
      FROM generate_series(1, ${ROWS}) AS g`);
    await m.prisma.$executeRawUnsafe(`ANALYZE core.registry_records`);
    sampleId = (await m.prisma.registryRecord.findFirstOrThrow({ where: { organizationId: org.id, deletedAt: null }, select: { id: true } })).id;
  }, 300_000);

  const filters = (raw: Record<string, string> = {}) => m.params.parseRegisterParams(raw);

  it("keeps everyday register work fast", async () => {
    const page = await timed("register, first page (all)", () => m.data.listRegister(v, filters()));
    expect(page.total).toBeGreaterThan(ROWS * 0.99);
    await timed("register, department officer", () => m.data.listRegister(restricted, filters()));
    await timed("register, search reference fragment", () => m.data.listRegister(v, filters({ query: "004217" })));
    await timed("register, search subject words", () => m.data.listRegister(v, filters({ query: "laptops" })));
    await timed("register, filter type + status + approval", () =>
      m.data.listRegister(v, filters({ type: typeId, approval: "APPROVED" })),
    );
    await timed("register, authority filter", () => m.data.listRegister(v, filters({ authority: authorityId })));
    await timed("register, page 500", () => m.data.listRegister(v, filters({ page: "500" })));
    await timed("recycle bin", () => m.data.listRegister(v, filters({ view: "bin" })));
    await timed("live search box", () => m.data.searchReferencesLive(v, "BN/2024/00"));
    const dup = await timed("duplicate check (external)", () => m.life.checkDuplicate(m.prisma, v, "ecm 4210 2026", authorityId));
    expect(dup.status).toBe("taken");
    await timed("duplicate check (internal, none)", () => m.life.checkDuplicate(m.prisma, v, "BN/2031/999999", null));
    await timed("record page", () => m.data.getRegistryRecord(v, sampleId));
    const issued = await timed("issue a new number (skips taken ones)", () =>
      m.service.generateReference(
        v,
        {
          referenceTypeId: typeId, subject: "Perf issue", description: "", departmentId: null, destinationId: null,
          categoryId: null, responsibleOfficer: null, recordDate: null, confidentiality: "NORMAL", idempotencyKey: randomUUID().replaceAll("-", ""),
        } as never,
        {},
      ),
    );
    expect(issued.status).toBe("issued");
    const rows = await timed("export 10,000 rows", () => m.data.exportRegister(v, filters()));
    expect(rows.length).toBe(10000);

    console.table(Object.fromEntries(timings.map(([label, ms]) => [label, { ms }])));
    for (const [label, ms] of timings) {
      expect(ms, label).toBeLessThan(label.startsWith("export") ? 5000 : 1500);
    }
  }, 300_000);
});
