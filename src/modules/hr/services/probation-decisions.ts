import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { planStopsDecision, reviewAfterExtension } from "@/src/modules/hr/services/probation-plans";
import { isBoardMember } from "@/src/modules/hr/lib/staff-only";
import {
  PROBATION_OUTCOME_LABELS,
  isEndDue,
  validateProbationAuthority,
  validateProbationDecision,
  type ProbationAuthorityInput,
  type ProbationDecisionInput,
  type ProbationOutcome,
} from "@/src/modules/hr/lib/probation-decision";
import {
  canEditRecord,
  canSeeRecord,
  canUseLinkTarget,
  type RegistryViewer,
} from "@/src/modules/registry/data/registry-access";
import { addLink } from "@/src/modules/registry/services/registry-links";

/**
 * Records what was decided about a probation, in one transaction with its
 * effect on the contract:
 *
 * - CONFIRM: nothing on the contract changes; alerts stop.
 * - EXTEND: the probation end date moves; the old one stays on the decision.
 * - END: the last day is set on the contract at once, so pay runs pro-rate
 *   the final month. The contract stays active until that day has passed,
 *   then closes. The person's own employment status is never changed here:
 *   pay runs skip anyone who is not active, so HR changes it through the exit
 *   process after the final pay.
 */

type Tx = Prisma.TransactionClient;

export type ProbationActor = {
  userId: string | null;
  organizationId: string;
  audit: Partial<AuditRequestMetadata>;
  /** Null when the Registry is off or not available to this person. */
  registry: RegistryViewer | null;
};

export type ProbationResult =
  | { ok: true; message: string; employeeId: string; contractId: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

const CHANGED = "Someone else changed this contract while you were working. Refresh the page, then try again.";
const FINAL: ProbationOutcome[] = ["CONFIRM", "END"];

class Refused extends Error {}

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

const contractSelect = {
  id: true,
  status: true,
  isCurrent: true,
  startDate: true,
  endDate: true,
  probationEndDate: true,
  terminationDate: true,
  terminationReason: true,
  updatedAt: true,
  employee: {
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, workforceCategory: true },
  },
} satisfies Prisma.EmploymentContractSelect;

type ContractRow = Prisma.EmploymentContractGetPayload<{ select: typeof contractSelect }>;

const person = (contract: ContractRow) =>
  `${contract.employee.employeeNumber} — ${contract.employee.firstName} ${contract.employee.lastName}`;

/** Resolves the chosen Registry reference and links it to the contract. */
async function attachRegistryReference(tx: Tx, actor: ProbationActor, recordId: string, contractId: string) {
  const viewer = actor.registry;
  const record = viewer
    ? await tx.registryRecord.findFirst({ where: { id: recordId, organizationId: actor.organizationId } })
    : null;
  if (!viewer || !record || !record.referenceNumber || !canSeeRecord(viewer, record)) {
    throw new Refused("The Registry reference was not found. Type the number instead.");
  }
  const linked = await tx.registryLink.findFirst({
    where: { recordId, targetType: "CONTRACT", targetId: contractId, removedAt: null },
    select: { id: true },
  });
  if (!linked) {
    if (!canEditRecord(viewer, record) || !canUseLinkTarget(viewer, "CONTRACT")) {
      throw new Refused("You cannot link that Registry reference. Type the number instead.");
    }
    await addLink(
      viewer,
      { recordId, targetType: "CONTRACT", targetId: contractId, relation: "AUTHORISES", note: "Probation decision" },
      actor.audit,
      tx,
    );
  }
  return { number: record.referenceNumber, date: record.decisionDate ?? record.recordDate };
}

async function authorityData(tx: Tx, actor: ProbationActor, input: ProbationAuthorityInput, contractId: string) {
  const reference = input.registryRecordId
    ? await attachRegistryReference(tx, actor, input.registryRecordId, contractId)
    : null;
  return {
    authorityType: input.authorityType || null,
    authorityNumber: reference?.number ?? (input.authorityNumber || null),
    authorityDate: input.authorityDate ? day(input.authorityDate) : (reference?.date ?? null),
    registryRecordId: reference ? input.registryRecordId : null,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002");
}

async function guarded(run: () => Promise<ProbationResult>): Promise<ProbationResult> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    if (isUniqueViolation(error)) return { ok: false, message: "A decision is already recorded for this contract." };
    throw error;
  }
}

