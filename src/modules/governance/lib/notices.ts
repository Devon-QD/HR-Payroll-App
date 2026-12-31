/**
 * Which workflow notices are sent, and how. Client-safe.
 * The organisation chooses here; each person chooses in their own notification
 * preferences. A notice somebody cannot do without is always shown in the app.
 */
export const NOTICE_TOPICS = ["TASK_ASSIGNED", "TASK_REMINDER", "TASK_DUE", "TASK_MOVED", "HELD", "EMPLOYEE_OUTCOME", "EMPLOYEE_PROGRESS", "MANAGER_OUTCOME", "DISAGREEMENT", "COVERAGE_REQUEST", "COVERAGE_CHANGED"] as const;
export type NoticeTopic = (typeof NOTICE_TOPICS)[number];

export const NOTICES: { topic: NoticeTopic; label: string; about: string; /** Always shown in the app. */ always?: true }[] = [
  { topic: "TASK_ASSIGNED", label: "New work", about: "To the officer a request has reached, or whoever it was moved to.", always: true },
  { topic: "TASK_DUE", label: "Deadline coming up", about: "To the officer, before a stage's time runs out." },
  { topic: "TASK_REMINDER", label: "Still waiting", about: "To the officer, as often as the stage says." },
  { topic: "TASK_MOVED", label: "No longer with you", about: "To an officer when a request moves to someone else." },
  { topic: "HELD", label: "Nobody can sign", about: "To the people who can choose an officer.", always: true },
  { topic: "EMPLOYEE_OUTCOME", label: "Final decision", about: "To the employee: approved, not approved, returned or cancelled.", always: true },
  { topic: "EMPLOYEE_PROGRESS", label: "Progress", about: "To the employee, and to others a stage is set to tell." },
  { topic: "MANAGER_OUTCOME", label: "Request approved", about: "To HR for leave, Payroll for claims and the Registry for requisitions. HR also hears when approved leave is cancelled.", always: true },
  { topic: "DISAGREEMENT", label: "Appraisal disputes", about: "To HR when an employee disagrees with an appraisal or appeals it." },
  { topic: "COVERAGE_REQUEST", label: "Signing cover needed", about: "When an officer's leave leaves nobody to sign.", always: true },
  { topic: "COVERAGE_CHANGED", label: "Temporary signing authority", about: "When it is given, starts, is about to end or ends." },
];
const ALWAYS = new Set<string>(NOTICES.filter((n) => n.always).map((n) => n.topic));
export const isAlways = (topic: string) => ALWAYS.has(topic);

export const NOTICE_SETTING_CODE = "workflow.notices";
export type NoticeSettings = {
  topics: Record<NoticeTopic, { app: boolean; email: boolean }>;
  /** Hours before a stage's time runs out. */
  warnHours: number;
  /** No more reminders for one piece of work after this many. Null = no limit. */
  maxReminders: number | null;
};

const whole = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Anything missing is on, as it was before there was a choice. */
export function parseNoticeSettings(value: unknown): NoticeSettings {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const topics = (v.topics && typeof v.topics === "object" ? v.topics : {}) as Record<string, { app?: unknown; email?: unknown } | undefined>;
  return {
    topics: Object.fromEntries(NOTICE_TOPICS.map((t) => [t, { app: isAlways(t) || topics[t]?.app !== false, email: topics[t]?.email !== false }])) as NoticeSettings["topics"],
    warnHours: whole(v.warnHours, 1, 240) ?? 24,
    maxReminders: whole(v.maxReminders, 1, 50),
  };
}

/** The personal choice a notice falls under. Null: it has none. */
export function preferenceFor(topic: string, relatedType: string): "leave" | "appraisals" | "my_requests" | null {
  if (topic.startsWith("EMPLOYEE")) return "my_requests";
  if (relatedType.includes("Appraisal")) return "appraisals";
  if (topic.startsWith("TASK") && /Leave|Absence|Sick/.test(relatedType)) return "leave";
  return null;
}

/** Whether one person gets a notice in the app and by email. */
export function channelsFor(settings: NoticeSettings, topic: string, mine: { inApp: boolean; email: boolean } | null): { app: boolean; email: boolean } {
  const org = settings.topics[topic as NoticeTopic] ?? { app: true, email: true };
  return { app: isAlways(topic) || (org.app && mine?.inApp !== false), email: org.email && mine?.email !== false };
}

type Timed = { status: string; dueAt: Date | null; activatedAt: Date | null; remindedAt: Date | null; escalatedAt: Date | null };
/** One warning, inside the last hours. Not when the whole stage is that short, nor just after a reminder. */
export function shouldWarn(task: Timed, warnHours: number, now: Date): boolean {
  if (task.status !== "PENDING" || !task.dueAt || task.escalatedAt || task.dueAt <= now) return false;
  const hour = 3_600_000;
  if (task.dueAt.getTime() - now.getTime() > warnHours * hour) return false;
  if (task.activatedAt && task.dueAt.getTime() - task.activatedAt.getTime() <= warnHours * hour) return false;
  return !task.remindedAt || now.getTime() - task.remindedAt.getTime() >= 12 * hour;
}
