import type { Prisma } from "@/generated/prisma/client";
import type { RecordKind } from "@/src/modules/registry/lib/registry-rules";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  NumberingError,
  localDateIn,
  periodKeyFor,
  previewScheme,
  SAMPLE_CONTEXT,
  schemeConfigFromRow,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import { defaultSimpleFormat, simpleFormatToConfig, type SimpleFormat } from "@/src/modules/numbering/lib/simple-format";
import {
  checkSchemeForPublish,
  setNextNumber,
  versionData,
  type NumberingActor,
} from "@/src/modules/numbering/services/numbering-admin-service";
import { findEffectiveVersion } from "@/src/modules/numbering/services/numbering-service";
import type { Confidentiality, TrackingMode } from "@/src/modules/registry/lib/registry-rules";
import { libraryType } from "@/src/modules/registry/lib/type-library";

/**
 * One-step set-up of a reference type and its numbering. The administrator
 * answers plain questions (what is numbered, how numbers look, the last
 * number issued by hand); the numbering sequence and its published format
 * are created or revised here, behind the scenes, through the same checks
 * as the numbering page. Issued references never change.
 */
export class TypeSetupError extends Error {
  constructor(
    message: string,
    readonly field?: string,
    /** The format changes after numbers were issued: ask to confirm. */
    readonly needsConfirm = false,
  ) {
    super(message);
    this.name = "TypeSetupError";
  }
}

export type TypeNumbering =
  /** This type numbers on its own, in the format described. */
  | { mode: "own"; format: SimpleFormat; lastIssued: bigint | null; confirmChange: boolean }
  /** Shares another type's numbering (one counter for both). */
  | { mode: "shared"; sequenceId: string }
  /** Leave the numbering as it is (a format the simple form cannot show). */
  | { mode: "keep"; lastIssued: bigint | null };

export type TypeSetupInput = {
  typeId: string | null;
  name: string;
  code: string;
  description: string | null;
  numbering: TypeNumbering;
  trackingMode: TrackingMode;
  recordKind?: RecordKind;
  /** EXTERNAL: numbers come from another authority and are registered, never generated. */
  issuerMode?: "INTERNAL" | "EXTERNAL";
  descriptionRequired: boolean;
  defaultConfidentiality: Confidentiality;
  defaultDestinationId: string | null;
  defaultCategoryId: string | null;
  issuingDepartmentIds: string[];
  /** People (user ids) who may issue it besides those departments' staff. */
  issuingUserIds?: string[];
  isActive: boolean;
  sortOrder: number;
};

export type TypeSetupResult = { typeId: string; created: boolean; formatChanged: boolean; nextReference: string | null };

const MODULE_KEY = "registry";

function sameConfig(a: SchemeConfig, b: SchemeConfig): boolean {
  const data = (config: SchemeConfig) => JSON.stringify(versionData(config));
  return data(a) === data(b);
}

async function uniqueSequenceCode(tx: Prisma.TransactionClient, organizationId: string, typeCode: string): Promise<string> {
  const base = `REG_${typeCode.replace(/[^A-Z0-9]+/g, "_")}`.slice(0, 36);
  for (let attempt = 1; attempt < 50; attempt += 1) {
    const code = attempt === 1 ? base : `${base}_${attempt}`;
    const clash = await tx.numberingSequence.findFirst({ where: { organizationId, sequenceCode: code }, select: { id: true } });
    if (!clash) return code;
  }
  throw new TypeSetupError("Could not name the numbering for this type. Try a different short code.", "code");
}

async function nextReferenceFor(actor: NumberingActor, sequenceId: string, typeCode: string): Promise<string | null> {
  const version = await findEffectiveVersion(prisma, sequenceId, new Date());
  if (!version) return null;
  const config = schemeConfigFromRow(version);
  if (config.scope !== "ORGANISATION") {
    return previewScheme(config, null, { ...SAMPLE_CONTEXT, date: localDateIn(new Date(), actor.timeZone), typeCode }, 1).next;
  }
  const date = localDateIn(new Date(), actor.timeZone);
  const counter = await prisma.numberingCounter.findUnique({
    where: { sequenceId_periodKey_scopeKey: { sequenceId, periodKey: periodKeyFor(date, config), scopeKey: "ORG" } },
    select: { lastValue: true },
  });
  return previewScheme(config, counter?.lastValue ?? null, { date, typeCode, departmentCode: null, divisionCode: null }, 1).next;
}

