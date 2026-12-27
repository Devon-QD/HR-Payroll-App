/** Trying a leave policy (Leave Policy Studio, step 7): what is asked and what comes back. Pure and client-safe. */
import { LEAVE_EVENT_LIMITS } from "@/src/modules/hr/lib/leave-event";

export type SimulationInput = {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  /** Null: the terms in force for the person, or none for a made-up one. */
  profileVersionId: string | null;
  subject:
    | { kind: "PERSON"; employeeId: string }
    | {
        kind: "MADE_UP";
        contractStart: string;
        contractEnd: string | null;
        serviceFrom: string;
        monthlySalary: number | null;
        jobClassificationId: string | null;
        employmentType: string;
        /** Whose reporting line to use for the approval route. */
        routeLikeEmployeeId: string | null;
      };
  /** Leave of the same type assumed to be taken already. */
  earlier: { startDate: string; endDate: string } | null;
  hasDocument: boolean;
  event: { eventKindId: string; relationship: string | null; eventDate: string | null } | null;
};

export type SimulationLine = { label: string; text: string; tone?: "ok" | "warn" };

export type SimulationResult = {
  who: string;
  leaveName: string;
  allowed: boolean;
  /** Why it would be refused, in the words the request form uses. */
  problems: string[];
  warnings: string[];
  entitlement: { days: number; from: string; to: string; available: number; after: number | null } | null;
  daysAsked: number | null;
  /** Each rule and why it applied. */
  reasons: SimulationLine[];
  documents: { needed: string[]; why: string[]; when: string | null };
  route: { name: string | null; message: string | null; steps: { label: string; who: string }[] };
  pay: string[];
};

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
/** Longer than any contract or leave here, and short enough to work out quickly. */
const MAX_DAYS = { leave: 400, contract: 366 * 50 };
const span = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Read what was typed. A string is the problem, in plain words. */
export function readSimulation(get: (key: string) => string): SimulationInput | string {
  const orNull = (key: string) => get(key) || null;
  const leaveTypeId = get("leaveTypeId");
  const startDate = get("startDate");
  const endDate = get("endDate");
  if (!leaveTypeId) return "Choose the leave.";
  if (!isDay(startDate) || !isDay(endDate)) return "Enter the first and last day of the leave.";
  if (endDate < startDate) return "The last day can't be before the first day.";
  if (span(startDate, endDate) > MAX_DAYS.leave) return "Try a shorter leave.";
  const earlierStart = get("earlierStart");
  const earlierEnd = get("earlierEnd");
  if (earlierStart || earlierEnd) {
    if (!isDay(earlierStart) || !isDay(earlierEnd) || earlierEnd < earlierStart) return "Check the first and last day of the earlier leave.";
    if (earlierEnd >= startDate) return "The earlier leave must end before this one starts.";
    if (span(earlierStart, earlierEnd) > MAX_DAYS.leave) return "Try a shorter earlier leave.";
  }
  const eventDate = orNull("eventDate");
  if (eventDate && !isDay(eventDate)) return "Enter a real date for the event.";
  const eventKindId = get("eventKindId");
  let subject: SimulationInput["subject"];
  if (get("subject") === "MADE_UP") {
    const contractStart = get("contractStart");
    const contractEnd = orNull("contractEnd");
    const serviceFrom = get("serviceFrom") || contractStart;
    const salary = get("monthlySalary");
    if (!isDay(contractStart)) return "Enter the day the contract starts.";
    if (contractEnd && (!isDay(contractEnd) || contractEnd < contractStart)) return "The contract can't end before it starts.";
    if (contractEnd && span(contractStart, contractEnd) > MAX_DAYS.contract) return "Try a shorter contract.";
    if (span(contractStart, startDate) > MAX_DAYS.contract) return "Choose a contract that starts nearer to the leave.";
    if (!isDay(serviceFrom) || serviceFrom > contractStart) return "Service can't start after the contract does.";
    if (salary && !(Number(salary) >= 0 && Number(salary) <= 999_999_999)) return "Check the monthly salary.";
    subject = { kind: "MADE_UP", contractStart, contractEnd, serviceFrom, monthlySalary: salary ? Number(salary) : null, jobClassificationId: orNull("jobClassificationId"), employmentType: get("employmentType"), routeLikeEmployeeId: orNull("routeLikeEmployeeId") };
  } else {
    if (!get("employeeId")) return "Choose a person, or a made-up one.";
    subject = { kind: "PERSON", employeeId: get("employeeId") };
  }
  return {
    leaveTypeId,
    startDate,
    endDate,
    profileVersionId: orNull("profileVersionId"),
    subject,
    earlier: earlierStart ? { startDate: earlierStart, endDate: earlierEnd } : null,
    hasDocument: get("hasDocument") === "on",
    event: eventKindId ? { eventKindId, relationship: orNull("eventRelationship")?.slice(0, LEAVE_EVENT_LIMITS.relationship) ?? null, eventDate } : null,
  };
}
