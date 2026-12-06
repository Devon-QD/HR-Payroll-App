import { prisma } from "@/lib/prisma";
import {
  SAMPLE_CONTEXT,
  localDateIn,
  periodKeyFor,
  previewScheme,
  schemeConfigFromRow,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import { findEffectiveVersion } from "@/src/modules/numbering/services/numbering-service";

export type SequenceSummary = {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  pattern: string | null;
  resetPolicy: string | null;
  scope: string | null;
  next: string | null;
  hasDraft: boolean;
  scheduled: boolean;
  types: string[];
  issued: number;
};

export async function listOfficialSequences(organizationId: string, timeZone: string): Promise<SequenceSummary[]> {
  const now = new Date();
  const sequences = await prisma.numberingSequence.findMany({
    where: { organizationId, kind: "OFFICIAL", archivedAt: null },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      sequenceCode: true,
      isActive: true,
      referenceTypes: { select: { name: true, code: true }, orderBy: { name: "asc" } },
      schemeVersions: { select: { status: true, effectiveFrom: true } },
      _count: { select: { issuances: true } },
    },
  });
  return Promise.all(
    sequences.map(async (sequence) => {
      const version = await findEffectiveVersion(prisma, sequence.id, now);
      let next: string | null = null;
      if (version) {
        const config = schemeConfigFromRow(version);
        const date = localDateIn(now, timeZone);
        const counter =
          config.scope === "ORGANISATION"
            ? await prisma.numberingCounter.findUnique({
                where: { sequenceId_periodKey_scopeKey: { sequenceId: sequence.id, periodKey: periodKeyFor(date, config), scopeKey: "ORG" } },
                select: { lastValue: true },
              })
            : null;
        next = previewScheme(
          config,
          counter?.lastValue ?? null,
          { date, ...SAMPLE_CONTEXT, typeCode: sequence.referenceTypes[0]?.code ?? SAMPLE_CONTEXT.typeCode },
          1,
        ).next;
      }
      return {
        id: sequence.id,
        name: sequence.name ?? sequence.sequenceCode,
        code: sequence.sequenceCode,
        isActive: sequence.isActive,
        pattern: version?.pattern ?? null,
        resetPolicy: version?.resetPolicy ?? null,
        scope: version?.scope ?? null,
        next,
        hasDraft: sequence.schemeVersions.some((row) => row.status === "DRAFT"),
        scheduled: sequence.schemeVersions.some((row) => row.status === "PUBLISHED" && row.effectiveFrom > now),
        types: sequence.referenceTypes.map((type) => type.name),
        issued: sequence._count.issuances,
      };
    }),
  );
}

export async function getSequenceDetail(organizationId: string, sequenceId: string, timeZone: string) {
  const now = new Date();
  const sequence = await prisma.numberingSequence.findFirst({
    where: { id: sequenceId, organizationId, kind: "OFFICIAL" },
    include: {
      schemeVersions: { orderBy: { versionNumber: "desc" } },
      referenceTypes: { select: { id: true, name: true, code: true, isActive: true }, orderBy: { name: "asc" } },
    },
  });
  if (!sequence) return null;
  const effective = await findEffectiveVersion(prisma, sequence.id, now);
  const draft = sequence.schemeVersions.find((version) => version.status === "DRAFT") ?? null;
  const date = localDateIn(now, timeZone);
  const config: SchemeConfig | null = effective ? schemeConfigFromRow(effective) : null;
  const periodKey = config ? periodKeyFor(date, config) : null;

  const [counters, departments, issuances, history, issuedCount] = await Promise.all([
    periodKey ? prisma.numberingCounter.findMany({ where: { sequenceId, periodKey } }) : [],
    prisma.department.findMany({ where: { organizationId, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.numberIssuance.findMany({
      where: { sequenceId },
      orderBy: { issuedAt: "desc" },
      take: 25,
      select: {
        id: true,
        reference: true,
        status: true,
        origin: true,
        issuedAt: true,
        periodKey: true,
        registryRecordId: true,
        schemeVersion: { select: { versionNumber: true } },
      },
    }),
    prisma.auditEvent.findMany({
      where: { organizationId, entityType: "NumberingSequence", entityId: sequenceId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, action: true, description: true, createdAt: true, user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.numberIssuance.count({ where: { sequenceId } }),
  ]);

  const typeCode = sequence.referenceTypes[0]?.code ?? SAMPLE_CONTEXT.typeCode!;
  const counterFor = (scopeKey: string) => counters.find((counter) => counter.scopeKey === scopeKey)?.lastValue ?? null;
  const scopes = config
    ? config.scope === "DEPARTMENT"
      ? departments.map((department) => ({
          key: `DEPT:${department.id}`,
          label: department.code ? `${department.name} (${department.code})` : `${department.name} — no code`,
          next:
            previewScheme(config, counterFor(`DEPT:${department.id}`), { date, typeCode, departmentCode: department.code, divisionCode: null }, 1)
              .next ?? "—",
          lastValue: counterFor(`DEPT:${department.id}`)?.toString() ?? null,
        }))
      : [
          {
            key: "ORG",
            label: "Organisation",
            next: previewScheme(config, counterFor("ORG"), { date, typeCode, ...SAMPLE_CONTEXT }, 1).next ?? "—",
            lastValue: counterFor("ORG")?.toString() ?? null,
          },
        ]
    : [];

  return { sequence, effective, draft, config, periodKey, scopes, issuances, history, issuedCount, typeCode };
}
