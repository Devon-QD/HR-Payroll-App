import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { kindOn } from "@/src/modules/registry/lib/registry-rules";
import {
  localDateIn,
  periodKeyFor,
  previewScheme,
  schemeConfigFromRow,
  scopeKeyFor,
  type SchemePreview,
} from "@/src/modules/numbering/lib/numbering-format";
import {
  findEffectiveVersion,
  readCounter,
  resolveCodeContext,
  type FullCodeContext,
} from "@/src/modules/numbering/services/numbering-service";
import { normalizeReference } from "@/src/modules/numbering/lib/reference-normalize";
import {
  canIssueType,
  canOpenRecycleBin,
  canRegisterType,
  recordVisibilityWhere,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";

export const REGISTER_PAGE_SIZE = 25;

/** Whose references: everyone's the viewer may see, their own, or their department's. */
export type RegisterView = "all" | "mine" | "department";
/** Which state: current (not archived, any status), or one of the special lists. */
export type RegisterStatus = "current" | "reserved" | "cancelled" | "archived" | "bin";

export type RegisterFilters = {
  query: string;
  view: RegisterView;
  status: RegisterStatus;
  typeIds: string[];
  departmentIds: string[];
  categoryIds: string[];
  /** Issuing authority or recipient: a reference matches when either is one of these. */
  authorityIds: string[];
  sources: string[];
  approvalStatuses: string[];
  tag: string | null;
  from: string | null;
  to: string | null;
  year: number | null;
  sort: "date" | "reference" | "subject" | "type";
  order: "asc" | "desc";
  page: number;
};

/** Midnight at the start of `day` (YYYY-MM-DD) in `timeZone`, as UTC. */
export function zonedDayStartUtc(day: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(year, month - 1, date);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(guess));
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const asLocal = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"));
  return new Date(guess - (asLocal - guess));
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Search terms match the reference (full or partial), text fields and decision references. */
export function searchWhere(query: string): Prisma.RegistryRecordWhereInput | null {
  const term = query.trim();
  if (!term) return null;
  const contains = { contains: term, mode: "insensitive" as const };
  // Partial references also match their normalised form ("ec 228" finds "EC-228/2026").
  const normalized = normalizeReference(term);
  return {
    OR: [
      { referenceNumber: contains },
      { normalizedReference: { contains: normalized } },
      { tags: { has: term } },
      { issuingAuthority: { name: contains } },
      { subject: contains },
      { description: contains },
      { responsibleOfficer: contains },
      { decisionReference: contains },
      { minuteNumber: contains },
      { agendaItem: contains },
      { budgetReference: contains },
      { referenceType: { name: contains } },
      { department: { name: contains } },
      { destination: { name: contains } },
      { category: { name: contains } },
    ],
  };
}

export function registerWhere(viewer: RegistryViewer, filters: RegisterFilters): Prisma.RegistryRecordWhereInput {
  const bin = filters.status === "bin" && canOpenRecycleBin(viewer);
  const and: Prisma.RegistryRecordWhereInput[] = [recordVisibilityWhere(viewer, { deleted: bin })];
  const search = searchWhere(filters.query);
  if (search) and.push(search);
  if (filters.status === "archived") and.push({ archivedAt: { not: null } });
  else if (!bin) and.push({ archivedAt: null });
  if (filters.status === "reserved") and.push({ issuanceStatus: "RESERVED" });
  if (filters.status === "cancelled") and.push({ issuanceStatus: { in: ["CANCELLED", "VOIDED", "SUPERSEDED", "LAPSED"] } });
  if (filters.view === "mine") and.push({ createdByUserId: viewer.userId });
  if (filters.view === "department") and.push({ departmentId: viewer.departmentId ?? "__none__" });
  if (filters.authorityIds.length > 0) {
    and.push({
      OR: [{ issuingAuthorityId: { in: filters.authorityIds } }, { destinationId: { in: filters.authorityIds } }],
    });
  }
  if (filters.sources.length > 0) and.push({ referenceSource: { in: filters.sources } });
  if (filters.approvalStatuses.length > 0) and.push({ approvalStatus: { in: filters.approvalStatuses } });
  if (filters.tag) and.push({ tags: { has: filters.tag } });
  if (filters.typeIds.length > 0) and.push({ referenceTypeId: { in: filters.typeIds } });
  if (filters.departmentIds.length > 0) and.push({ departmentId: { in: filters.departmentIds } });
  if (filters.categoryIds.length > 0) and.push({ categoryId: { in: filters.categoryIds } });
  const from = filters.year ? `${filters.year}-01-01` : filters.from;
  const to = filters.year ? `${filters.year}-12-31` : filters.to;
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    and.push({ createdAt: { gte: zonedDayStartUtc(from, viewer.timeZone) } });
  }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    and.push({ createdAt: { lt: zonedDayStartUtc(addDays(to, 1), viewer.timeZone) } });
  }
  return { AND: and };
}

