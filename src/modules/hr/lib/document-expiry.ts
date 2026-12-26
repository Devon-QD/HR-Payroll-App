/**
 * Reminders for licences, permits, certificates and training that run out.
 * The one rule for when a reminder is due and what it says, shared by the
 * daily job, Expiring documents, Home, To do and the calendar. Client-safe.
 */

/** camelCase on purpose: dotted lower-case codes read as permission codes. */
export const DOCUMENT_REMINDERS_SETTING_CODE = "hr.documentExpiryReminders";

export type DocumentReminderSettings = {
  /** Days before the date of the first reminder. */
  firstDays: number;
  at30: boolean;
  at7: boolean;
  onDay: boolean;
  /** Every 7 days after it ran out, until it is replaced or marked not needed. */
  weekly: boolean;
  person: boolean;
  manager: boolean;
};

export const DEFAULT_DOCUMENT_REMINDERS: DocumentReminderSettings = {
  firstDays: 60,
  at30: true,
  at7: true,
  onDay: true,
  weekly: true,
  person: true,
  manager: false,
};

export const MIN_FIRST_REMINDER_DAYS = 1;
export const MAX_FIRST_REMINDER_DAYS = 365;
/** HR's Home and To do list a document from this many days before. */
export const DOCUMENT_HOME_DAYS = 30;

const SWITCHES = ["at30", "at7", "onDay", "weekly", "person", "manager"] as const;

const validDays = (days: unknown): days is number =>
  typeof days === "number" &&
  Number.isInteger(days) &&
  days >= MIN_FIRST_REMINDER_DAYS &&
  days <= MAX_FIRST_REMINDER_DAYS;

/** Anything missing or out of range falls back to the default for that part. */
export function parseDocumentReminders(value: unknown): DocumentReminderSettings {
  const saved = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const settings = { ...DEFAULT_DOCUMENT_REMINDERS };
  if (validDays(saved.firstDays)) settings.firstDays = saved.firstDays;
  for (const key of SWITCHES) if (typeof saved[key] === "boolean") settings[key] = saved[key];
  return settings;
}

export function readDocumentReminders(
  formData: FormData,
): { ok: true; settings: DocumentReminderSettings } | { ok: false; message: string } {
  const raw = String(formData.get("firstDays") ?? "").trim();
  const firstDays = raw === "" ? Number.NaN : Number(raw);
  if (!validDays(firstDays)) {
    return { ok: false, message: `Enter whole days from ${MIN_FIRST_REMINDER_DAYS} to ${MAX_FIRST_REMINDER_DAYS}.` };
  }
  const on = (key: string) => formData.get(key) === "on";
  return {
    ok: true,
    settings: {
      firstDays,
      at30: on("at30"),
      at7: on("at7"),
      onDay: on("onDay"),
      weekly: on("weekly"),
      person: on("person"),
      manager: on("manager"),
    },
  };
}

