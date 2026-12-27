/**
 * What a new organisation needs before its first pay run (Settings → Get set
 * up, and the card on Home until it is done). A step is done when the app
 * finds what it needs; only the statutory rates need somebody to say they
 * looked. Pure and client-safe.
 */
export const SETUP_CHECKLIST_SETTING_CODE = "setup.checklist";

export type SetupStepId =
  | "organisation" | "departments" | "second-person"
  | "leave" | "people" | "managers"
  | "rates" | "filing" | "bank" | "pay-details"
  | "email" | "backups" | "colours";

export type SetupGroupId = "organisation" | "people" | "pay" | "extra";

export const SETUP_GROUPS: readonly { id: SetupGroupId; title: string }[] = [
  { id: "organisation", title: "Your organisation" },
  { id: "people", title: "Your people" },
  { id: "pay", title: "Before your first pay run" },
  { id: "extra", title: "Good to have" },
];

/** Steps an organisation may say it does not need. */
const CAN_SKIP: ReadonlySet<SetupStepId> = new Set(["bank", "email", "backups", "colours"]);

export type SetupMark = { byUserId: string; at: string };
export type SetupChecklistState = {
  ratesChecked: SetupMark | null;
  skipped: Partial<Record<SetupStepId, SetupMark>>;
};

function parseMark(value: unknown): SetupMark | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { byUserId, at } = value as Record<string, unknown>;
  return typeof byUserId === "string" && typeof at === "string" && !Number.isNaN(Date.parse(at)) ? { byUserId, at } : null;
}

export function isSkippableStep(id: unknown): id is SetupStepId {
  return typeof id === "string" && CAN_SKIP.has(id as SetupStepId);
}

export function parseSetupChecklist(value: unknown): SetupChecklistState {
  const root = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const stored = root.skipped && typeof root.skipped === "object" && !Array.isArray(root.skipped) ? root.skipped : {};
  const skipped: SetupChecklistState["skipped"] = {};
  for (const [id, raw] of Object.entries(stored)) {
    const mark = parseMark(raw);
    if (mark && isSkippableStep(id)) skipped[id] = mark;
  }
  return { ratesChecked: parseMark(root.ratesChecked), skipped };
}

export type SetupChange = { kind: "rates"; on: boolean } | { kind: "skip"; step: SetupStepId; on: boolean };

export function applySetupChange(state: SetupChecklistState, change: SetupChange, mark: SetupMark): SetupChecklistState {
  if (change.kind === "rates") return { ...state, ratesChecked: change.on ? mark : null };
  const skipped = { ...state.skipped };
  if (change.on) skipped[change.step] = mark;
  else delete skipped[change.step];
  return { ...state, skipped };
}

export type SetupFacts = {
  /** Null until the administrator has named it. */
  organisationName: string | null;
  departments: number;
  positions: number;
  /** Others who can sign in and prepare or approve people or pay. */
  otherApprovers: string[];
  leaveTypes: number;
  holidays: { year: number; count: number };
  people: number;
  /** People whose position has nobody set above it, the top of the chart left out. */
  withoutManager: number;
  rates: { years: number[]; missing: string[]; year: number };
  ratesCheckedBy: { name: string; on: string } | null;
  filing: { bir: boolean; nis: boolean };
  salaryFileOn: boolean;
  payReady: { ready: number; total: number };
  emailOn: boolean;
  backup: { on: string; offServer: boolean } | null;
  /** The chosen theme's name; null while it is still the standard one. */
  theme: string | null;
};

export type SetupStep = {
  id: SetupStepId;
  group: SetupGroupId;
  title: string;
  done: boolean;
  /** What the app found, or what is missing. */
  found: string;
  why: string;
  go: { label: string; href: string };
  also: { label: string; href: string } | null;
  canCheck: boolean;
  canSkip: boolean;
};