const registerSelect = {
  id: true,
  referenceNumber: true,
  subject: true,
  description: true,
  issuanceStatus: true,
  adminStatus: true,
  approvalStatus: true,
  implementationStatus: true,
  referenceSource: true,
  tags: true,
  legalHold: true,
  reservedUntil: true,
  deletedAt: true,
  deleteReason: true,
  confidentiality: true,
  createdAt: true,
  createdByUserId: true,
  responsibleOfficer: true,
  decisionReference: true,
  recordDate: true,
  archivedAt: true,
  referenceType: { select: { id: true, name: true, code: true, trackingMode: true } },
  department: { select: { id: true, name: true, code: true } },
  destination: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  issuingAuthority: { select: { id: true, name: true, code: true } },
  issuance: { select: { origin: true } },
} satisfies Prisma.RegistryRecordSelect;

export type RegisterRow = Prisma.RegistryRecordGetPayload<{ select: typeof registerSelect }> & {
  createdByName: string | null;
};

function orderBy(filters: RegisterFilters): Prisma.RegistryRecordOrderByWithRelationInput[] {
  const direction = filters.order;
  switch (filters.sort) {
    case "reference":
      return [{ referenceNumber: direction }, { createdAt: "desc" }];
    case "subject":
      return [{ subject: direction }, { createdAt: "desc" }];
    case "type":
      return [{ referenceType: { name: direction } }, { createdAt: "desc" }];
    case "date":
    default:
      return [{ createdAt: direction }, { id: direction }];
  }
}

export async function userNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, firstName: true, lastName: true },
  });
  return new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));
}

export async function listRegister(
  viewer: RegistryViewer,
  filters: RegisterFilters,
): Promise<{ rows: RegisterRow[]; total: number; page: number; totalPages: number }> {
  const where = registerWhere(viewer, filters);
  const total = await prisma.registryRecord.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / REGISTER_PAGE_SIZE));
  const page = Math.min(Math.max(1, filters.page), totalPages);
  const rows = await prisma.registryRecord.findMany({
    where,
    select: registerSelect,
    orderBy: orderBy(filters),
    skip: (page - 1) * REGISTER_PAGE_SIZE,
    take: REGISTER_PAGE_SIZE,
  });
  const names = await userNames(rows.map((row) => row.createdByUserId));
  return {
    rows: rows.map((row) => ({ ...row, createdByName: row.createdByUserId ? names.get(row.createdByUserId) ?? null : null })),
    total,
    page,
    totalPages,
  };
}

/** Rows for an export (same filters and visibility, capped). */
export async function exportRegister(viewer: RegistryViewer, filters: RegisterFilters, limit = 10000) {
  const rows = await prisma.registryRecord.findMany({
    where: registerWhere(viewer, filters),
    select: {
      ...registerSelect,
      recordDate: true,
      submittedAt: true,
      decisionDate: true,
      minuteNumber: true,
      outcome: true,
    },
    orderBy: orderBy(filters),
    take: limit,
  });
  const names = await userNames(rows.map((row) => row.createdByUserId));
  return rows.map((row) => ({ ...row, createdByName: row.createdByUserId ? names.get(row.createdByUserId) ?? null : null }));
}

export async function getRegisterLookups(organizationId: string) {
  const [types, departments, destinations, categories, locations, businessUnits] = await Promise.all([
    prisma.registryReferenceType.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        isActive: true,
        sequenceId: true,
        trackingMode: true,
        descriptionRequired: true,
        defaultConfidentiality: true,
        defaultDestinationId: true,
        defaultCategoryId: true,
        issuingDepartmentIds: true, issuingUserIds: true,
        issuerMode: true,
        recordKind: true,
      },
    }),
    prisma.department.findMany({
      where: { organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    }),
    prisma.registryDestination.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, code: true, isActive: true, kind: true, normalization: true },
    }),
    prisma.registryCategory.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, isActive: true },
    }),
    prisma.location.findMany({
      where: { organizationId, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    }),
    prisma.businessUnit.findMany({
      where: { organizationId, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true },
    }),
  ]);
  return { types, departments, destinations, categories, locations, businessUnits };
}