export async function recordProbationDecision(
  actor: ProbationActor,
  input: ProbationDecisionInput & { contractId: string; contractUpdatedAt: string },
  today: string = todayIsoDate(),
): Promise<ProbationResult> {
  const contract = await prisma.employmentContract.findFirst({
    where: { id: input.contractId, employee: { organizationId: actor.organizationId } },
    select: contractSelect,
  });
  if (!contract || isBoardMember(contract.employee.workforceCategory)) {
    return { ok: false, message: "We couldn't find this contract. It may have been deleted — refresh the page." };
  }
  if (!contract.isCurrent || contract.status !== "ACTIVE") {
    return { ok: false, message: "Only the current contract can have a probation decision." };
  }
  if (!contract.probationEndDate) {
    return { ok: false, message: "This contract has no probation period." };
  }
  if (contract.updatedAt.toISOString() !== input.contractUpdatedAt) return { ok: false, message: CHANGED };

  const fieldErrors = validateProbationDecision(
    input,
    { startDate: iso(contract.startDate)!, endDate: iso(contract.endDate), probationEndDate: iso(contract.probationEndDate) },
    today,
  );
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Check the highlighted fields.", fieldErrors };
  }
  const outcome = input.outcome as ProbationOutcome;
  const planned = await planStopsDecision(contract.id, { userId: actor.userId, outcome, reason: input.reason });
  if (planned) return { ok: false, message: planned.message, fieldErrors: planned.field ? { [planned.field]: planned.message } : undefined };

  return guarded(() =>
    prisma.$transaction(async (tx) => {
      const settled = await tx.employmentProbationDecision.findFirst({
        where: { contractId: contract.id, voidedAt: null, outcome: { in: FINAL } },
        select: { id: true },
      });
      if (settled) throw new Refused("A decision is already recorded for this contract. Withdraw it first to change it.");

      // Claims the row for every outcome, so two open forms cannot both save.
      const claimed = await tx.employmentContract.updateMany({
        where: { id: contract.id, isCurrent: true, status: "ACTIVE", updatedAt: contract.updatedAt },
        data: {
          updatedAt: new Date(),
          ...(outcome === "EXTEND" ? { probationEndDate: day(input.newProbationEndDate) } : {}),
          ...(outcome === "END"
            ? { terminationDate: day(input.lastWorkingDay), terminationReason: input.reason }
            : {}),
        },
      });
      if (claimed.count !== 1) throw new Refused(CHANGED);

      const decision = await tx.employmentProbationDecision.create({
        data: {
          contractId: contract.id,
          outcome,
          decidedOn: day(today),
          previousProbationEndDate: contract.probationEndDate,
          newProbationEndDate: outcome === "EXTEND" ? day(input.newProbationEndDate) : null,
          lastWorkingDay: outcome === "END" ? day(input.lastWorkingDay) : null,
          reason: input.reason || null,
          decidedByUserId: actor.userId,
          ...(await authorityData(tx, actor, input, contract.id)),
        },
      });
      await recordAuditEvent(tx, {
        ...actor.audit,
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "hr",
        action: "PROBATION_DECISION",
        entityType: "EmploymentContract",
        entityId: contract.id,
        description: `${PROBATION_OUTCOME_LABELS[outcome]} recorded for ${person(contract)}.`,
        oldValues: { probationEndDate: iso(contract.probationEndDate), terminationDate: iso(contract.terminationDate) },
        newValues: {
          decisionId: decision.id,
          outcome,
          probationEndDate: outcome === "EXTEND" ? input.newProbationEndDate : iso(contract.probationEndDate),
          lastWorkingDay: outcome === "END" ? input.lastWorkingDay : null,
          reason: decision.reason,
          authorityType: decision.authorityType,
          authorityNumber: decision.authorityNumber,
        },
      });

      if (outcome === "EXTEND") await reviewAfterExtension(tx, contract.id, decision.id, input.newProbationEndDate, today);

      const closedNow = outcome === "END" && isEndDue(input.lastWorkingDay, today);
      if (closedNow) await closeAfterProbation(tx, decision.id, actor);
      const name = `${contract.employee.firstName} ${contract.employee.lastName}`;
      return {
        ok: true as const,
        employeeId: contract.employee.id,
        contractId: contract.id,
        message:
          outcome === "CONFIRM"
            ? `${name}'s appointment is confirmed.`
            : outcome === "EXTEND"
              ? `${name}'s probation is extended.`
              : closedNow
                ? `${name}'s contract is closed.`
                : `${name}'s last day is recorded. The contract closes after it.`,
      };
    }),
  );
}