/** "60, 30 and 7 days before, on the day, then every week", for the audit trail and messages. */
export function describeDocumentReminders(settings: DocumentReminderSettings): string {
  const before = reminderDaysBefore(settings).filter((days) => days > 0);
  const days =
    before.length === 1
      ? `${before[0]} day${before[0] === 1 ? "" : "s"} before`
      : `${before.slice(0, -1).join(", ")} and ${before.at(-1)} days before`;
  const who = ["HR", ...(settings.person ? ["the person"] : []), ...(settings.manager ? ["their manager"] : [])];
  return [
    days,
    ...(settings.onDay ? ["on the day"] : []),
    ...(settings.weekly ? ["every week after"] : []),
    `to ${who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} and ${who.at(-1)}`}`,
  ].join(", ");
}

/** Days before the date that a reminder falls on, furthest first. */
function reminderDaysBefore(settings: DocumentReminderSettings): number[] {
  return [
    settings.firstDays,
    ...(settings.at30 && settings.firstDays > 30 ? [30] : []),
    ...(settings.at7 && settings.firstDays > 7 ? [7] : []),
    ...(settings.onDay ? [0] : []),
  ];
}

export function addIsoDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function isoDaysUntil(isoDate: string, today: string): number {
  return Math.round((Date.parse(`${isoDate}T00:00:00.000Z`) - Date.parse(`${today}T00:00:00.000Z`)) / 86_400_000);
}

/**
 * The most recent day a reminder was due on, or null when none is yet.
 * A reminder is owed when nothing has been sent on or after this day, so a
 * day the server was off is caught up once, never sent twice.
 */
export function latestReminderDay(expiryDate: string, today: string, settings: DocumentReminderSettings): string | null {
  const left = isoDaysUntil(expiryDate, today);
  if (left < 0 && settings.weekly) {
    const weeks = Math.floor(-left / 7);
    if (weeks >= 1) return addIsoDays(expiryDate, weeks * 7);
  }
  const due = reminderDaysBefore(settings).filter((days) => left <= days);
  return due.length ? addIsoDays(expiryDate, -Math.min(...due)) : null;
}

/** Whether a reminder is owed, given the day of the last one sent. */
export function isReminderOwed(
  expiryDate: string,
  today: string,
  settings: DocumentReminderSettings,
  lastSentDay: string | null,
): boolean {
  const due = latestReminderDay(expiryDate, today, settings);
  return due !== null && (lastSentDay === null || lastSentDay < due);
}

/** Everyday words that read better in lower case inside a sentence. Names and acronyms keep theirs. */
const EVERYDAY = new Set([
  "driver's", "drivers", "driving", "food", "work", "first", "practising", "passport", "permit", "licence", "license",
  "certificate", "residence", "health", "fire", "safety", "security", "forklift", "police", "medical", "professional",
]);

/** "Driver's permit" → "driver's permit"; "CPR certificate" and "Microsoft …" stay as typed. */
export function documentInSentence(name: string): string {
  const text = name.trim();
  const first = text.split(/\s/)[0]!.replaceAll("’", "'").toLowerCase();
  return EVERYDAY.has(first) && !/^\S?[A-Z]{2}/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** "runs out in 24 days", "runs out today", "ran out 7 days ago". */
export function runsOut(daysLeft: number): string {
  if (daysLeft === 0) return "runs out today";
  if (daysLeft === 1) return "runs out tomorrow";
  if (daysLeft === -1) return "ran out yesterday";
  return daysLeft > 0 ? `runs out in ${daysLeft} days` : `ran out ${-daysLeft} days ago`;
}

export type ExpiringGroup = "expired" | "soon" | "later";
export function expiringGroup(daysLeft: number): ExpiringGroup {
  return daysLeft < 0 ? "expired" : daysLeft <= 30 ? "soon" : "later";
}

/** What stops the new date being right, or null. */
export function newExpiryProblem(next: string | null, current: string | null, today: string): string | null {
  if (!next) return "Enter the new expiry date.";
  if (next < today) return "This date has already passed. Enter the date on the new one.";
  if (current && next <= current) return "Enter a date after the old one's.";
  return null;
}

export type DocumentKind = "credential" | "training";
export function isDocumentKind(value: string): value is DocumentKind {
  return value === "credential" || value === "training";
}

/** The person's own page for adding the new copy. */
export function renewHref(kind: DocumentKind, id: string): string {
  return `/me/renew/${kind}/${id}`;
}

/** HR's list, with this document's form open. */
export function expiringListHref(kind: DocumentKind, id: string): string {
  return `/people/documents/expiring?add=${kind}-${id}`;
}

type AboutDocument = { employeeName: string; firstName: string; name: string; employeeVisible: boolean; hasLogin: boolean };

/** "Priya Nanan's work permit runs out", for lists where the date shows beside it. */
export function expiryTitle(document: Pick<AboutDocument, "employeeName" | "name">): string {
  return `${document.employeeName}'s ${documentInSentence(document.name)} runs out`;
}

/** Said beside it on Home and the calendar, so HR knows it is not public. */
export function whoSeesDocument(document: Pick<AboutDocument, "firstName" | "employeeVisible" | "hasLogin">): string {
  return document.employeeVisible && document.hasLogin ? `Only HR and ${document.firstName} see this` : "Only HR sees this";
}
