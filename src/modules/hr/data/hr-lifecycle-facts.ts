import { prisma } from "@/lib/prisma";
import type { LifecycleSubject } from "@/src/core/lifecycle/subject";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { formatDisplayDate } from "@/src/lib/format";
import { leaveRouteProblem } from "@/src/modules/hr/data/check-leave-route";
import { getEmployeeFileChecklist } from "@/src/modules/hr/data/get-employee-file-checklist";
import { DUTY_TITLE, OPEN_DUTY } from "@/src/modules/hr/lib/duty-sign-off";
import { summarizeChecklistCompleteness } from "@/src/modules/hr/lib/employee-file-checklist";
import { PROBATION_DECISIONS_FROM } from "@/src/modules/hr/lib/probation-decision";
import { confirmedProbationSelect, probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";

const iso = (value: Date) => value.toISOString().slice(0, 10);
const person = (id: string) => `/people/employees/${id}`;

export type ContractState = {
  status: string;
  startDate: string;
  probationEndDate: string | null;
  confirmed: boolean;
} | null;

export function contractFact(employeeId: string, contract: ContractState, today: string): RequirementFact {
  const active = contract?.status === "ACTIVE";
  const agreed = contract != null && ["APPROVED", "AWAITING_SIGNATURE"].includes(contract.status);
  return {
    key: "employment:contract",
    area: "EMPLOYMENT",
    label: "Employment contract",
    state: active ? "MET" : contract ? "AWAITING_CHECK" : "OUTSTANDING",
    reason: active
      ? null
      : !contract
        ? "There is no current contract."
        : agreed && contract.startDate > today
          ? `Agreed, and starts on ${formatDisplayDate(contract.startDate)}.`
          : "The contract is prepared but not active yet.",
    gates: ["AREA", "FINAL_COMPLETION"],
    waitingOn: "HR",
    href: `${person(employeeId)}/contracts`,
  };
}

export function probationFact(employeeId: string, contract: ContractState, today: string): RequirementFact[] {
  const end = contract?.status === "ACTIVE" ? contract.probationEndDate : null;
  // The same cut-off as Home: older probations are not raised again.
  if (!end || end < PROBATION_DECISIONS_FROM) return [];
  const decided = contract!.confirmed;
  const due = !decided && end < today;
  return [{
    key: "probation:decision",
    area: "PROBATION",
    label: "Probation",
    state: decided ? "MET" : due ? "OUTSTANDING" : "AWAITING_CHECK",
    reason: decided ? "Confirmed." : due ? `Ended on ${formatDisplayDate(end)} with no decision recorded.` : `On probation until ${formatDisplayDate(end)}.`,
    // Being on probation holds nothing back; a missed decision does.
    gates: due ? ["AREA"] : [],
    waitingOn: due ? "HR" : null,
    href: `${person(employeeId)}/contracts`,
    ...(decided ? {} : { dueOn: end }),
  }];
}

async function currentContract(employeeId: string): Promise<ContractState> {
  const row = await prisma.employmentContract.findFirst({
    where: { employeeId, status: { in: ["ACTIVE", "AWAITING_SIGNATURE", "APPROVED", "PENDING_APPROVAL", "DRAFT"] } },
    // The one in force first, else the newest being prepared.
    orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
    select: { status: true, startDate: true, probationEndDate: true, probationDecisions: confirmedProbationSelect },
  });
  return row && {
    status: row.status,
    startDate: iso(row.startDate),
    probationEndDate: row.probationEndDate && iso(row.probationEndDate),
    confirmed: row.probationDecisions.length > 0,
  };
}

/** A duty form still to be signed or confirmed. It holds nothing back. */
export function dutyFacts(open: { id: string; kind: string; status: string; expectedOn: string }[]): RequirementFact[] {
  return open.map((form) => ({
    key: `employment:duty:${form.id}`,
    area: "EMPLOYMENT",
    label: DUTY_TITLE[form.kind === "CONTRACT" ? "CONTRACT" : "LEAVE"],
    state: form.status === "AWAITING_EMPLOYEE" ? "OUTSTANDING" : "AWAITING_CHECK",
    reason: `Expected at work ${formatDisplayDate(form.expectedOn)}. ${form.status === "AWAITING_EMPLOYEE" ? "Not signed." : form.status === "AWAITING_SUPERVISOR" ? "Signed, and waiting for the supervisor." : "Waiting for HR."}`,
    gates: [],
    waitingOn: form.status === "AWAITING_EMPLOYEE" ? "EMPLOYEE" : form.status === "AWAITING_SUPERVISOR" ? "SUPERVISOR" : "HR",
    href: `/me/duty/${form.id}`,
    dueOn: form.expectedOn,
  }));
}

export async function loadEmploymentFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  if (s.leaving) return [];
  const [contract, duty] = await Promise.all([
    currentContract(s.employeeId),
    prisma.dutySignOff.findMany({ where: { employeeId: s.employeeId, status: { in: [...OPEN_DUTY] }, expectedOn: { lte: new Date(`${s.today}T00:00:00.000Z`) } }, orderBy: { expectedOn: "asc" }, select: { id: true, kind: true, status: true, expectedOn: true } }),
  ]);
  return [contractFact(s.employeeId, contract, s.today), ...dutyFacts(duty.map((d) => ({ ...d, expectedOn: iso(d.expectedOn) })))];
}