/** Adds or changes the authority on a live decision. */
export async function updateProbationAuthority(
  actor: ProbationActor,
  input: ProbationAuthorityInput & { decisionId: string },
  today: string = todayIsoDate(),
): Promise<ProbationResult> {
  const fieldErrors = validateProbationAuthority(input, today);
  if (!input.authorityType && !fieldErrors.authorityType) fieldErrors.authorityType = "Choose what kind of authority this is.";
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Check the highlighted fields.", fieldErrors };
  }
  return guarded(() =>
    prisma.$transaction(async (tx) => {
      const decision = await tx.employmentProbationDecision.findFirst({
        where: { id: input.decisionId, voidedAt: null, contract: { employee: { organizationId: actor.organizationId } } },
        include: { contract: { select: contractSelect } },
      });
      if (!decision) throw new Refused("The decision was not found, or it was withdrawn.");
      const data = await authorityData(tx, actor, input, decision.contractId);
      await tx.employmentProbationDecision.update({ where: { id: decision.id }, data });
      await recordAuditEvent(tx, {
        ...actor.audit,
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "EmploymentContract",
        entityId: decision.contractId,
        description: `Authority for the probation decision updated for ${person(decision.contract)}.`,
        oldValues: {
          authorityType: decision.authorityType,
          authorityNumber: decision.authorityNumber,
          authorityDate: iso(decision.authorityDate),
        },
        newValues: {
          authorityType: data.authorityType,
          authorityNumber: data.authorityNumber,
          authorityDate: iso(data.authorityDate),
        },
      });
      return {
        ok: true as const,
        message: "Authority saved.",
        employeeId: decision.contract.employee.id,
        contractId: decision.contractId,
      };
    }),
  );
}

/**
 * Withdraws the latest live decision (recorded in error). The row stays with
 * who withdrew it and why; the contract goes back to what it was, unless the
 * date has been changed by hand since.
 */