export async function setupReferenceType(
  actor: NumberingActor,
  input: TypeSetupInput,
  audit: Partial<AuditRequestMetadata>,
): Promise<TypeSetupResult> {
  const organizationId = actor.organizationId;
  const now = new Date();

  const existing = input.typeId
    ? await prisma.registryReferenceType.findFirst({ where: { id: input.typeId, organizationId } })
    : null;
  if (input.typeId && !existing) throw new TypeSetupError("We couldn't find this reference type. It may have been deleted — refresh the page.");
  const codeClash = await prisma.registryReferenceType.findFirst({
    where: { organizationId, code: input.code, ...(existing ? { id: { not: existing.id } } : {}) },
    select: { name: true },
  });
  if (codeClash) throw new TypeSetupError(`${codeClash.name} already uses the short code ${input.code}.`, "code");

  // Linked rows must belong to this organisation.
  const issuingUserIds = [...new Set(input.issuingUserIds ?? [])];
  const [destination, category, departments, people] = await Promise.all([
    input.defaultDestinationId
      ? prisma.registryDestination.findFirst({ where: { id: input.defaultDestinationId, organizationId }, select: { id: true } })
      : null,
    input.defaultCategoryId
      ? prisma.registryCategory.findFirst({ where: { id: input.defaultCategoryId, organizationId }, select: { id: true } })
      : null,
    input.issuingDepartmentIds.length > 0
      ? prisma.department.count({ where: { id: { in: input.issuingDepartmentIds }, organizationId } })
      : 0,
    issuingUserIds.length > 0 ? prisma.user.count({ where: { id: { in: issuingUserIds }, organizationId } }) : 0,
  ]);
  if (input.defaultDestinationId && !destination) throw new TypeSetupError("We couldn't find the destination you chose. It may have been removed — refresh the page and choose again.");
  if (input.defaultCategoryId && !category) throw new TypeSetupError("We couldn't find the category you chose. It may have been removed — refresh the page and choose again.");
  if (departments !== input.issuingDepartmentIds.length) throw new TypeSetupError("We couldn't find one of the departments you chose. It may have been removed — refresh the page and choose again.");
  if (people !== issuingUserIds.length) throw new TypeSetupError("We couldn't find one of the people you chose. They may have been removed — refresh the page and choose again.");

  // --- Work out the numbering --------------------------------------------
  const numbering = input.numbering;
  const external = input.issuerMode === "EXTERNAL";
  let sequenceId: string | null = existing?.sequenceId ?? null;
  let createSequence: SchemeConfig | null = null;
  let newVersion: { config: SchemeConfig; replacesDraftId: string | null } | null = null;
  let openingLastValue: bigint | null = null;
  let laterLastIssued: bigint | null = null;

  if (external) {
    // Numbers come from outside: keep any numbering already linked, change nothing.
  } else if (numbering.mode === "shared") {
    const shared = await prisma.numberingSequence.findFirst({
      where: { id: numbering.sequenceId, organizationId, kind: "OFFICIAL", archivedAt: null },
      select: { id: true },
    });
    if (!shared) throw new TypeSetupError("We couldn't find the numbering you chose. It may have been removed — refresh the page and choose again.", "sharedSequenceId");
    if (!(await findEffectiveVersion(prisma, shared.id, now))) {
      throw new TypeSetupError("That numbering has no format in use yet.", "sharedSequenceId");
    }
    sequenceId = shared.id;
  } else if (numbering.mode === "keep") {
    if (!sequenceId) throw new TypeSetupError("Choose how numbers look.");
    laterLastIssued = numbering.lastIssued;
  } else {
    const config = simpleFormatToConfig(numbering.format);
    if (!config.prefix && config.pattern.includes("{PREFIX}")) config.prefix = input.code;
    const sharedWithOthers = sequenceId
      ? (await prisma.registryReferenceType.count({ where: { sequenceId, id: { not: existing!.id } } })) > 0
      : false;

    if (!sequenceId || sharedWithOthers) {
      // A numbering of its own.
      const check = await checkSchemeForPublish(actor, {
        config,
        sequenceId: null,
        at: now,
        typeCodes: [input.code],
        firstValue: numbering.lastIssued != null ? numbering.lastIssued + BigInt(1) : null,
      });
      if (check.errors.length > 0) throw new TypeSetupError(check.errors[0]!, "format");
      if (numbering.lastIssued != null && config.scope !== "ORGANISATION") {
        throw new TypeSetupError(
          "Numbers are kept separately (per department, location, branch or project), so set the last numbers for each on the numbering page after saving.",
          "lastIssued",
        );
      }
      createSequence = config;
      openingLastValue = numbering.lastIssued;
      sequenceId = null;
    } else {
      const effective = await findEffectiveVersion(prisma, sequenceId, now);
      const draft = await prisma.numberingSchemeVersion.findFirst({ where: { sequenceId, status: "DRAFT" } });
      const current = effective ? schemeConfigFromRow(effective) : draft ? schemeConfigFromRow(draft) : null;
      // A numbering set up earlier but never published (only a draft) is published on save, even unchanged.
      if (!effective || !current || !sameConfig(current, config)) {
        if (effective && draft) {
          throw new TypeSetupError(
            "A format change for this numbering is waiting on the numbering page. Publish or discard it there first.",
            "format",
          );
        }
        const issued = await prisma.numberIssuance.count({ where: { sequenceId } });
        if (issued > 0 && !numbering.confirmChange) {
          throw new TypeSetupError(
            "References have already been issued. Confirm that new references should use the new format.",
            "confirmChange",
            true,
          );
        }
        const check = await checkSchemeForPublish(actor, { config, sequenceId, at: now, typeCodes: [input.code] });
        if (check.errors.length > 0) throw new TypeSetupError(check.errors[0]!, "format");
        newVersion = { config, replacesDraftId: effective ? null : (draft?.id ?? null) };
      }
      laterLastIssued = numbering.lastIssued;
    }
  }
  if (input.isActive && !external && !sequenceId && !createSequence) {
    throw new TypeSetupError("Choose how numbers look before switching the type on.");
  }

  // --- Save ---------------------------------------------------------------
  const data = {
    name: input.name,
    code: input.code,
    description: input.description,
    trackingMode: input.trackingMode,
    recordKind: input.recordKind ?? "GENERAL",
    issuerMode: input.issuerMode ?? "INTERNAL",
    descriptionRequired: input.descriptionRequired,
    defaultConfidentiality: input.defaultConfidentiality,
    defaultDestinationId: input.defaultDestinationId,
    defaultCategoryId: input.defaultCategoryId,
    issuingDepartmentIds: input.issuingDepartmentIds,
    issuingUserIds,
    isActive: input.isActive,
    sortOrder: input.sortOrder,
  };
  let saved: { id: string; sequenceId: string | null };
  try {
    saved = await prisma.$transaction(async (tx) => {
      let useSequenceId = sequenceId;
      if (createSequence) {
        const sequenceCode = await uniqueSequenceCode(tx, organizationId, input.code);
        const sequence = await tx.numberingSequence.create({
          data: {
            organizationId,
            sequenceCode,
            kind: "OFFICIAL",
            name: `${input.name} numbers`,
            description: `Numbering for ${input.name} references.`,
            prefix: null,
            minimumLength: createSequence.padding,
            createdByUserId: actor.userId,
          },
        });
        await tx.numberingSchemeVersion.create({
          data: {
            organizationId,
            sequenceId: sequence.id,
            versionNumber: 1,
            status: "PUBLISHED",
            ...versionData(createSequence),
            effectiveFrom: now,
            publishedAt: now,
            publishedByUserId: actor.userId,
            createdByUserId: actor.userId,
          },
        });
        if (openingLastValue != null) {
          const periodKey = periodKeyFor(localDateIn(now, actor.timeZone), createSequence);
          await tx.numberingCounter.create({
            data: { organizationId, sequenceId: sequence.id, periodKey, scopeKey: "ORG", lastValue: openingLastValue },
          });
        }
        await recordAuditEvent(tx, {
          ...audit,
          userId: actor.userId,
          organizationId,
          moduleKey: "numbering",
          action: "CREATE",
          entityType: "NumberingSequence",
          entityId: sequence.id,
          description: `Created and published ${input.name} numbering (${createSequence.pattern})${
            openingLastValue != null ? `, continuing after ${openingLastValue.toString()} issued by hand` : ""
          }`,
          newValues: { ...versionData(createSequence), openingLastValue: openingLastValue?.toString() ?? null },
        });
        useSequenceId = sequence.id;
      }
      if (newVersion && useSequenceId) {
        if (newVersion.replacesDraftId) {
          await tx.numberingSchemeVersion.update({
            where: { id: newVersion.replacesDraftId },
            data: { ...versionData(newVersion.config), status: "PUBLISHED", effectiveFrom: now, publishedAt: now, publishedByUserId: actor.userId },
          });
        } else {
          const last = await tx.numberingSchemeVersion.findFirst({
            where: { sequenceId: useSequenceId },
            orderBy: { versionNumber: "desc" },
            select: { versionNumber: true },
          });
          await tx.numberingSchemeVersion.updateMany({
            where: { sequenceId: useSequenceId, status: "PUBLISHED", effectiveFrom: { lte: now } },
            data: { status: "SUPERSEDED" },
          });
          await tx.numberingSchemeVersion.create({
            data: {
              organizationId,
              sequenceId: useSequenceId,
              versionNumber: (last?.versionNumber ?? 0) + 1,
              status: "PUBLISHED",
              ...versionData(newVersion.config),
              effectiveFrom: now,
              publishedAt: now,
              publishedByUserId: actor.userId,
              createdByUserId: actor.userId,
            },
          });
        }
        await recordAuditEvent(tx, {
          ...audit,
          userId: actor.userId,
          organizationId,
          moduleKey: "numbering",
          action: "PUBLISH",
          entityType: "NumberingSequence",
          entityId: useSequenceId,
          description: `New format for ${input.name} from today: ${newVersion.config.pattern}. Issued references are unchanged.`,
          newValues: versionData(newVersion.config),
        });
      }
      const row = existing
        ? await tx.registryReferenceType.update({ where: { id: existing.id }, data: { ...data, sequenceId: useSequenceId } })
        : await tx.registryReferenceType.create({ data: { ...data, organizationId, sequenceId: useSequenceId } });
      await recordAuditEvent(tx, {
        ...audit,
        userId: actor.userId,
        organizationId,
        moduleKey: MODULE_KEY,
        action: existing ? "UPDATE" : "CREATE",
        entityType: "RegistryReferenceType",
        entityId: row.id,
        description: `${existing ? "Updated" : "Created"} reference type ${input.name} (${input.code})`,
        oldValues: existing ? JSON.parse(JSON.stringify(existing)) : null,
        newValues: JSON.parse(JSON.stringify({ ...data, sequenceId: useSequenceId })),
      });
      return { id: row.id, sequenceId: useSequenceId };
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw new TypeSetupError(`Another reference type already uses the code ${input.code}.`, "code");
    throw error;
  }

  // Continuing an existing numbering from a number issued by hand. Same
  // safeguards as the numbering page (never at or below an issued number).
  if (laterLastIssued != null && saved.sequenceId) {
    try {
      await setNextNumber(
        actor,
        saved.sequenceId,
        {
          scopeKey: "ORG",
          nextValue: laterLastIssued + BigInt(1),
          reason: `Set on the ${input.name} reference type: last number issued by hand was ${laterLastIssued.toString()}`,
        },
        audit,
      );
    } catch (error) {
      if (error instanceof NumberingError) {
        throw new TypeSetupError(`The type was saved, but the number was not changed: ${error.message}`, "lastIssued");
      }
      throw error;
    }
  }

  return {
    typeId: saved.id,
    created: !existing,
    formatChanged: Boolean(newVersion),
    nextReference: saved.sequenceId ? await nextReferenceFor(actor, saved.sequenceId, input.code) : null,
  };
}

export type LibraryInstallResult = { added: string[]; skipped: string[] };

/**
 * Adds library types (Settings → Registry → Type library), each switched off
 * with its own numbering ready (CODE/YYYY/001), or registered-only for types
 * whose numbers come from outside. Types whose short code is already used are
 * left exactly as they are.
 */
export async function installLibraryTypes(
  actor: NumberingActor,
  codes: readonly string[],
  audit: Partial<AuditRequestMetadata>,
): Promise<LibraryInstallResult> {
  const wanted = [...new Set(codes)].map((code) => libraryType(code)).filter((row) => row !== undefined);
  const existing = await prisma.registryReferenceType.findMany({
    where: { organizationId: actor.organizationId, code: { in: wanted.map((row) => row.code) } },
    select: { code: true },
  });
  const taken = new Set(existing.map((row) => row.code));
  const added: string[] = [];
  const skipped: string[] = [];
  for (const row of wanted) {
    if (taken.has(row.code)) {
      skipped.push(row.code);
      continue;
    }
    try {
      await setupReferenceType(
        actor,
        {
          typeId: null,
          name: row.name,
          code: row.code,
          description: row.description,
          numbering: { mode: "own", format: defaultSimpleFormat(row.code), lastIssued: null, confirmChange: false },
          trackingMode: row.trackingMode,
          recordKind: row.recordKind,
          issuerMode: row.external ? "EXTERNAL" : "INTERNAL",
          descriptionRequired: true,
          defaultConfidentiality: row.confidentiality,
          defaultDestinationId: null,
          defaultCategoryId: null,
          issuingDepartmentIds: [],
          isActive: false,
          sortOrder: 0,
        },
        audit,
      );
      added.push(row.code);
    } catch (error) {
      // Added meanwhile by someone else: leave theirs alone.
      if (error instanceof TypeSetupError && error.field === "code") skipped.push(row.code);
      else throw error;
    }
  }
  return { added, skipped };
}
