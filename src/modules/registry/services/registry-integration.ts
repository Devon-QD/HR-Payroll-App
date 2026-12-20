import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { effectiveUserRoleWhere } from "@/src/modules/auth/lib/effective-user-role";
import { normalizeReference } from "@/src/modules/numbering/lib/reference-normalize";
import type { RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { DEFAULT_REGISTRY_SETTINGS, REGISTRY_SETTING_CODE, parseRegistrySettings } from "@/src/modules/registry/lib/registry-rules";
import { REGISTRY_MODULE_KEY, RegistryError, generateReference } from "@/src/modules/registry/services/registry-service";
import { APP_TIME_ZONE } from "@/src/lib/today";

/**
 * Registry integration API (R4d): versioned HTTP endpoints under
 * /api/integrations/v1/registry for other systems (EdgeProjects, a future
 * procurement system). No shared database access.
 *
 * - Keys are per organisation, created and revoked by Registry managers in
 *   Settings → Registry → Integrations. The secret is shown once; only its
 *   SHA-256 hash is stored.
 * - A call acts as the person who created the key, and never with more than
 *   they hold now: READ needs registry.view, GENERATE needs registry.generate.
 *   Deactivating the person, or removing the permission, stops the key.
 * - The API only ever returns NORMAL (non-confidential), non-deleted records.
 */

export const API_SCOPES = ["READ", "GENERATE"] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  READ: "Read reference types and references (not confidential ones)",
  GENERATE: "Generate new references",
};
const SCOPE_PERMISSION: Record<ApiScope, string> = { READ: "registry.view", GENERATE: "registry.generate" };

const TOKEN = /^rgk_([a-f0-9]{12})_([A-Za-z0-9_-]{43})$/;
const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");

type Meta = Partial<AuditRequestMetadata>;

export type ApiKeyView = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: Date;
  createdByName: string | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

export async function listApiKeys(organizationId: string): Promise<ApiKeyView[]> {
  const keys = await prisma.registryApiKey.findMany({ where: { organizationId }, orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }] });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(keys.map((row) => row.createdByUserId))] } },
    select: { id: true, firstName: true, lastName: true },
  });
  return keys.map((row) => {
    const user = users.find((candidate) => candidate.id === row.createdByUserId);
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      scopes: row.scopes,
      createdAt: row.createdAt,
      createdByName: user ? `${user.firstName} ${user.lastName}`.trim() : null,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    };
  });
}

/** Creates a key; returns the full key, which is never shown again. */
export async function createApiKey(viewer: RegistryViewer, name: string, scopes: string[], meta: Meta): Promise<{ id: string; token: string }> {
  if (!viewer.canManage) throw new RegistryError("Only Registry managers can create integration keys.");
  const label = name.trim().slice(0, 80);
  if (!label) throw new RegistryError("Name the key after the system that will use it, e.g. EdgeProjects.");
  const chosen = API_SCOPES.filter((scope) => scopes.includes(scope));
  if (chosen.length === 0) throw new RegistryError("Choose what the key may do.");
  const prefix = randomBytes(6).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.registryApiKey.create({
      data: { organizationId: viewer.organizationId, name: label, prefix, secretHash: hash(secret), scopes: chosen, createdByUserId: viewer.userId },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "CREATE",
      entityType: "RegistryApiKey",
      entityId: created.id,
      description: `Created integration key ${label} (rgk_${prefix}…) for ${chosen.join(", ")}`,
    });
    return created;
  });
  return { id: row.id, token: `rgk_${prefix}_${secret}` };
}

export async function revokeApiKey(viewer: RegistryViewer, id: string, meta: Meta): Promise<void> {
  if (!viewer.canManage) throw new RegistryError("Only Registry managers can revoke integration keys.");
  await prisma.$transaction(async (tx) => {
    const updated = await tx.registryApiKey.updateMany({
      where: { id, organizationId: viewer.organizationId, revokedAt: null },
      data: { revokedAt: new Date(), revokedByUserId: viewer.userId },
    });
    if (updated.count !== 1) throw new RegistryError("The key was not found or is already revoked.");
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "UPDATE",
      entityType: "RegistryApiKey",
      entityId: id,
      description: "Revoked an integration key",
    });
  });
}

export type ApiCaller = { keyId: string; keyName: string; scopes: ApiScope[]; viewer: RegistryViewer };

export type ApiAuthResult = { ok: true; caller: ApiCaller } | { ok: false; status: 401 | 403; error: string };