export type GenerateSetup = Awaited<ReturnType<typeof getRegisterLookups>> & {
  issuableTypeIds: string[];
  registrableTypeIds: string[];
  /** Sequences that need a location / branch chosen (scope of the current format). */
  scopeByTypeId: Record<string, string>;
  /** Types whose current format uses {PROJECT} (the form asks for a project code). */
  projectByTypeId: Record<string, boolean>;
  /** What each type's records are (R3): GENERAL, CORRESPONDENCE, MEETING, DECISION or SUBMISSION. */
  kindByTypeId: Record<string, string>;
};

export async function getGenerateSetup(viewer: RegistryViewer): Promise<GenerateSetup> {
  const lookups = await getRegisterLookups(viewer.organizationId);
  const sequenceIds = [...new Set(lookups.types.map((type) => type.sequenceId).filter((id): id is string => Boolean(id)))];
  const now = new Date();
  const versions = await Promise.all(sequenceIds.map(async (id) => [id, await findEffectiveVersion(prisma, id, now)] as const));
  const scopeBySequence = new Map(versions.map(([id, version]) => [id, version?.scope ?? "ORGANISATION"]));
  const projectBySequence = new Map(versions.map(([id, version]) => [id, Boolean(version?.pattern.includes("{PROJECT}"))]));
  return {
    ...lookups,
    issuableTypeIds: lookups.types.filter((type) => canIssueType(viewer, type)).map((type) => type.id),
    registrableTypeIds: lookups.types.filter((type) => canRegisterType(viewer, type)).map((type) => type.id),
    scopeByTypeId: Object.fromEntries(
      lookups.types.map((type) => [type.id, type.sequenceId ? scopeBySequence.get(type.sequenceId) ?? "ORGANISATION" : "ORGANISATION"]),
    ),
    // A kind switched off in Settings → Registry is issued as General (no extra details).
    kindByTypeId: Object.fromEntries(
      lookups.types.map((type) => [type.id, kindOn(viewer.settings, type.recordKind) ? (type.recordKind ?? "GENERAL") : "GENERAL"]),
    ),
    projectByTypeId: Object.fromEntries(
      lookups.types.map((type) => [type.id, type.sequenceId ? projectBySequence.get(type.sequenceId) ?? false : false]),
    ),
  };
}

export type ReferencePreview = SchemePreview & { scopeNeedsDepartment: boolean };

/**
 * "Next expected reference" for the generate form. Reads the counter only:
 * a preview never reserves or consumes a number.
 */
export async function previewNextReference(
  viewer: RegistryViewer,
  typeId: string,
  departmentId: string | null,
  scope: { locationId?: string | null; businessUnitId?: string | null; projectCode?: string | null } = {},
  at: Date = new Date(),
): Promise<ReferencePreview | null> {
  const type = await prisma.registryReferenceType.findFirst({
    where: { id: typeId, organizationId: viewer.organizationId },
    select: { code: true, sequenceId: true },
  });
  if (!type?.sequenceId) return null;
  const version = await findEffectiveVersion(prisma, type.sequenceId, at);
  if (!version) return null;
  const config = schemeConfigFromRow(version);
  const date = localDateIn(at, viewer.timeZone);
  const scopeNeedsDepartment = config.scope === "DEPARTMENT";
  const missingScope =
    (config.scope === "DEPARTMENT" && !departmentId && "Choose the originating department to see the next reference.") ||
    (config.scope === "LOCATION" && !scope.locationId && "Choose the location to see the next reference.") ||
    (config.scope === "BRANCH" && !scope.businessUnitId && "Choose the branch to see the next reference.") ||
    (config.scope === "PROJECT" && !scope.projectCode && "Enter the project code to see the next reference.") ||
    null;
  if (missingScope) {
    return {
      next: null,
      following: [],
      nextPeriodFirst: null,
      nextPeriodStartsOn: null,
      error: missingScope,
      scopeNeedsDepartment,
    };
  }
  const ids = {
    departmentId,
    locationId: scope.locationId ?? null,
    businessUnitId: scope.businessUnitId ?? null,
    projectCode: scope.projectCode ?? null,
  };
  let codes: FullCodeContext;
  try {
    codes = await resolveCodeContext(prisma, viewer.organizationId, ids);
  } catch {
    codes = { departmentCode: null, divisionCode: null, locationCode: null, branchCode: null };
  }
  const periodKey = periodKeyFor(date, config);
  const scopeKey = scopeKeyFor(config.scope, ids);
  let last = await readCounter(prisma, type.sequenceId, periodKey, scopeKey);
  let preview = previewScheme(config, last, { date, typeCode: type.code, ...codes, projectCode: ids.projectCode }, 1);
  // Numbers still in the register are skipped when issuing (after the next
  // number was set back), so the preview skips them too.
  for (let attempt = 0; preview.next && attempt < 1000; attempt += 1) {
    const value = last === null ? BigInt(config.startValue) : last + BigInt(1);
    const taken = await prisma.numberIssuance.findFirst({
      where: {
        OR: [
          { organizationId: viewer.organizationId, reference: preview.next },
          { sequenceId: type.sequenceId, periodKey, scopeKey, sequenceValue: value },
        ],
      },
      select: { id: true },
    });
    if (!taken) break;
    last = value;
    preview = previewScheme(config, last, { date, typeCode: type.code, ...codes, projectCode: ids.projectCode }, 1);
  }
  return { ...preview, scopeNeedsDepartment };
}

