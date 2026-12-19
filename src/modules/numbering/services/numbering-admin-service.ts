import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  NumberingError,
  SAMPLE_CONTEXT,
  localDateIn,
  periodKeyFor,
  renderReference,
  schemeConfigFromRow,
  validateScheme,
  type SchemeConfig,
} from "@/src/modules/numbering/lib/numbering-format";
import {
  findEffectiveVersion,
  resolveDepartmentCodes,
} from "@/src/modules/numbering/services/numbering-service";

/**
 * Administration of OFFICIAL numbering sequences: create, revise (new
 * version), publish, set the next number, suspend. Every change is audited
 * under entityType "NumberingSequence" (the numbering history).
 */

export type NumberingActor = { userId: string; organizationId: string; timeZone: string };
type Actor = NumberingActor;
const MODULE_KEY = "numbering";

const SEQUENCE_CODE = /^[A-Z][A-Z0-9_]{1,39}$/;

export function versionData(config: SchemeConfig) {
  return {
    pattern: config.pattern.trim(),
    prefix: config.prefix?.trim() || null,
    orgCode: config.orgCode?.trim() || null,
    suffix: config.suffix?.trim() || null,
    padding: config.padding,
    resetPolicy: config.resetPolicy,
    fyStartMonth: config.fyStartMonth,
    fyStartDay: config.fyStartDay,
    fyFormat: config.fyFormat,
    scope: config.scope,
    startValue: config.startValue,
  };
}

export async function createOfficialSequence(
  actor: Actor,
  input: { name: string; code: string; description: string | null; config: SchemeConfig },
  audit: Partial<AuditRequestMetadata>,
): Promise<{ sequenceId: string }> {
  const name = input.name.trim();
  if (!name || name.length > 80) throw new NumberingError("Enter a sequence name (up to 80 characters).");
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!SEQUENCE_CODE.test(code)) {
    throw new NumberingError("The sequence code must start with a letter and use letters, digits and _ (2–40).");
  }
  const validation = validateScheme(input.config);
  if (validation.errors.length > 0) throw new NumberingError(validation.errors[0]!);

  return prisma.$transaction(async (tx) => {
    const clash = await tx.numberingSequence.findFirst({
      where: { organizationId: actor.organizationId, sequenceCode: code },
      select: { id: true },
    });
    if (clash) throw new NumberingError(`A sequence with the code ${code} already exists.`);
    const sequence = await tx.numberingSequence.create({
      data: {
        organizationId: actor.organizationId,
        sequenceCode: code,
        kind: "OFFICIAL",
        name,
        description: input.description?.trim() || null,
        // SYSTEM columns, unused for OFFICIAL sequences.
        prefix: null,
        minimumLength: input.config.padding,
        createdByUserId: actor.userId,
      },
    });
    await tx.numberingSchemeVersion.create({
      data: {
        organizationId: actor.organizationId,
        sequenceId: sequence.id,
        versionNumber: 1,
        status: "DRAFT",
        ...versionData(input.config),
        createdByUserId: actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: "CREATE",
      entityType: "NumberingSequence",
      entityId: sequence.id,
      description: `Created numbering sequence ${name} (${code}) with draft format ${input.config.pattern}`,
      newValues: { name, code, ...versionData(input.config) },
    });
    return { sequenceId: sequence.id };
  });
}