/** Checks an `Authorization: Bearer rgk_…` header and the creator's current rights. */
export async function authenticateApiKey(header: string | null, needed: ApiScope, now: Date = new Date()): Promise<ApiAuthResult> {
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const parts = TOKEN.exec(token);
  if (!parts) return { ok: false, status: 401, error: "invalid_key" };
  const key = await prisma.registryApiKey.findUnique({ where: { prefix: parts[1]! } });
  const expected = Buffer.from(key?.secretHash ?? "0".repeat(64), "hex");
  const given = Buffer.from(hash(parts[2]!), "hex");
  if (!key || !timingSafeEqual(expected, given) || key.revokedAt) return { ok: false, status: 401, error: "invalid_key" };
  if (!(key.scopes as string[]).includes(needed)) return { ok: false, status: 403, error: "scope_not_granted" };

  const [settingRow, organization, user] = await Promise.all([
    prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: key.organizationId, settingCode: REGISTRY_SETTING_CODE } },
      select: { value: true, status: true },
    }),
    prisma.organization.findUnique({ where: { id: key.organizationId }, select: { defaultTimeZone: true } }),
    prisma.user.findFirst({
      where: { id: key.createdByUserId, organizationId: key.organizationId, isActive: true },
      select: {
        id: true,
        roles: {
          where: effectiveUserRoleWhere(),
          select: { role: { select: { isActive: true, permissions: { select: { permission: { select: { code: true, isActive: true } } } } } } },
        },
      },
    }),
  ]);
  const settings = settingRow && settingRow.status === "ACTIVE" ? parseRegistrySettings(settingRow.value) : DEFAULT_REGISTRY_SETTINGS;
  if (!settings.enabled) return { ok: false, status: 403, error: "registry_off" };
  if (!user) return { ok: false, status: 403, error: "key_owner_inactive" };
  const codes = new Set(
    user.roles.filter((row) => row.role.isActive).flatMap((row) => row.role.permissions.filter((p) => p.permission.isActive).map((p) => p.permission.code)),
  );
  const scopes = (key.scopes as string[]).filter((scope): scope is ApiScope => (API_SCOPES as readonly string[]).includes(scope) && codes.has(SCOPE_PERMISSION[scope as ApiScope]));
  if (!scopes.includes(needed)) return { ok: false, status: 403, error: "key_owner_lacks_permission" };

  // Record use at most once a minute.
  if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 60_000) {
    await prisma.registryApiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } });
  }
  const viewer: RegistryViewer = {
    userId: user.id,
    organizationId: key.organizationId,
    departmentId: null,
    timeZone: organization?.defaultTimeZone ?? APP_TIME_ZONE,
    settings,
    canGenerate: scopes.includes("GENERATE"),
    canViewDepartment: false,
    canViewAll: scopes.includes("READ"),
    canViewConfidential: false,
    canEdit: false,
    canCancel: false,
    canExport: false,
    canManage: false,
    canManageNumbering: false,
    canRegister: false,
    canReserve: false,
    canCorrect: false,
    canDelete: false,
    canRestore: false,
    canLegalHold: false,
    canImport: false,
    canViewAudit: false,
    linkTargets: {},
  };
  return { ok: true, caller: { keyId: key.id, keyName: key.name, scopes, viewer } };
}

// ---------------------------------------------------------------------------
// Read and generate
// ---------------------------------------------------------------------------

export type ApiReference = {
  id: string;
  reference: string | null;
  type: { code: string; name: string };
  subject: string;
  description: string | null;
  department: { code: string | null; name: string } | null;
  recordDate: string | null;
  issuedAt: string;
  issuanceStatus: string;
  approvalStatus: string;
  approvedAmount: string | null;
  currency: string | null;
  url: string;
};

const referenceSelect = {
  id: true,
  referenceNumber: true,
  subject: true,
  description: true,
  recordDate: true,
  createdAt: true,
  issuanceStatus: true,
  approvalStatus: true,
  approvedAmount: true,
  currency: true,
  referenceType: { select: { code: true, name: true } },
  department: { select: { code: true, name: true } },
} as const;

type ReferenceRow = {
  id: string;
  referenceNumber: string | null;
  subject: string;
  description: string | null;
  recordDate: Date | null;
  createdAt: Date;
  issuanceStatus: string;
  approvalStatus: string;
  approvedAmount: { toFixed: (digits: number) => string } | null;
  currency: string | null;
  referenceType: { code: string; name: string };
  department: { code: string | null; name: string } | null;
};

function toApi(row: ReferenceRow, origin: string): ApiReference {
  return {
    id: row.id,
    reference: row.referenceNumber,
    type: row.referenceType,
    subject: row.subject,
    description: row.description,
    department: row.department,
    recordDate: row.recordDate?.toISOString().slice(0, 10) ?? null,
    issuedAt: row.createdAt.toISOString(),
    issuanceStatus: row.issuanceStatus,
    approvalStatus: row.approvalStatus,
    approvedAmount: row.approvedAmount?.toFixed(2) ?? null,
    currency: row.currency,
    url: `${origin}/registry/${row.id}`,
  };
}

/** What the API may ever show: this organisation, not confidential, not deleted, not a draft. */
function visible(organizationId: string) {
  return { organizationId, confidentiality: "NORMAL", deletedAt: null, referenceNumber: { not: null } } as const;
}

