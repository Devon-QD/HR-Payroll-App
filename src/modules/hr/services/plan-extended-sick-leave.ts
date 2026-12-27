import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrganizationHolidayDatesInRange } from "@/src/modules/hr/data/get-organization-holidays";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getActivatedSickPolicyVersions } from "@/src/modules/hr/data/get-sick-policies";
import type { SickLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import {
  continuesSickCase,
  cumulativeWindowStart,
  meetsMinimumService,
  planSickStages,
  splitSickDays,
  type LeaveDayPortion,
} from "@/src/modules/hr/lib/sick-case";
import { loadServiceStart } from "@/src/modules/hr/services/leave-service";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { resolveSickPolicy, type SickPolicyPerson } from "@/src/modules/hr/lib/sick-policy";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";

type Db = Prisma.TransactionClient | typeof prisma;

const DAY_MS = 86_400_000;
const iso = (value: Date) => value.toISOString().slice(0, 10);

/** Requests that still count (waiting or final), as for the leave rules. */
const LIVE_STATUSES = (
  ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] as const
).filter((status) => isLeaveOverlapBlockingStatus(status));

export type ExtendedSickPlan = {
  /** The open case this request carries on (with or without extended days); null = none. */
  joinCaseId: string | null;
  /** Only when there are extended days. */
  extended: {
    quantity: Prisma.Decimal;
    from: Date;
    /** Policy version a new case starts on (null when joining a case: it keeps its own). */
    openCaseVersionId: string | null;
    evaluation: SickLeaveEvaluation;
  } | null;
  /** One per day of the request (same order); null when nothing is extended. */
  portions: LeaveDayPortion[] | null;
};

export type AssumedSickPerson = SickPolicyPerson & { hireDate: string; payBasis: string; serviceFrom: string };

/** What a sick leave policy can be scoped by, for this person on this contract. */
async function personFacts(db: Db, employeeId: string, contractId: string): Promise<(SickPolicyPerson & { hireDate: string }) | null> {
  const row = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      hireDate: true,
      employmentType: true,
      departmentId: true,
      position: { select: { jobClassificationId: true, locationId: true } },
      contracts: {
        where: { id: contractId },
        select: { contractType: true, departmentId: true, collectiveAgreementId: true, payBasis: true, position: { select: { jobClassificationId: true, locationId: true } } },
      },
    },
  });
  const contract = row?.contracts[0];
  if (!row || !contract) return null;
  const position = contract.position ?? row.position;
  return {
    employeeId: row.id,
    name: `${row.preferredName || row.firstName} ${row.lastName}`.trim(),
    hireDate: iso(row.hireDate),
    employmentType: row.employmentType,
    contractType: contract.contractType,
    departmentId: contract.departmentId ?? row.departmentId,
    jobClassificationId: position?.jobClassificationId ?? null,
    locationId: position?.locationId ?? null,
    collectiveAgreementId: contract.collectiveAgreementId,
  };
}

/**
 * A sick request past its balance: under a sick leave policy that covers the
 * person, the days past it become extended days (pay held until decided);
 * without one it is refused as before. Also finds the open case a sick
 * request carries on. Throws plain-words errors the form shows.
 */