/** Saves the draft version (creating one from the effective version if none). */
export async function saveDraftVersion(
  actor: Actor,
  sequenceId: string,
  input: { config: SchemeConfig; effectiveFrom: Date | null; notes: string | null },
  audit: Partial<AuditRequestMetadata>,
): Promise<void> {
  const validation = validateScheme(input.config);
  if (validation.errors.length > 0) throw new NumberingError(validation.errors[0]!);
  await prisma.$transaction(async (tx) => {
    const sequence = await tx.numberingSequence.findFirst({
      where: { id: sequenceId, organizationId: actor.organizationId, kind: "OFFICIAL" },
      select: { id: true, name: true },
    });
    if (!sequence) throw new NumberingError("We couldn't find this sequence. It may have been deleted — refresh the page.");
    const draft = await tx.numberingSchemeVersion.findFirst({ where: { sequenceId, status: "DRAFT" } });
    const data = {
      ...versionData(input.config),
      effectiveFrom: input.effectiveFrom ?? new Date(),
      notes: input.notes?.trim() || null,
    };
    if (draft) {
      await tx.numberingSchemeVersion.update({ where: { id: draft.id }, data });
    } else {
      const last = await tx.numberingSchemeVersion.findFirst({
        where: { sequenceId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      await tx.numberingSchemeVersion.create({
        data: {
          organizationId: actor.organizationId,
          sequenceId,
          versionNumber: (last?.versionNumber ?? 0) + 1,
          status: "DRAFT",
          createdByUserId: actor.userId,
          ...data,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: "UPDATE_DRAFT",
      entityType: "NumberingSequence",
      entityId: sequenceId,
      description: `Saved draft format ${input.config.pattern} for ${sequence.name}`,
      newValues: data as unknown as object,
    });
  });
}

export type PublishCheck = { errors: string[]; warnings: string[]; samples: string[] };

/**
 * Validation before publishing a draft: scheme rules, references that would
 * collide with ones already in the register (issued or imported), and other
 * sequences that would produce the same references.
 */
export async function checkDraftForPublish(actor: Actor, sequenceId: string): Promise<PublishCheck> {
  const draft = await prisma.numberingSchemeVersion.findFirst({
    where: { sequenceId, status: "DRAFT", organizationId: actor.organizationId },
  });
  if (!draft) return { errors: ["There is no draft to publish."], warnings: [], samples: [] };
  const types = await prisma.registryReferenceType.findMany({
    where: { sequenceId, organizationId: actor.organizationId },
    select: { code: true },
  });
  return checkSchemeForPublish(actor, {
    config: schemeConfigFromRow(draft),
    sequenceId,
    at: draft.effectiveFrom > new Date() ? draft.effectiveFrom : new Date(),
    typeCodes: types.map((type) => type.code),
  });
}

/**
 * The publish checks for a format that may not be saved yet (sequenceId
 * null: a new sequence): scheme rules, collisions with the register, and
 * other sequences producing the same references. `firstValue` overrides the
 * next number (an opening number from a manual register).
 */
export async function checkSchemeForPublish(
  actor: Actor,
  input: { config: SchemeConfig; sequenceId: string | null; at: Date; typeCodes: string[]; firstValue?: bigint | null },
): Promise<PublishCheck> {
  const { config, at } = input;
  const sequenceId = input.sequenceId ?? "";
  const { errors, warnings } = validateScheme(config);
  const samples: string[] = [];
  if (errors.length > 0) return { errors, warnings, samples };

  const date = localDateIn(at, actor.timeZone);
  const periodKey = periodKeyFor(date, config);

  // The next three references for every scope this sequence already counts
  // in (or the organisation scope / a sample department when none yet).
  const counters = input.sequenceId ? await prisma.numberingCounter.findMany({ where: { sequenceId, periodKey } }) : [];
  const typeCodes = input.typeCodes.length > 0 ? input.typeCodes : [SAMPLE_CONTEXT.typeCode!];
  const scopes =
    counters.length > 0
      ? counters.map((counter) => ({ scopeKey: counter.scopeKey, last: counter.lastValue }))
      : [{ scopeKey: config.scope === "DEPARTMENT" ? "SAMPLE" : "ORG", last: null as bigint | null }];

  for (const scope of scopes) {
    let codes: { departmentCode: string | null; divisionCode: string | null } = {
      departmentCode: SAMPLE_CONTEXT.departmentCode ?? null,
      divisionCode: SAMPLE_CONTEXT.divisionCode ?? null,
    };
    if (scope.scopeKey.startsWith("DEPT:")) {
      codes = await resolveDepartmentCodes(prisma, actor.organizationId, scope.scopeKey.slice(5));
    }
    const first =
      input.firstValue != null && scope.scopeKey === "ORG"
        ? input.firstValue
        : scope.last === null
          ? BigInt(config.startValue)
          : scope.last + BigInt(1);
    for (const typeCode of typeCodes) {
      for (let offset = 0; offset < 3; offset += 1) {
        try {
          samples.push(renderReference(config, first + BigInt(offset), { date, typeCode, ...codes }));
        } catch (error) {
          if (error instanceof NumberingError && !warnings.includes(error.message)) warnings.push(error.message);
        }
      }
    }
  }
  if (samples.length > 0) {
    const taken = await prisma.numberIssuance.findMany({
      where: { organizationId: actor.organizationId, reference: { in: samples } },
      select: { reference: true },
    });
    if (taken.length > 0) {
      errors.push(
        `The next references would repeat ones already in the register (${taken
          .map((row) => row.reference)
          .slice(0, 3)
          .join(", ")}). Change the format, or set the next number after publishing so numbering continues past them.`,
      );
    }
  }

  // Another sequence with the same shape issues the same strings.
  const others = await prisma.numberingSequence.findMany({
    where: {
      organizationId: actor.organizationId,
      kind: "OFFICIAL",
      archivedAt: null,
      ...(input.sequenceId ? { id: { not: input.sequenceId } } : {}),
    },
    select: { id: true, name: true },
  });
  const probe = (version: SchemeConfig) => {
    try {
      return renderReference(version, 987654, { date, ...SAMPLE_CONTEXT });
    } catch {
      return null;
    }
  };
  const mine = probe(config);
  for (const other of others) {
    const version = await findEffectiveVersion(prisma, other.id, at);
    if (version && mine && probe(schemeConfigFromRow(version)) === mine) {
      errors.push(
        `This format produces the same references as the ${other.name} sequence. Give it a different prefix or code.`,
      );
    }
  }
  return { errors, warnings, samples: samples.slice(0, 6) };
}

export async function publishDraft(
  actor: Actor,
  sequenceId: string,
  audit: Partial<AuditRequestMetadata>,
): Promise<{ versionNumber: number; scheduled: boolean }> {
  const check = await checkDraftForPublish(actor, sequenceId);
  if (check.errors.length > 0) throw new NumberingError(check.errors[0]!);
  return prisma.$transaction(async (tx) => {
    const draft = await tx.numberingSchemeVersion.findFirst({
      where: { sequenceId, status: "DRAFT", organizationId: actor.organizationId },
    });
    if (!draft) throw new NumberingError("There is no draft to publish.");
    const now = new Date();
    const effectiveFrom = draft.effectiveFrom < now ? now : draft.effectiveFrom;
    const scheduled = effectiveFrom > now;
    if (!scheduled) {
      await tx.numberingSchemeVersion.updateMany({
        where: { sequenceId, status: "PUBLISHED", effectiveFrom: { lte: now } },
        data: { status: "SUPERSEDED" },
      });
    }
    await tx.numberingSchemeVersion.update({
      where: { id: draft.id },
      data: { status: "PUBLISHED", effectiveFrom, publishedAt: now, publishedByUserId: actor.userId },
    });
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: "PUBLISH",
      entityType: "NumberingSequence",
      entityId: sequenceId,
      description: `Published version ${draft.versionNumber} (${draft.pattern})${scheduled ? `, effective ${effectiveFrom.toISOString()}` : ""}`,
      newValues: { versionNumber: draft.versionNumber, pattern: draft.pattern, effectiveFrom: effectiveFrom.toISOString() },
    });
    return { versionNumber: draft.versionNumber, scheduled };
  });
}

export async function discardDraft(actor: Actor, sequenceId: string, audit: Partial<AuditRequestMetadata>) {
  await prisma.$transaction(async (tx) => {
    const draft = await tx.numberingSchemeVersion.findFirst({
      where: { sequenceId, status: "DRAFT", organizationId: actor.organizationId },
    });
    if (!draft) return;
    const published = await tx.numberingSchemeVersion.count({ where: { sequenceId, status: { not: "DRAFT" } } });
    if (published === 0) throw new NumberingError("The first format cannot be discarded; edit it instead.");
    await tx.numberingSchemeVersion.delete({ where: { id: draft.id } });
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: "DISCARD_DRAFT",
      entityType: "NumberingSequence",
      entityId: sequenceId,
      description: `Discarded draft version ${draft.versionNumber}`,
    });
  });
}

/**
 * Sets the next number for the current period and scope: an opening value
 * from a manual register ("last issued EC/2026/048") or a controlled reset.
 * Refused when it would reissue a number already used in that counter or
 * when the next reference already exists in the register.
 */
export async function setNextNumber(
  actor: Actor,
  sequenceId: string,
  input: { scopeKey: string; nextValue: bigint; reason: string },
  audit: Partial<AuditRequestMetadata>,
): Promise<{ periodKey: string; nextReference: string }> {
  const reason = input.reason.trim();
  if (reason.length < 5) throw new NumberingError("Give the reason for setting the number (at least a few words).");
  if (input.nextValue < BigInt(1)) throw new NumberingError("The next number must be at least 1.");

  return prisma.$transaction(async (tx) => {
    const sequence = await tx.numberingSequence.findFirst({
      where: { id: sequenceId, organizationId: actor.organizationId, kind: "OFFICIAL" },
      select: { id: true, name: true },
    });
    if (!sequence) throw new NumberingError("We couldn't find this sequence. It may have been deleted — refresh the page.");
    const now = new Date();
    const version = await findEffectiveVersion(tx, sequenceId, now);
    if (!version) throw new NumberingError("Publish the format before setting the next number.");
    const config = schemeConfigFromRow(version);
    const date = localDateIn(now, actor.timeZone);
    const periodKey = periodKeyFor(date, config);

    let departmentId: string | null = null;
    if (config.scope === "DEPARTMENT") {
      if (!input.scopeKey.startsWith("DEPT:")) throw new NumberingError("Choose the department whose counter you are setting.");
      departmentId = input.scopeKey.slice(5);
    } else if (input.scopeKey !== "ORG") {
      throw new NumberingError("This sequence has one counter for the organisation.");
    }
    const codes = await resolveDepartmentCodes(tx, actor.organizationId, departmentId);

    // Any number may be chosen, including starting again at 1. Numbers still
    // in the register are skipped when references are issued, so the next
    // reference is the first free one from the chosen number.
    const types = await tx.registryReferenceType.findMany({ where: { sequenceId }, select: { code: true } });
    const typeCode = types[0]?.code ?? SAMPLE_CONTEXT.typeCode!;
    let nextValue = input.nextValue;
    let nextReference = renderReference(config, nextValue, { date, typeCode, ...codes });
    for (let attempt = 0; ; attempt += 1) {
      const taken = await tx.numberIssuance.findFirst({
        where: {
          OR: [
            { organizationId: actor.organizationId, reference: nextReference },
            { sequenceId, periodKey, scopeKey: input.scopeKey, sequenceValue: nextValue },
          ],
        },
        select: { id: true },
      });
      if (!taken) break;
      if (attempt >= 10_000) throw new NumberingError("No free number was found from that number. Choose a higher one.");
      nextValue += BigInt(1);
      nextReference = renderReference(config, nextValue, { date, typeCode, ...codes });
    }

    const lastValue = nextValue - BigInt(1);
    const before = await tx.numberingCounter.findUnique({
      where: { sequenceId_periodKey_scopeKey: { sequenceId, periodKey, scopeKey: input.scopeKey } },
    });
    await tx.numberingCounter.upsert({
      where: { sequenceId_periodKey_scopeKey: { sequenceId, periodKey, scopeKey: input.scopeKey } },
      update: { lastValue },
      create: { organizationId: actor.organizationId, sequenceId, periodKey, scopeKey: input.scopeKey, lastValue },
    });
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: "SET_NEXT_NUMBER",
      entityType: "NumberingSequence",
      entityId: sequenceId,
      description: `Next ${sequence.name} reference set to ${nextReference} (${periodKey}, ${input.scopeKey}): ${reason}`,
      oldValues: { lastValue: before?.lastValue?.toString() ?? null },
      newValues: { lastValue: lastValue.toString(), periodKey, scopeKey: input.scopeKey, reason },
    });
    return { periodKey, nextReference };
  });
}

export async function setSequenceActive(
  actor: Actor,
  sequenceId: string,
  active: boolean,
  reason: string,
  audit: Partial<AuditRequestMetadata>,
): Promise<void> {
  const why = reason.trim();
  if (!active && why.length < 5) throw new NumberingError("Give the reason for suspending the sequence.");
  await prisma.$transaction(async (tx) => {
    const sequence = await tx.numberingSequence.findFirst({
      where: { id: sequenceId, organizationId: actor.organizationId, kind: "OFFICIAL" },
      select: { id: true, name: true, isActive: true },
    });
    if (!sequence) throw new NumberingError("We couldn't find this sequence. It may have been deleted — refresh the page.");
    if (sequence.isActive === active) return;
    await tx.numberingSequence.update({ where: { id: sequenceId }, data: { isActive: active, version: { increment: 1 } } });
    await recordAuditEvent(tx, {
      ...audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: MODULE_KEY,
      action: active ? "REACTIVATE" : "SUSPEND",
      entityType: "NumberingSequence",
      entityId: sequenceId,
      description: `${active ? "Reactivated" : "Suspended"} ${sequence.name}${why ? `: ${why}` : ""}`,
    });
  });
}
