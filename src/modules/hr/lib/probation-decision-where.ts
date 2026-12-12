import type { Prisma } from "@/generated/prisma/client";
import { PROBATION_DECISIONS_FROM } from "@/src/modules/hr/lib/probation-decision";

/** Contracts with no live "confirm" or "do not continue" decision. */
export const probationUndecidedWhere = {
  probationDecisions: { none: { voidedAt: null, outcome: { in: ["CONFIRM", "END"] } } },
} satisfies Prisma.EmploymentContractWhereInput;

/** Earliest probation end that still asks for a decision. */
export const probationDecisionsFromDate = new Date(`${PROBATION_DECISIONS_FROM}T00:00:00.000Z`);

/** Select that tells whether the appointment was confirmed. */
export const confirmedProbationSelect = {
  where: { voidedAt: null, outcome: "CONFIRM" },
  take: 1,
  select: { decidedOn: true },
} satisfies Prisma.EmploymentContract$probationDecisionsArgs;