export async function planExtendedSickLeave(input: {
  organizationId: string;
  employeeId: string;
  contractId: string;
  leaveTypeName: string;
  startDate: Date;
  endDate: Date;
  days: readonly { leaveDate: Date; quantity: Prisma.Decimal }[];
  /** What the balance has left; null when the leave type has no balance here. */
  available: Prisma.Decimal | null;
  /** Past the balance is allowed at all (balance needed, no negative balance). */
  mayGoPast: boolean;
  excludeRequestId?: string | null;
  /** Trying a policy on a made-up person: what is not saved anywhere. */
  assumedPerson?: AssumedSickPerson;
}, db: Db = prisma): Promise<ExtendedSickPlan> {
  const requested = input.days.reduce((sum, day) => sum.plus(day.quantity), new Prisma.Decimal(0));
  const pastBalance = input.mayGoPast && input.available != null && requested.gt(input.available);

  const openCases = await db.sickCase.findMany({
    where: { organizationId: input.organizationId, employeeId: input.employeeId, status: { not: "CLOSED" } },
    orderBy: { firstDay: "desc" },
    select: {
      id: true,
      caseNumber: true,
      policyVersionId: true,
      requests: {
        where: { status: { in: [...LIVE_STATUSES] }, ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}) },
        select: { id: true, startDate: true, endDate: true },
      },
    },
  });
  let joinCase: (typeof openCases)[number] | null = null;
  if (openCases.some((row) => row.requests.length > 0)) {
    const rules = await getLeaveRules(input.organizationId, db);
    const holidays = new Set(
      await getOrganizationHolidayDatesInRange({
        organizationId: input.organizationId,
        startDate: new Date(input.startDate.getTime() - 60 * DAY_MS),
        endDate: new Date(input.endDate.getTime() + 60 * DAY_MS),
        db,
      }),
    );
    joinCase =
      openCases.find((row) =>
        continuesSickCase({
          caseRequests: row.requests.map((request) => ({ startDate: iso(request.startDate), endDate: iso(request.endDate) })),
          startDate: iso(input.startDate),
          endDate: iso(input.endDate),
          gap: { days: rules.absenceGapDays, basis: rules.absenceGapBasis },
          holidays,
        }),
      ) ?? null;
  }

  if (!pastBalance) return { joinCaseId: joinCase?.id ?? null, extended: null, portions: null };

  const available = Number(input.available!.toString());
  const split = splitSickDays(
    input.days.map((day) => ({ leaveDate: iso(day.leaveDate), quantity: Number(day.quantity.toString()) })),
    available,
  );
  const extendedFrom = split.extendedFrom!;
  const refusedBase = `The requested leave exceeds the available balance of ${input.available!.toString()} days`;

  const person = input.assumedPerson ?? await personFacts(db, input.employeeId, input.contractId);
  if (!person) throw new Error(`${refusedBase}.`);
  const contract = input.assumedPerson ?? (await db.employmentContract.findUnique({ where: { id: input.contractId }, select: { payBasis: true } }));
  if (contract?.payBasis && contract.payBasis !== "SALARIED") {
    throw new Error(`${refusedBase}. Extended sick leave for daily and hourly paid staff is not available yet.`);
  }

  // A case keeps the policy version it started on; a new case takes the one in force on its first extended day.
  const versions = await getActivatedSickPolicyVersions(input.organizationId, db);
  const chosen = joinCase
    ? versions.find((version) => version.versionId === joinCase.policyVersionId) ??
      (await db.sickPolicyVersion
        .findUnique({ where: { id: joinCase.policyVersionId }, select: { id: true, version: true, rank: true, policyId: true, effectiveFrom: true, policy: { select: { name: true } } } })
        .then((row) => (row ? { versionId: row.id, policyId: row.policyId, policyName: row.policy.name, version: row.version, rank: row.rank, effectiveFrom: row.effectiveFrom ? iso(row.effectiveFrom) : extendedFrom, scopes: [] } : null)))
    : resolveSickPolicy(versions, person, extendedFrom);
  if (!chosen) {
    throw new Error(`${refusedBase}, and no sick leave policy covers ${person.name} for the days past it. HR sets these up in Settings → Leave → Sick leave policies.`);
  }

  const version = await db.sickPolicyVersion.findUniqueOrThrow({
    where: { id: chosen.versionId },
    select: {
      model: true,
      counting: true,
      windowMonths: true,
      minimumServiceMonths: true,
      stages: { orderBy: { sortOrder: "asc" }, select: { name: true, length: true, unit: true, dayBasis: true, payClassId: true, payClass: { select: { name: true } } } },
    },
  });
  const serviceStart = async () => {
    if (input.assumedPerson) return input.assumedPerson.serviceFrom;
    const counting = await loadOrganizationLeaveCounting(db, input.organizationId);
    const from = (await loadServiceStart(db, { id: input.employeeId, hireDate: new Date(`${person.hireDate}T00:00:00.000Z`) }, counting, input.contractId))(new Date(`${extendedFrom}T00:00:00.000Z`));
    return from ? iso(from) : person.hireDate;
  };
  if (!joinCase && version.minimumServiceMonths && !meetsMinimumService(await serviceStart(), extendedFrom, version.minimumServiceMonths)) {
    throw new Error(`${refusedBase}. ${chosen.policyName} needs ${version.minimumServiceMonths} months of service before sick leave can go past the balance.`);
  }

  const extendedDays = input.days
    .map((day, index) => ({ leaveDate: iso(day.leaveDate), quantity: Number(day.quantity.toString()), portion: split.portions[index] }))
    .filter((day) => day.portion === "EXTENDED" && day.quantity > 0);

  let parts: SickLeaveEvaluation["parts"] = [];
  let pastLastStage = 0;
  if (version.model !== "DISCRETIONARY" && version.stages.length > 0) {
    const beforeWhere: Prisma.LeaveRequestDayWhereInput =
      version.counting === "CUMULATIVE" && version.windowMonths
        ? {
            portion: "EXTENDED",
            leaveDate: { gte: new Date(`${cumulativeWindowStart(extendedFrom, version.windowMonths)}T00:00:00.000Z`), lt: new Date(`${extendedFrom}T00:00:00.000Z`) },
            leaveRequest: { employeeId: input.employeeId, status: { in: [...LIVE_STATUSES] }, ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}) },
          }
        : joinCase
          ? { portion: "EXTENDED", leaveRequest: { sickCaseId: joinCase.id, status: { in: [...LIVE_STATUSES] }, ...(input.excludeRequestId ? { id: { not: input.excludeRequestId } } : {}) } }
          : { id: "none" };
    const before = await db.leaveRequestDay.findMany({ where: beforeWhere, select: { leaveDate: true, quantity: true } });
    const plan = planSickStages({
      stages: version.stages.map((stage) => ({ length: Number(stage.length), unit: stage.unit, dayBasis: stage.dayBasis, payClassId: stage.payClassId })),
      before: before.map((day) => ({ leaveDate: iso(day.leaveDate), quantity: Number(day.quantity.toString()) })),
      days: extendedDays,
    });
    parts = plan.parts.map((part) => ({
      stage: part.stageIndex + 1,
      stageName: version.stages[part.stageIndex]!.name,
      from: part.from,
      to: part.to,
      days: part.days,
      payClassName: version.stages[part.stageIndex]!.payClass.name,
    }));
    pastLastStage = plan.pastLastStage;
  } else if (version.model !== "DISCRETIONARY") {
    pastLastStage = split.extendedQuantity;
  }

  return {
    joinCaseId: joinCase?.id ?? null,
    portions: split.portions,
    extended: {
      quantity: new Prisma.Decimal(split.extendedQuantity),
      from: new Date(`${extendedFrom}T00:00:00.000Z`),
      openCaseVersionId: joinCase ? null : chosen.versionId,
      evaluation: {
        extendedQuantity: split.extendedQuantity,
        extendedFrom,
        policyId: chosen.policyId,
        policyName: chosen.policyName,
        policyVersionId: chosen.versionId,
        policyVersion: chosen.version,
        model: version.model,
        counting: version.counting,
        caseAction: joinCase ? "JOIN" : "OPEN",
        caseNumber: joinCase?.caseNumber ?? null,
        parts,
        pastLastStage,
        payHeld: true,
      },
    },
  };
}