export async function withdrawProbationDecision(
  actor: ProbationActor,
  input: { decisionId: string; reason: string },
): Promise<ProbationResult> {
  const reason = input.reason.trim().slice(0, 2000);
  if (reason.length < 5) {
    return { ok: false, message: "Give the reason for withdrawing it.", fieldErrors: { voidReason: "Give the reason for withdrawing it." } };
  }
  return guarded(() =>
    prisma.$transaction(async (tx) => {
      const decision = await tx.employmentProbationDecision.findFirst({
        where: { id: input.decisionId, voidedAt: null, contract: { employee: { organizationId: actor.organizationId } } },
        include: { contract: { select: contractSelect } },
      });
      if (!decision) throw new Refused("The decision was not found, or it was already withdrawn.");
      if (decision.appliedAt) {
        throw new Refused("The contract has already closed under this decision, so it cannot be withdrawn.");
      }
      const newer = await tx.employmentProbationDecision.findFirst({
        where: { contractId: decision.contractId, voidedAt: null, createdAt: { gt: decision.createdAt } },
        select: { id: true },
      });
      if (newer) throw new Refused("Withdraw the later decision first.");

      const claimed = await tx.employmentProbationDecision.updateMany({
        where: { id: decision.id, voidedAt: null, appliedAt: null },
        data: { voidedAt: new Date(), voidedByUserId: actor.userId, voidReason: reason },
      });
      if (claimed.count !== 1) throw new Refused("The decision was already withdrawn.");

      // The review the extension added goes with it, unless it was already done.
      await tx.probationReview.deleteMany({ where: { decisionId: decision.id, completedAt: null } });

      const { contract } = decision;
      const restoreDate =
        decision.outcome === "EXTEND" && iso(contract.probationEndDate) === iso(decision.newProbationEndDate);
      const clearLastDay =
        decision.outcome === "END" &&
        contract.status === "ACTIVE" &&
        iso(contract.terminationDate) === iso(decision.lastWorkingDay);
      if (restoreDate || clearLastDay) {
        await tx.employmentContract.update({
          where: { id: contract.id },
          data: {
            ...(restoreDate ? { probationEndDate: decision.previousProbationEndDate } : {}),
            ...(clearLastDay ? { terminationDate: null, terminationReason: null } : {}),
          },
        });
      }
      await recordAuditEvent(tx, {
        ...actor.audit,
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "hr",
        action: "PROBATION_WITHDRAW",
        entityType: "EmploymentContract",
        entityId: contract.id,
        description: `Probation decision withdrawn for ${person(contract)}.`,
        oldValues: {
          decisionId: decision.id,
          outcome: decision.outcome,
          probationEndDate: iso(contract.probationEndDate),
          terminationDate: iso(contract.terminationDate),
        },
        newValues: {
          reason,
          probationEndDate: iso(restoreDate ? decision.previousProbationEndDate : contract.probationEndDate),
          terminationDate: clearLastDay ? null : iso(contract.terminationDate),
        },
      });
      return {
        ok: true as const,
        message: "Decision withdrawn. A new one can be recorded.",
        employeeId: contract.employee.id,
        contractId: contract.id,
      };
    }),
  );
}

/** Closes the contract of one due "do not continue" decision, once. */
async function closeAfterProbation(
  tx: Tx,
  decisionId: string,
  actor: Pick<ProbationActor, "userId" | "audit">,
): Promise<boolean> {
  const claimed = await tx.employmentProbationDecision.updateMany({
    where: { id: decisionId, outcome: "END", voidedAt: null, appliedAt: null },
    data: { appliedAt: new Date() },
  });
  if (claimed.count !== 1) return false;
  const decision = await tx.employmentProbationDecision.findUniqueOrThrow({
    where: { id: decisionId },
    include: { contract: { select: { ...contractSelect, employee: { select: { ...contractSelect.employee.select, organizationId: true } } } } },
  });
  const { contract } = decision;
  // Already closed by hand or by its end date: only the decision is settled.
  if (!contract.isCurrent || contract.status !== "ACTIVE") return false;
  await tx.employmentContract.update({
    where: { id: contract.id },
    data: {
      status: "TERMINATED",
      isCurrent: false,
      endDate: contract.endDate ?? decision.lastWorkingDay,
      terminationDate: decision.lastWorkingDay,
      terminationReason: decision.reason,
    },
  });
  await recordAuditEvent(tx, {
    ...actor.audit,
    userId: actor.userId,
    organizationId: contract.employee.organizationId,
    moduleKey: "hr",
    action: "CLOSE",
    entityType: "EmploymentContract",
    entityId: contract.id,
    description: `Closed employment contract for ${person(contract)} after the last working day in the probation decision.`,
    oldValues: { status: contract.status, isCurrent: true, endDate: iso(contract.endDate) },
    newValues: { status: "TERMINATED", isCurrent: false, terminationDate: iso(decision.lastWorkingDay), decisionId },
  });
  return true;
}

/** Daily job (and on opening an employee): closes contracts whose last day has passed. */
export async function closeEndedProbationContracts(
  employeeId?: string,
  today: string = todayIsoDate(),
): Promise<{ closed: number }> {
  const due = await prisma.employmentProbationDecision.findMany({
    where: {
      outcome: "END",
      voidedAt: null,
      appliedAt: null,
      lastWorkingDay: { lt: day(today) },
      ...(employeeId ? { contract: { employeeId } } : {}),
    },
    select: { id: true },
  });
  let closed = 0;
  for (const { id } of due) {
    if (await prisma.$transaction((tx) => closeAfterProbation(tx, id, { userId: null, audit: {} }))) closed += 1;
  }
  return { closed };
}