export async function apiListTypes(caller: ApiCaller) {
  const types = await prisma.registryReferenceType.findMany({
    where: { organizationId: caller.viewer.organizationId, isActive: true },
    select: { code: true, name: true, description: true, recordKind: true, issuerMode: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return types.map((row) => ({ ...row, canGenerate: row.issuerMode !== "EXTERNAL" }));
}

export async function apiListReferences(
  caller: ApiCaller,
  origin: string,
  options: { query?: string | null; type?: string | null; since?: string | null; limit?: number | null; cursor?: string | null },
) {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const since = options.since ? new Date(options.since) : null;
  if (since && Number.isNaN(since.getTime())) throw new RegistryError("`since` must be an ISO date or date-time.");
  const query = options.query?.trim().slice(0, 120) || null;
  const rows = await prisma.registryRecord.findMany({
    where: {
      ...visible(caller.viewer.organizationId),
      ...(options.type ? { referenceType: { code: options.type.toUpperCase() } } : {}),
      ...(since ? { updatedAt: { gte: since } } : {}),
      ...(query
        ? {
            OR: [
              { referenceNumber: { contains: query, mode: "insensitive" as const } },
              { normalizedReference: { contains: normalizeReference(query) } },
              { subject: { contains: query, mode: "insensitive" as const } },
            ],
          }
        : {}),
    },
    select: referenceSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, limit);
  return { references: page.map((row) => toApi(row, origin)), nextCursor: rows.length > limit ? page[page.length - 1]!.id : null };
}

/** One reference, by its id or by its number (capitals and extra spaces are ignored). */
export async function apiGetReference(caller: ApiCaller, origin: string, idOrReference: string): Promise<ApiReference | null> {
  const value = idOrReference.trim();
  if (!value) return null;
  const row = await prisma.registryRecord.findFirst({
    where: {
      ...visible(caller.viewer.organizationId),
      OR: [{ id: value }, { referenceNumber: value }, { namespaceKey: "INTERNAL", normalizedReference: normalizeReference(value) }],
    },
    select: referenceSelect,
  });
  return row ? toApi(row, origin) : null;
}

export type ApiGenerateBody = {
  type?: unknown;
  subject?: unknown;
  description?: unknown;
  department?: unknown;
  recordDate?: unknown;
  projectCode?: unknown;
  idempotencyKey?: unknown;
};

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * Generates a reference through the same service as the app (numbering,
 * checks, audit). Repeating a call with the same idempotencyKey returns the
 * first result instead of a second number.
 */
export async function apiGenerate(caller: ApiCaller, origin: string, body: ApiGenerateBody, meta: Meta) {
  const organizationId = caller.viewer.organizationId;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(str(body.idempotencyKey))) {
    return {
      status: 422 as const,
      error: "invalid_idempotency_key",
      message: "`idempotencyKey` is required: 16 to 64 letters, digits, - or _, unique to the thing being numbered.",
    };
  }
  const typeCode = str(body.type).toUpperCase();
  const type = typeCode
    ? await prisma.registryReferenceType.findFirst({ where: { organizationId, code: typeCode, isActive: true }, select: { id: true, defaultConfidentiality: true } })
    : null;
  if (!type) return { status: 422 as const, error: "unknown_type", message: "`type` must be the short code of an active reference type." };
  if (type.defaultConfidentiality !== "NORMAL") {
    return { status: 422 as const, error: "confidential_type", message: "References of confidential types cannot be generated through the API." };
  }
  const departmentCode = str(body.department);
  const department = departmentCode
    ? await prisma.department.findFirst({
        where: { organizationId, OR: [{ code: { equals: departmentCode, mode: "insensitive" } }, { name: { equals: departmentCode, mode: "insensitive" } }] },
        select: { id: true },
      })
    : null;
  if (departmentCode && !department) return { status: 422 as const, error: "unknown_department", message: `No department has the code ${departmentCode}.` };
  const result = await generateReference(
    caller.viewer,
    {
      referenceTypeId: type.id,
      subject: str(body.subject),
      description: str(body.description),
      departmentId: department?.id ?? null,
      destinationId: null,
      categoryId: null,
      responsibleOfficer: null,
      recordDate: str(body.recordDate) || null,
      confidentiality: "NORMAL",
      idempotencyKey: str(body.idempotencyKey),
      projectCode: str(body.projectCode) || null,
    },
    { ...meta, userAgent: `${meta.userAgent ?? "integration"} (key: ${caller.keyName})` },
  );
  if (result.status !== "issued") {
    const fields = "fieldErrors" in result ? (result as { fieldErrors?: Record<string, string> }).fieldErrors : undefined;
    return { status: 422 as const, error: "not_generated", message: "message" in result ? String(result.message) : "The reference could not be generated.", fields };
  }
  const reference = await apiGetReference(caller, origin, result.recordId);
  return { status: (result.repeated ? 200 : 201) as 200 | 201, reference, repeated: Boolean(result.repeated) };
}