export async function loadProbationFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  if (s.leaving) return [];
  const [contract, late] = await Promise.all([
    currentContract(s.employeeId),
    prisma.probationReview.findMany({
      where: { completedAt: null, dueOn: { lt: new Date(`${s.today}T00:00:00.000Z`) }, plan: { employeeId: s.employeeId, contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere } } },
      orderBy: { dueOn: "asc" }, select: { label: true, dueOn: true, plan: { select: { contractId: true } } },
    }),
  ]);
  return [...probationFact(s.employeeId, contract, s.today), ...lateReviewFact(s.employeeId, late.map((r) => ({ label: r.label, dueOn: iso(r.dueOn), contractId: r.plan.contractId })))];
}

/** A planned review that is late is said, but holds nothing back. */
export function lateReviewFact(employeeId: string, late: { label: string; dueOn: string; contractId: string }[]): RequirementFact[] {
  if (!late.length) return [];
  return [{
    key: "probation:reviews",
    area: "PROBATION",
    label: "Probation reviews",
    state: "OUTSTANDING",
    reason: `${late.map((r) => r.label).join(", ")}: due on ${formatDisplayDate(late[0]!.dueOn)} and not done.`,
    gates: [],
    waitingOn: "SUPERVISOR",
    href: `${person(employeeId)}/contracts/${late[0]!.contractId}/probation-plan`,
  }];
}

export async function loadPlacementFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  if (s.leaving) return [];
  const seat = await prisma.employeeAssignment.findFirst({
    where: { employeeId: s.employeeId, isCurrent: true },
    select: { positionId: true },
  });
  return [{
    key: "placement:position",
    area: "PLACEMENT",
    label: "Department and position",
    state: seat?.positionId ? "MET" : "OUTSTANDING",
    reason: seat?.positionId ? null : seat ? "They have a department but no position." : "They have not been placed in a department.",
    gates: ["COMMENCE", "AREA", "FINAL_COMPLETION"],
    waitingOn: "HR",
    href: person(s.employeeId),
  }];
}

export async function loadDocumentFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  if (s.leaving) return [];
  const checklist = await getEmployeeFileChecklist(s.employeeId);
  if (!checklist) throw new Error("The employee file could not be read.");
  const summary = summarizeChecklistCompleteness(checklist.items);
  if (summary.totalCount === 0) return [];
  return [{
    key: "documents:required",
    area: "DOCUMENTS",
    label: "Required documents",
    state: summary.isComplete ? "MET" : "OUTSTANDING",
    reason: summary.isComplete ? null : `Missing: ${summary.missingLabels.join(", ")}.`,
    gates: ["AREA", "FINAL_COMPLETION"],
    waitingOn: "EMPLOYEE",
    href: `${person(s.employeeId)}/documents`,
  }];
}

export async function loadLeaveFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  if (s.leaving) return [];
  const [vacation, sick] = await Promise.all(
    (["VACATION", "SICK"] as const).map((category) =>
      leaveRouteProblem({ organizationId: s.organizationId, employeeId: s.employeeId, category }),
    ),
  );
  const fact = (key: string, label: string, problem: string | null): RequirementFact => ({
    key, area: "LEAVE", label,
    state: problem ? "OUTSTANDING" : "MET",
    reason: problem,
    gates: ["AREA", "FINAL_COMPLETION"],
    waitingOn: "HR",
    href: person(s.employeeId),
  });
  return [fact("leave:vacation_route", "Vacation leave approval", vacation), fact("leave:sick_route", "Sick leave approval", sick)];
}

export function accessFact(activeLogin: boolean, leaving: boolean): RequirementFact {
  const base = { area: "ACCESS", href: "/administration/access" } as const;
  return leaving
    ? { ...base, key: "access:closed", label: "Access closed", state: activeLogin ? "OUTSTANDING" : "MET", reason: activeLogin ? "Their login still works." : null, gates: ["AREA", "FINAL_CLEARANCE"], waitingOn: "ICT" }
    : // Some staff never need a login, so this only informs.
      { ...base, key: "access:login", label: "Login", state: activeLogin ? "MET" : "OUTSTANDING", reason: activeLogin ? null : "They have no active login.", gates: [], waitingOn: "ICT" };
}

export async function loadAccessFacts(s: LifecycleSubject): Promise<RequirementFact[]> {
  const logins = await prisma.user.count({ where: { employeeId: s.employeeId, organizationId: s.organizationId, isActive: true } });
  return [accessFact(logins > 0, s.leaving)];
}
