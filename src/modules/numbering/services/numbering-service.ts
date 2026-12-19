import { Prisma } from "@/generated/prisma/client";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import {
  NumberingError,
  financialYearLabel,
  financialYearStart,
  localDateIn,
  periodKeyFor,
  renderReference,
  schemeConfigFromRow,
  scopeKeyFor,
  type LocalDate,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import { normalizeReference } from "@/src/modules/numbering/lib/reference-normalize";

/**
 * The one numbering service every module uses.
 *
 * - SYSTEM sequences (employee, contract, asset, pay run, ER-… numbers):
 *   `allocateSystemReference` — one counter per sequence, prefix + number +
 *   suffix, exactly as before this service existed.
 * - OFFICIAL sequences (Registry references): `allocateOfficialReference` —
 *   versioned pattern, reset periods, department scopes, a counter per
 *   period/scope and a permanent issuance row written by the caller in the
 *   same transaction.
 *
 * Both allocate with a single UPDATE / INSERT … ON CONFLICT on the counter
 * row, so concurrent callers queue on that row lock and can never receive
 * the same value; a failed transaction rolls the counter back with it.
 */

type Tx = Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// SYSTEM sequences
// ---------------------------------------------------------------------------

export type SystemSequenceRow = {
  id: string;
  currentNumber: bigint;
  minimumLength: number;
  prefix: string | null;
  suffix: string | null;
};

/**
 * Takes the next value of an active SYSTEM sequence. Returns the updated
 * row so callers with their own formatting (employee/Board numbers) can use
 * it; most callers want `allocateSystemReference`.
 */
export async function allocateSystemSequenceValue(
  tx: Tx,
  input: { organizationId: string; sequenceCode: string; missingError: string },
): Promise<SystemSequenceRow> {
  const sequence = await tx.numberingSequence.findFirst({
    where: {
      organizationId: input.organizationId,
      sequenceCode: input.sequenceCode,
      isActive: true,
    },
  });
  if (!sequence) throw new Error(input.missingError);
  return tx.numberingSequence.update({
    where: { id: sequence.id },
    data: { currentNumber: { increment: 1 }, version: { increment: 1 } },
  });
}

export async function allocateSystemReference(
  tx: Tx,
  input: { organizationId: string; sequenceCode: string; missingError: string },
): Promise<string> {
  const updated = await allocateSystemSequenceValue(tx, input);
  return formatSequenceReference({
    value: updated.currentNumber,
    minimumLength: updated.minimumLength,
    prefix: updated.prefix,
    suffix: updated.suffix,
  });
}

// ---------------------------------------------------------------------------
// OFFICIAL sequences
// ---------------------------------------------------------------------------

export type SchemeVersionRow = Prisma.NumberingSchemeVersionGetPayload<object>;

/** The published version in force at `at` (latest effective, highest number). */
export async function findEffectiveVersion(
  db: Tx,
  sequenceId: string,
  at: Date,
): Promise<SchemeVersionRow | null> {
  return db.numberingSchemeVersion.findFirst({
    where: { sequenceId, status: { in: ["PUBLISHED", "SUPERSEDED"] }, effectiveFrom: { lte: at } },
    orderBy: [{ effectiveFrom: "desc" }, { versionNumber: "desc" }],
  });
}

export type CodeContext = {
  departmentCode: string | null;
  divisionCode: string | null;
};

/**
 * Department and division codes for {DEPT} / {DIV}: the department's own
 * code, and the code of the nearest ancestor classified as a DIVISION.
 */
export async function resolveDepartmentCodes(
  db: Tx,
  organizationId: string,
  departmentId: string | null | undefined,
): Promise<CodeContext> {
  if (!departmentId) return { departmentCode: null, divisionCode: null };
  const department = await db.department.findFirst({
    where: { id: departmentId, organizationId },
    select: { code: true, kind: true, parentId: true },
  });
  if (!department) throw new NumberingError("We couldn't find the originating department you chose. It may have been removed — refresh the page and choose again.");
  let divisionCode: string | null = department.kind === "DIVISION" ? department.code : null;
  let parentId = department.parentId;
  for (let depth = 0; !divisionCode && parentId && depth < 10; depth += 1) {
    const parent = await db.department.findFirst({
      where: { id: parentId, organizationId },
      select: { code: true, kind: true, parentId: true },
    });
    if (!parent) break;
    if (parent.kind === "DIVISION") divisionCode = parent.code;
    parentId = parent.parentId;
  }
  return { departmentCode: department.code, divisionCode };
}

export type FullCodeContext = CodeContext & { locationCode: string | null; branchCode: string | null };

/** Codes for every scope token: department, division, location and branch. */
export async function resolveCodeContext(
  db: Tx,
  organizationId: string,
  ids: { departmentId?: string | null; locationId?: string | null; businessUnitId?: string | null },
): Promise<FullCodeContext> {
  const [codes, location, unit] = await Promise.all([
    resolveDepartmentCodes(db, organizationId, ids.departmentId),
    ids.locationId
      ? db.location.findFirst({ where: { id: ids.locationId, organizationId }, select: { code: true } })
      : null,
    ids.businessUnitId
      ? db.businessUnit.findFirst({ where: { id: ids.businessUnitId, organizationId }, select: { code: true } })
      : null,
  ]);
  if (ids.locationId && !location) throw new NumberingError("We couldn't find the location you chose. It may have been removed — refresh the page and choose again.");
  if (ids.businessUnitId && !unit) throw new NumberingError("We couldn't find the branch you chose. It may have been removed — refresh the page and choose again.");
  return { ...codes, locationCode: location?.code ?? null, branchCode: unit?.code ?? null };
}

export type OfficialAllocation = {
  reference: string;
  sequenceValue: bigint;
  periodKey: string;
  scopeKey: string;
  schemeVersionId: string;
  /** Financial-year label for the issue date when the format restarts by financial year. */
  financialPeriod: string | null;
};

/**
 * Allocates the next official reference of an OFFICIAL sequence. Must run
 * inside the caller's transaction, which then writes the NumberIssuance
 * (whose unique constraints are the last line of defence against a
 * duplicate reference). Throws NumberingError with a user-facing message.
 */
export async function allocateOfficialReference(
  tx: Tx,
  input: {
    organizationId: string;
    sequenceId: string;
    timeZone: string;
    at: Date;
    typeCode: string | null;
    departmentId: string | null;
    locationId?: string | null;
    businessUnitId?: string | null;
    projectCode?: string | null;
  },
): Promise<OfficialAllocation> {
  const sequence = await tx.numberingSequence.findFirst({
    where: { id: input.sequenceId, organizationId: input.organizationId },
    select: { id: true, kind: true, isActive: true, archivedAt: true, name: true },
  });
  if (!sequence || sequence.kind !== "OFFICIAL") {
    throw new NumberingError("This reference type has no numbering set up yet. Ask an administrator to set its numbering in Registry settings.");
  }
  if (!sequence.isActive || sequence.archivedAt) {
    throw new NumberingError(`The ${sequence.name ?? "numbering"} sequence is suspended. Ask an administrator to reactivate it.`);
  }
  const version = await findEffectiveVersion(tx, sequence.id, input.at);
  if (!version) {
    throw new NumberingError("The numbering sequence has no published format yet.");
  }
  const config = schemeConfigFromRow(version);
  const date = localDateIn(input.at, input.timeZone);
  const periodKey = periodKeyFor(date, config);
  const scopeKey = scopeKeyFor(config.scope, {
    departmentId: input.departmentId,
    locationId: input.locationId ?? null,
    businessUnitId: input.businessUnitId ?? null,
    projectCode: input.projectCode ?? null,
  });
  const codes = await resolveCodeContext(tx, input.organizationId, {
    departmentId: input.departmentId,
    locationId: input.locationId ?? null,
    businessUnitId: input.businessUnitId ?? null,
  });
  const financialPeriod =
    config.resetPolicy === "FINANCIAL_YEAR" || config.pattern.includes("{FY}")
      ? financialYearLabel(financialYearStart(date, config), config)
      : null;

  // After the next number has been set back (e.g. restarted at 1), numbers
  // still in the register are skipped rather than issued twice.
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const rows = await tx.$queryRaw<Array<{ lastValue: bigint }>>`
      INSERT INTO "core"."numbering_counters"
        ("id", "organizationId", "sequenceId", "periodKey", "scopeKey", "lastValue", "createdAt", "updatedAt")
      VALUES
        (${"nc_" + crypto.randomUUID().replaceAll("-", "")}, ${input.organizationId}, ${sequence.id},
         ${periodKey}, ${scopeKey}, ${BigInt(config.startValue)}, NOW(), NOW())
      ON CONFLICT ("sequenceId", "periodKey", "scopeKey")
      DO UPDATE SET "lastValue" = "numbering_counters"."lastValue" + 1, "updatedAt" = NOW()
      RETURNING "lastValue"`;
    const value = rows[0]?.lastValue;
    if (value === undefined) throw new NumberingError("The number could not be allocated. Try again.");

    const reference = renderReference(config, value, {
      date,
      typeCode: input.typeCode,
      departmentCode: codes.departmentCode,
      divisionCode: codes.divisionCode,
      locationCode: codes.locationCode,
      branchCode: codes.branchCode,
      projectCode: input.projectCode ?? null,
    });
    const taken = await tx.numberIssuance.findFirst({
      where: {
        OR: [
          { organizationId: input.organizationId, reference },
          { sequenceId: sequence.id, periodKey, scopeKey, sequenceValue: BigInt(value) },
        ],
      },
      select: { id: true },
    });
    if (taken) continue;
    // Registered (manual / historical) internal references share the
    // internal namespace, so a number someone typed in is also skipped.
    const registered = await tx.registryRecord.findFirst({
      where: {
        organizationId: input.organizationId,
        namespaceKey: "INTERNAL",
        normalizedReference: normalizeReference(reference),
      },
      select: { id: true },
    });
    if (registered) continue;
    return { reference, sequenceValue: BigInt(value), periodKey, scopeKey, schemeVersionId: version.id, financialPeriod };
  }
  throw new NumberingError("No free number was found. Set the next number higher and try again.");

}

/** Counter value for the period/scope (null when nothing issued yet). */
export async function readCounter(
  db: Tx,
  sequenceId: string,
  periodKey: string,
  scopeKey: string,
): Promise<bigint | null> {
  const counter = await db.numberingCounter.findUnique({
    where: { sequenceId_periodKey_scopeKey: { sequenceId, periodKey, scopeKey } },
    select: { lastValue: true },
  });
  return counter?.lastValue ?? null;
}

/** Current period key for a version at `at` in the organisation's zone. */
export function currentPeriod(
  config: SchemeConfig,
  at: Date,
  timeZone: string,
): { date: LocalDate; periodKey: string } {
  const date = localDateIn(at, timeZone);
  return { date, periodKey: periodKeyFor(date, config) };
}
