/**
 * What is left to do for one person, and where they are in their employment.
 * The Overview and the Joining and leaving tab both show this list, so they
 * can't disagree. Pure, client-safe.
 */
import { AREAS, isSettled, type RequirementFact } from "@/src/core/lifecycle/requirements";
import { formatDisplayDate } from "@/src/lib/format";
import { isLifecycleTaskOpen } from "@/src/modules/hr/lib/lifecycle-progress";
import { DEFAULT_PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/probation-warning";
import { addDays } from "@/src/modules/hr/lib/probation-plan";
import { hasLeft } from "@/src/modules/hr/lib/registration";

export type ToDo = {
  key: string;
  label: string;
  detail: string | null;
  waitingOn: RequirementFact["waitingOn"];
  /** Where it gets settled. Null when this viewer can't open that screen. */
  href: string | null;
};

export type PersonToDos = {
  /** Counted, and shown on the Overview. */
  left: ToDo[];
  /** Worth knowing, but nothing waits on it. */
  notes: ToDo[];
  /** Already in place. */
  done: ToDo[];
};

type OpenCase = { kind: "onboarding" | "offboarding"; tasks: readonly { status: string; requirementKeys: readonly string[] }[] };

const order = (fact: RequirementFact) => AREAS.indexOf(fact.area);
/** It holds something back, or its day is close. */
const needsDoing = (fact: RequirementFact, soon: string) =>
  fact.gates.length > 0 || (fact.state === "OUTSTANDING" && fact.area === "PROBATION") || (fact.dueOn != null && fact.dueOn <= soon);

export function personToDos(input: {
  employeeId: string;
  today: string;
  leaving: boolean;
  facts: readonly RequirementFact[];
  /** Personal details with nothing in them. */
  missingDetails: readonly string[];
  openCases: readonly OpenCase[];
  canOpen: (href: string) => boolean;
  /** How close a due day counts as "to do": the probation warning setting. */
  warningDays?: number;
}): PersonToDos {
  const soon = addDays(input.today, input.warningDays ?? DEFAULT_PROBATION_WARNING_DAYS);
  const line = (fact: RequirementFact): ToDo => ({
    key: fact.key,
    label: fact.label,
    detail: fact.reason,
    waitingOn: isSettled(fact) ? null : fact.waitingOn,
    href: fact.href && input.canOpen(fact.href) ? fact.href : null,
  });
  const facts = [...input.facts].sort((a, b) => order(a) - order(b));
  // What an open task already asks for is counted with its checklist, once.
  const asked = new Set(input.openCases.flatMap((row) => row.tasks.filter((task) => isLifecycleTaskOpen(task.status)).flatMap((task) => task.requirementKeys)));
  const open = facts.filter((fact) => !isSettled(fact) && !asked.has(fact.key));
  // A preferred name is optional, so going without one is not a gap.
  const details = input.leaving ? [] : input.missingDetails.filter((detail) => detail !== "preferred name");
  return {
    left: [
      ...input.openCases.map(({ kind, tasks }): ToDo => {
        const count = tasks.filter((task) => isLifecycleTaskOpen(task.status)).length;
        return {
          key: `case:${kind}`,
          label: kind === "onboarding" ? "Onboarding checklist" : "Leaving checklist",
          detail: count === 0 ? "Every task is done, and it is still open." : `${count} ${count === 1 ? "task" : "tasks"} left.`,
          waitingOn: null,
          href: `/people/employees/${input.employeeId}/lifecycle#${kind}`,
        };
      }),
      ...open.filter((fact) => needsDoing(fact, soon)).map(line),
      ...(details.length
        ? [{ key: "details:personal", label: "Personal details", detail: `Missing: ${details.join(", ")}.`, waitingOn: null, href: `/people/employees/${input.employeeId}/edit` }]
        : []),
    ],
    notes: open.filter((fact) => !needsDoing(fact, soon)).map(line),
    done: facts.filter(isSettled).map(line),
  };
}

export type PersonStage = { kind: "LEFT" | "LEAVING" | "STARTING" | "JOINING" | "PROBATION" | "WORKING"; title: string; dates: string | null };

/** One plain sentence for where they are now. */
export function personStage(input: {
  today: string;
  employmentStatus: string;
  hireDate: string | null;
  leaving: { lastDay: string | null } | null;
  /** Their open onboarding, if any. */
  joining: { firstDay: string | null } | null;
  probation: { endsOn: string | null; confirmed: boolean } | null;
}): PersonStage {
  const started = input.hireDate ? `Started ${formatDisplayDate(input.hireDate)}` : null;
  if (input.leaving) {
    const { lastDay } = input.leaving;
    return { kind: "LEAVING", title: "Leaving", dates: lastDay ? `Last day ${formatDisplayDate(lastDay)}` : "No last day set" };
  }
  if (hasLeft(input.employmentStatus)) return { kind: "LEFT", title: "No longer works here", dates: null };
  const first = input.joining?.firstDay ?? input.hireDate;
  if (first && first > input.today) return { kind: "STARTING", title: "Starting later", dates: `First day ${formatDisplayDate(first)}` };
  if (input.joining) return { kind: "JOINING", title: "Working, still being onboarded", dates: started };
  const ends = input.probation && !input.probation.confirmed ? input.probation.endsOn : null;
  if (ends && ends >= input.today) return { kind: "PROBATION", title: "Working, on probation", dates: [started, `probation ends ${formatDisplayDate(ends)}`].filter(Boolean).join(" · ") };
  return { kind: "WORKING", title: "Working", dates: started };
}

/** Somebody who started this recently usually needs the whole checklist. */
const NEW_STARTER_DAYS = 90;
export const isNewStarter = (firstDay: string | null, today: string) => firstDay != null && addDays(firstDay, NEW_STARTER_DAYS) >= today;