const recordInclude = {
  referenceType: {
    select: { id: true, name: true, code: true, trackingMode: true, sequenceId: true, descriptionRequired: true, recordKind: true },
  },
  department: { select: { id: true, name: true, code: true } },
  destination: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  issuingAuthority: { select: { id: true, name: true, code: true, kind: true } },
  location: { select: { id: true, name: true, code: true } },
  businessUnit: { select: { id: true, name: true, code: true } },
  responsibleDepartment: { select: { id: true, name: true, code: true } },
  supersededBy: { select: { id: true, referenceNumber: true } },
  supersedes: { select: { id: true, referenceNumber: true } },
  attachments: {
    where: { removedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      label: true,
      createdAt: true,
      addedByUserId: true,
      storedFile: { select: { fileName: true, mimeType: true, fileSize: true } },
    },
  },
  issuance: {
    select: {
      id: true,
      reference: true,
      status: true,
      origin: true,
      periodKey: true,
      scopeKey: true,
      sequenceValue: true,
      issuedAt: true,
      issuedByUserId: true,
      statusReason: true,
      statusChangedAt: true,
      statusChangedByUserId: true,
      sequence: { select: { id: true, name: true, sequenceCode: true } },
      schemeVersion: { select: { versionNumber: true, pattern: true } },
    },
  },
  activities: { orderBy: { createdAt: "desc" }, take: 200 },
} satisfies Prisma.RegistryRecordInclude;

export type RegistryRecordDetail = Prisma.RegistryRecordGetPayload<{ include: typeof recordInclude }> & {
  names: Record<string, string>;
};

/** One record, or null when it does not exist or the viewer may not see it. */
export async function getRegistryRecord(viewer: RegistryViewer, id: string): Promise<RegistryRecordDetail | null> {
  let record = await prisma.registryRecord.findFirst({
    where: { AND: [{ id }, recordVisibilityWhere(viewer)] },
    include: recordInclude,
  });
  // People who manage the recycle bin can open a deleted record to restore it.
  if (!record && canOpenRecycleBin(viewer)) {
    record = await prisma.registryRecord.findFirst({
      where: { AND: [{ id }, recordVisibilityWhere(viewer, { deleted: true })] },
      include: recordInclude,
    });
  }
  if (!record) return null;
  const names = await userNames([
    record.createdByUserId,
    record.issuance?.issuedByUserId ?? null,
    record.issuance?.statusChangedByUserId ?? null,
    record.deletedByUserId,
    record.legalHoldByUserId,
    ...record.attachments.map((attachment) => attachment.addedByUserId),
    ...record.activities.map((activity) => activity.userId),
  ]);
  return { ...record, names: Object.fromEntries(names) };
}

export type ReferenceSearchHit = { id: string; referenceNumber: string; subject: string; typeName: string };

/**
 * Cmd+K typeahead. Never returns confidential or restricted records, even to
 * those allowed to open them: subjects must not leak through suggestions.
 */
export async function searchReferencesLive(viewer: RegistryViewer, query: string): Promise<ReferenceSearchHit[]> {
  const search = searchWhere(query);
  if (!search || query.trim().length < 2) return [];
  const rows = await prisma.registryRecord.findMany({
    where: {
      AND: [recordVisibilityWhere(viewer), search, { confidentiality: "NORMAL" }, { referenceNumber: { not: null } }],
    },
    orderBy: { createdAt: "desc" },
    take: 8,
    select: { id: true, referenceNumber: true, subject: true, referenceType: { select: { name: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    referenceNumber: row.referenceNumber ?? "",
    subject: row.subject,
    typeName: row.referenceType.name,
  }));
}
