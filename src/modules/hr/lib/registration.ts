/**
 * The ways a person is added, and what HR says about their onboarding. Adding
 * someone and starting their onboarding are separate choices; every way ends
 * at the same employee record. Client-safe and pure.
 */
import { REQUIREMENT_CATALOGUE } from "@/src/core/lifecycle/requirement-catalogue";
import { draftValue, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import type { LifecycleTemplateTaskSpec } from "@/src/modules/hr/lib/lifecycle-templates";

export const REGISTRATION_METHODS = ["NEW", "EXISTING", "PARTIAL", "RETURNING", "BULK"] as const;
export type RegistrationMethod = (typeof REGISTRATION_METHODS)[number];

export const METHOD_LABEL: Record<RegistrationMethod, string> = {
  NEW: "New employee",
  EXISTING: "Already works here",
  PARTIAL: "Already works here, some things missing",
  RETURNING: "Worked here before and is coming back",
  BULK: "Imported from a file",
};

export const STANDINGS = ["PREVIOUSLY_ONBOARDED", "BYPASSED", "RETROSPECTIVE_REQUIRED"] as const;
export type Standing = (typeof STANDINGS)[number];

export const STANDING_LABEL: Record<Standing, string> = {
  PREVIOUSLY_ONBOARDED: "Onboarded before, confirmed by HR",
  BYPASSED: "No onboarding needed",
  RETROSPECTIVE_REQUIRED: "Onboarding still needed",
};
/** When payroll is set up. Leaving it never holds up anything else. */
export const PAYROLL_CHOICES = { LATER: "Later", NOW: "Now, let Payroll know", NOT_HERE: "Not paid through this payroll" } as const;
export type PayrollChoice = keyof typeof PAYROLL_CHOICES;
export const parsePayrollChoice = (value: string): PayrollChoice | null => (Object.hasOwn(PAYROLL_CHOICES, value) ? (value as PayrollChoice) : null);

export const NOT_ASSESSED_LABEL = "Not assessed";

const oneOf = <T extends string>(list: readonly T[], value: string | null | undefined): T | null =>
  list.find((item) => item === value) ?? null;

export const parseStanding = (value: string | null | undefined) => oneOf(STANDINGS, value);

/** Null for entries made before the choice existed, and for Board members. */
export function registrationMethod(payload: DraftPayload): RegistrationMethod | null {
  if (draftValue(payload, "workforceCategory") === "BOARD") return null;
  return oneOf(REGISTRATION_METHODS, draftValue(payload, "registrationMethod"));
}

/** They already work here, so their dates are in the past and nothing is sent to them. */
export const alreadyWorksHere = (method: RegistrationMethod | null) =>
  method === "EXISTING" || method === "PARTIAL" || method === "BULK";

const CATALOGUE = REQUIREMENT_CATALOGUE.onboarding;
const FROM_EMPLOYEE = new Set(["assets:receipt", "documents:required", "policies:signatures"]);

export function chosenRequirements(payload: DraftPayload): string[] {
  const raw = payload.requirementKeys;
  const keys = new Set(raw === undefined ? [] : Array.isArray(raw) ? raw : [raw]);
  return CATALOGUE.filter((item) => keys.has(item.key)).map((item) => item.key);
}

/** One task for each thing HR ticked. Each closes when its own module reports it done. */
export function requirementTasks(keys: readonly string[]): LifecycleTemplateTaskSpec[] {
  return CATALOGUE.filter((item) => keys.includes(item.key)).map((item, index) => ({
    code: null,
    taskKey: item.key.replace(":", "_"),
    label: item.label,
    sortOrder: (index + 1) * 10,
    mandatory: true,
    neededBy: "COMPLETION",
    requirementKeys: [item.key],
    ownerKind: FROM_EMPLOYEE.has(item.key) ? "EMPLOYEE" : null,
  }));
}

const LEFT = new Set(["TERMINATED", "RETIRED", "INACTIVE"]);
export const hasLeft = (status: string) => LEFT.has(status);

const NUMBER = /^[A-Za-z0-9][A-Za-z0-9/-]{0,29}$/;

/** What is wrong with the choices particular to the way they are added. */
export function registrationProblems(payload: DraftPayload, today: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const given = draftValue(payload, "registrationMethod");
  const method = registrationMethod(payload);
  if (draftValue(payload, "workforceCategory") === "BOARD") return errors;
  if (given && !method) errors.registrationMethod = "Choose how you are adding this person.";
  if (!method) return errors;

  const hired = draftValue(payload, "hireDate");
  if (alreadyWorksHere(method)) {
    const since = draftValue(payload, "jobStartDate");
    const number = draftValue(payload, "existingNumber");
    if (hired > today) errors.hireDate = "They already work here, so this can't be in the future.";
    if (draftValue(payload, "departmentId") && !since) errors.jobStartDate = "Say since when they have been in this job.";
    else if (since && hired && since < hired) errors.jobStartDate = "This can't be before they were hired.";
    else if (since > today) errors.jobStartDate = "This can't be in the future.";
    if (number && !NUMBER.test(number)) errors.existingNumber = "Use letters, numbers, dashes and slashes, up to 30.";
    const standing = draftValue(payload, "standing");
    if (standing && !parseStanding(standing)) errors.standing = "Choose one of the options.";
  }
  if (method === "PARTIAL" && chosenRequirements(payload).length === 0) {
    errors.requirementKeys = "Tick at least one thing that is missing.";
  }
  if (method === "RETURNING" && !draftValue(payload, "returningEmployeeId")) {
    errors.returningEmployeeId = "Choose who is coming back.";
  }
  const payroll = draftValue(payload, "payrollChoice");
  if (payroll && !parsePayrollChoice(payroll)) errors.payrollChoice = "Choose one of the options.";
  if (payroll === "NOT_HERE" && !draftValue(payload, "payrollNote")) errors.payrollNote = "Say who pays them.";
  if (hasLeft(draftValue(payload, "employmentStatus"))) {
    errors.employmentStatus = "Only someone who works here can be added.";
  }
  return errors;
}

/** What can wait, and what waits with it. Nothing here is guessed or filled in. */
export const LEFT_FOR_LATER: { name: string; label: string; waits: string }[] = [
  { name: "personalEmail", label: "Personal email", waits: "They can't sign in." },
  { name: "dateOfBirth", label: "Date of birth", waits: "Payroll can't apply age rules." },
  { name: "nisNumber", label: "NIS number", waits: "Payroll stays incomplete." },
  { name: "birNumber", label: "BIR number", waits: "Payroll stays incomplete." },
  { name: "idNumber", label: "ID number", waits: "Their file stays incomplete." },
  { name: "emergencyContactName", label: "Emergency contact", waits: "Nobody to call in an emergency." },
  { name: "departmentId", label: "Department", waits: "Leave has no one to approve it." },
  { name: "positionId", label: "Position", waits: "Leave may have no one to approve it." },
];

/** What onboarding comes to for someone, from their cases first and HR's word second. */
export function onboardingStanding(input: {
  cases: readonly { status: string; completedAt: Date | null }[];
  standing: string | null | undefined;
  standingAt: Date | null;
}): { label: string } {
  if (input.cases.some((c) => c.status === "OPEN" || c.status === "READY")) return { label: "In progress" };
  const standing = parseStanding(input.standing);
  const done = input.cases.filter((c) => c.status === "COMPLETED");
  // Onboarding finished since then answers what HR said before it.
  if (standing && !done.some((c) => c.completedAt && input.standingAt && c.completedAt > input.standingAt)) return { label: STANDING_LABEL[standing] };
  return { label: done.length > 0 ? "Completed" : NOT_ASSESSED_LABEL };
}
