/** Where people are in their employment, and what is still open. Pure, client-safe. */
import { addDays } from "@/src/modules/hr/lib/probation-plan";

export const STAGES = { STARTING: "Starting later", ONBOARDING: "Onboarding", READY: "Ready to start", WORKING: "Working", LEAVING: "Leaving" } as const;
export type Stage = keyof typeof STAGES;

export const ITEM_KINDS = {
  TASK_EMPLOYEE: "Tasks for the employee",
  TASK_OFFICE: "Tasks for a department or HR",
  BLOCKED: "Blocked tasks",
  FAILED: "Automatic steps that failed",
  PAYROLL: "Payroll setup",
  DOCUMENTS: "Missing documents",
  POLICY: "Policies to acknowledge",
  LEAVE_ROUTE: "Leave approval",
  PROBATION: "Probation",
  JOB_CHANGE: "Job changes",
  EQUIPMENT: "Equipment to recover",
} as const;
export type ItemKind = keyof typeof ITEM_KINDS;

export type OverviewItem = {
  key: string;
  kind: ItemKind;
  label: string;
  detail: string | null;
  /** The screen where it gets settled. */
  href: string;
  due: string | null;
  overdue: boolean;
  /** Holds up starting work, or being cleared to leave. */
  urgent: boolean;
  /** Nobody can do it. */
  who: string | null;
};
export type OverviewPerson = {
  id: string; number: string; name: string; stage: Stage;
  /** First day, or last one, when a case or a later start gives it. */
  date: string | null;
  progress: number | null;
  employmentType: string; departmentId: string | null; department: string | null; positionId: string | null; locationId: string | null;
  officerId: string | null; officer: string | null; templateId: string | null;
  items: OverviewItem[];
};

export const FILTER_KEYS = ["stage", "kind", "department", "position", "location", "type", "officer", "template", "due", "first", "query"] as const;
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;
export const DUE_FILTERS = { overdue: "Overdue", "7": "Next 7 days", "30": "Next 30 days" } as const;

/** Only known filters, and only one value of each. */
export function readFilters(params: Record<string, string | string[] | undefined>): Filters {
  return Object.fromEntries(FILTER_KEYS.flatMap((key) => {
    const value = params[key];
    return typeof value === "string" && value && value.length <= 60 ? [[key, value]] : [];
  }));
}

/**
 * Somebody stays in the list when something of theirs is left after the
 * filters. With no filter on the items, an open case shows even with nothing
 * to do now; somebody at work with nothing open never does.
 */
export function filterPeople(people: OverviewPerson[], f: Filters, today: string): OverviewPerson[] {
  const itemFilter = Boolean(f.kind || f.due || f.first);
  const until = f.due === "7" || f.due === "30" ? addDays(today, Number(f.due)) : null;
  const words = (f.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return people.flatMap((p) => {
    if (words.some((w) => !`${p.name} ${p.number}`.toLowerCase().includes(w))) return [];
    if ((f.stage && p.stage !== f.stage) || (f.department && p.departmentId !== f.department) || (f.position && p.positionId !== f.position) || (f.location && p.locationId !== f.location)
      || (f.type && p.employmentType !== f.type) || (f.officer && p.officerId !== f.officer) || (f.template && p.templateId !== f.template)) return [];
    const items = p.items.filter((i) => (!f.kind || i.kind === f.kind) && (!f.first || i.urgent) && (f.due === "overdue" ? i.overdue : !until || i.overdue || (i.due != null && i.due <= until)));
    return items.length || (!itemFilter && p.stage !== "WORKING") ? [{ ...p, items }] : [];
  });
}

/** Overdue first, then what holds somebody up, then the nearest date. */
export const sortItems = (items: OverviewItem[]) => [...items].sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(b.urgent) - Number(a.urgent) || (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.label.localeCompare(b.label));
const ORDER: Record<Stage, number> = { LEAVING: 0, READY: 1, ONBOARDING: 1, STARTING: 2, WORKING: 3 };
export const sortPeople = (people: OverviewPerson[]) => [...people].sort((a, b) =>
  Number(b.items.some((i) => i.overdue)) - Number(a.items.some((i) => i.overdue)) || ORDER[a.stage] - ORDER[b.stage] || (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.name.localeCompare(b.name));