export type SetupChecklist = {
  steps: SetupStep[];
  skipped: { id: SetupStepId; title: string }[];
  done: number;
  total: number;
  next: { id: SetupStepId; title: string } | null;
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (values: readonly (string | number)[]) =>
  values.length < 2 ? values.join("") : `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;

function filingFound({ bir, nis }: SetupFacts["filing"]): string {
  if (bir && nis) return "BIR, PAYE and NIS details are in";
  if (!bir && !nis) return "BIR, PAYE and NIS details are missing";
  return bir ? "NIS number or address is missing" : "BIR or PAYE number is missing";
}

export function buildSetupChecklist(facts: SetupFacts, state: SetupChecklistState): SetupChecklist {
  const { holidays, rates, payReady, people } = facts;
  const ratesIn = rates.missing.length === 0 && rates.years.length > 0;
  type Draft = Omit<SetupStep, "also" | "canCheck" | "canSkip"> & Partial<Pick<SetupStep, "also" | "canCheck">>;
  const drafts: Draft[] = [
    {
      id: "organisation", group: "organisation", title: "Name your organisation",
      done: facts.organisationName !== null,
      found: facts.organisationName ?? "Not named yet",
      why: "The name on the sign-in page, payslips and reports.",
      go: { label: "Open company profile", href: "/administration/organization" },
    },
    {
      id: "departments", group: "organisation", title: "Departments and positions",
      done: facts.departments > 0 && facts.positions > 0,
      found: facts.departments + facts.positions === 0 ? "None yet" : `${count(facts.departments, "department")}, ${count(facts.positions, "position")}`,
      why: "Everyone is placed in a department and a position when you add them.",
      go: { label: "Open departments", href: "/people/structure?tab=structure" },
    },
    {
      id: "second-person", group: "organisation", title: "A second person who can sign in",
      done: facts.otherApprovers.length > 0,
      found: facts.otherApprovers.length === 0
        ? "Only you can prepare and approve"
        : facts.otherApprovers.length <= 2 ? list(facts.otherApprovers) : `${facts.otherApprovers[0]} and ${facts.otherApprovers.length - 1} others`,
      why: "One person prepares and someone else approves. Add them with their email, then give them HR or payroll access in Users & roles. Until then you can approve new people yourself, but nobody can approve pay.",
      go: { label: "Add a person", href: "/people/employees/new" },
      also: { label: "Open users and roles", href: "/administration/access" },
    },
    {
      id: "leave", group: "people", title: "Leave types and public holidays",
      done: facts.leaveTypes > 0 && holidays.count > 0,
      found: facts.leaveTypes + holidays.count === 0
        ? "None yet"
        : `${facts.leaveTypes === 0 ? "No leave types" : count(facts.leaveTypes, "leave type")}, ${holidays.count === 0 ? "no" : holidays.count} ${holidays.count === 1 ? "holiday" : "holidays"} in ${holidays.year}`,
      why: "Vacation, sick and other leave with the days each gives, and the public holidays that are not counted as leave.",
      go: { label: "Open leave types", href: "/people/leave/types" },
      also: { label: "Open public holidays", href: "/people/leave/holidays" },
    },
    {
      id: "people", group: "people", title: "Add your people",
      done: people > 0,
      found: people === 0 ? "Nobody yet" : count(people, "person", "people"),
      why: "Bring everyone in from one file, or add them one at a time. Someone else approves the file before any record is made, or you do while nobody else can.",
      go: { label: "Import from a file", href: "/people/employees/import" },
      also: { label: "Add one person", href: "/people/employees/new" },
    },
    {
      id: "managers", group: "people", title: "Who approves leave",
      done: people > 0 && facts.withoutManager === 0,
      found: people === 0 ? "Waits for your people" : facts.withoutManager === 0 ? "Everyone has a manager" : `${count(facts.withoutManager, "person has", "people have")} no manager set`,
      why: "Each person's leave goes to their manager. The page names every position with nobody above it. Whoever runs the organisation can report to the Chairman.",
      go: { label: "Open reporting lines", href: "/people/structure?tab=attention" },
    },
    {
      id: "rates", group: "pay", title: "Check the PAYE, NIS and health surcharge rates",
      done: ratesIn && facts.ratesCheckedBy !== null,
      found: !ratesIn
        ? `No ${list(rates.missing)} rates for ${rates.year}`
        : facts.ratesCheckedBy ? `Checked by ${facts.ratesCheckedBy.name}, ${facts.ratesCheckedBy.on}` : `Filled in for ${list(rates.years)}, not checked`,
      why: ratesIn
        ? "The rates are already filled in. Compare them once with the Board of Inland Revenue and NIBTT before you pay anyone."
        : "Pay cannot be worked out without them. Add them, then compare them once with the Board of Inland Revenue and NIBTT.",
      go: { label: "See the rates", href: "/payroll/settings" },
      canCheck: ratesIn && facts.ratesCheckedBy === null,
    },
    {
      id: "filing", group: "pay", title: "Employer numbers for filing",
      done: facts.filing.bir && facts.filing.nis,
      found: filingFound(facts.filing),
      why: "They go on TD4s and NIS forms.",
      go: { label: "Add the numbers", href: "/payroll/settings/filing" },
    },
    {
      id: "bank", group: "pay", title: "Paying through the bank",
      done: facts.salaryFileOn,
      found: facts.salaryFileOn ? "Salary file is on" : "Salary file is off",
      why: "The file of salaries your bank takes. Skip it if you pay by cheque or cash.",
      go: { label: "Set up the salary file", href: "/payroll/settings/ach" },
    },
    {
      id: "pay-details", group: "pay", title: "Pay and bank details for each person",
      done: payReady.total > 0 && payReady.ready === payReady.total,
      found: payReady.total === 0 ? "Waits for your people" : `${payReady.ready} of ${payReady.total} ready to be paid`,
      why: "Salary, tax details and bank account. The list names who is missing what.",
      go: { label: "See who is ready", href: "/payroll/salaries" },
    },
    {
      id: "email", group: "extra", title: "Sending email",
      done: facts.emailOn,
      found: facts.emailOn ? "Set up" : "Not set up; people see messages in the app only",
      why: "Needed for emailed payslips and password reset links.",
      go: { label: "Set up email", href: "/administration/notifications/email/setup" },
    },
    {
      id: "backups", group: "extra", title: "Backups",
      done: facts.backup?.offServer === true,
      found: !facts.backup ? "No backup yet" : `Last one ${facts.backup.on}, ${facts.backup.offServer ? "copied off this server" : "kept on this server only"}`,
      why: "Keep a copy somewhere else too, in case this server fails.",
      go: { label: "Open backups", href: "/settings/backups" },
    },
    {
      id: "colours", group: "extra", title: "Your colours",
      done: facts.theme !== null,
      found: facts.theme ?? "Standard look",
      why: "The colours people see in the app and on the sign-in page.",
      go: { label: "Open branding", href: "/administration/appearance" },
    },
  ];
  const all = drafts.map((step): SetupStep => ({ also: null, canCheck: false, ...step, canSkip: !step.done && isSkippableStep(step.id) }));
  // Once a skipped step is set up anyway, it counts as done again.
  const isOff = (step: SetupStep) => !step.done && state.skipped[step.id] !== undefined;
  const steps = all.filter((step) => !isOff(step));
  const needed = steps.filter((step) => step.group !== "extra");
  const next = needed.find((step) => !step.done);
  return {
    steps,
    skipped: all.filter(isOff).map(({ id, title }) => ({ id, title })),
    done: needed.filter((step) => step.done).length,
    total: needed.length,
    next: next ? { id: next.id, title: next.title } : null,
  };
}

/** "Next: add your people". */
export function nextStepText(title: string): string {
  return title.charAt(0).toLowerCase() + title.slice(1);
}
