/**
 * Pictures on the Who's Out calendar: one per month (the strip above the
 * calendar), one per public holiday (the holiday card) and one for a day
 * with nobody away. Every slot has a drawn picture built in; an administrator
 * can upload their own over any of them (Settings → Branding & sign-in page),
 * for example pictures made in Higgsfield.
 *
 * Storage: an index setting (`ui.calendar_art`: the on/off switch and which
 * slots have an upload, with a version each) and one setting per uploaded
 * picture (`ui.calendar_art.<slot>`), so the calendar reads only the small
 * index and each picture loads on its own. Client-safe and pure.
 */

import { detectLogoType, type OrgLogoMime } from "@/src/modules/appearance/lib/org-logo";
import { holidayNameKey } from "@/src/modules/hr/lib/tt-public-holidays";

export const CALENDAR_ART_SETTING_CODE = "ui.calendar_art";
export const CALENDAR_ART_IMAGE_PREFIX = "ui.calendar_art.";
export const CALENDAR_ART_MAX_BYTES = 1024 * 1024;

export const detectCalendarArtType = detectLogoType;

export const MONTH_SLOTS = [
  "month-01",
  "month-02",
  "month-03",
  "month-04",
  "month-05",
  "month-06",
  "month-07",
  "month-08",
  "month-09",
  "month-10",
  "month-11",
  "month-12",
] as const;

/** Trinidad and Tobago public holidays (the keys of ttPublicHolidays), Carnival, and any other day off. */
export const HOLIDAY_ART_KEYS = [
  "new-year",
  "carnival",
  "baptist",
  "good-friday",
  "easter-monday",
  "indian-arrival",
  "corpus-christi",
  "labour",
  "emancipation",
  "independence",
  "republic",
  "divali",
  "eid",
  "christmas",
  "boxing",
  "other",
] as const;
export type HolidayArtKey = (typeof HOLIDAY_ART_KEYS)[number];

export const HOLIDAY_SLOTS = HOLIDAY_ART_KEYS.map((key) => `holiday-${key}` as const);
export const QUIET_SLOT = "quiet" as const;

export type CalendarArtSlot = (typeof MONTH_SLOTS)[number] | (typeof HOLIDAY_SLOTS)[number] | typeof QUIET_SLOT;

export const CALENDAR_ART_SLOTS: readonly CalendarArtSlot[] = [...MONTH_SLOTS, ...HOLIDAY_SLOTS, QUIET_SLOT];

export function isCalendarArtSlot(value: unknown): value is CalendarArtSlot {
  return typeof value === "string" && (CALENDAR_ART_SLOTS as readonly string[]).includes(value);
}

export const HOLIDAY_ART_LABELS: Record<HolidayArtKey, string> = {
  "new-year": "New Year’s Day",
  carnival: "Carnival",
  baptist: "Spiritual Baptist Liberation Day",
  "good-friday": "Good Friday",
  "easter-monday": "Easter Monday",
  "indian-arrival": "Indian Arrival Day",
  "corpus-christi": "Corpus Christi",
  labour: "Labour Day",
  emancipation: "Emancipation Day",
  independence: "Independence Day",
  republic: "Republic Day",
  divali: "Divali",
  eid: "Eid-ul-Fitr",
  christmas: "Christmas Day",
  boxing: "Boxing Day",
  other: "Any other day off",
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function calendarArtSlotLabel(slot: CalendarArtSlot): string {
  if (slot === QUIET_SLOT) return "Nobody away";
  if (slot.startsWith("month-")) return MONTH_NAMES[Number(slot.slice(6)) - 1]!;
  return HOLIDAY_ART_LABELS[slot.slice(8) as HolidayArtKey];
}

export function monthSlot(month: number): CalendarArtSlot {
  return MONTH_SLOTS[Math.min(11, Math.max(0, month - 1))]!;
}

const NAMED: [HolidayArtKey, string][] = (Object.entries(HOLIDAY_ART_LABELS) as [HolidayArtKey, string][])
  .filter(([key]) => key !== "other")
  .map(([key, label]) => [key, holidayNameKey(label)]);

/**
 * The picture for a holiday, from the name HR gave it. Exact names first,
 * then the usual other spellings; anything else gets the general picture.
 */
export function holidayArtKey(name: string): HolidayArtKey {
  const key = holidayNameKey(name);
  const exact = NAMED.find(([, named]) => named === key);
  if (exact) return exact[0];
  if (/carnival|jouvert|jouvay/.test(key)) return "carnival";
  if (/divali|diwali|deepavali/.test(key)) return "divali";
  if (/^eid|eidul/.test(key)) return "eid";
  if (/christmas/.test(key)) return "christmas";
  if (/boxing/.test(key)) return "boxing";
  if (/newyear/.test(key)) return "new-year";
  if (/baptist|shouter/.test(key)) return "baptist";
  if (/goodfriday/.test(key)) return "good-friday";
  if (/easter/.test(key)) return "easter-monday";
  if (/indianarrival|arrival/.test(key)) return "indian-arrival";
  if (/corpus/.test(key)) return "corpus-christi";
  if (/labour|labor/.test(key)) return "labour";
  if (/emancipation/.test(key)) return "emancipation";
  if (/independence/.test(key)) return "independence";
  if (/republic/.test(key)) return "republic";
  return "other";
}

export type CalendarArtIndex = {
  /** Increases on every change. */
  version: number;
  /** Pictures on the calendar at all; on by default. */
  show: boolean;
  /** Slots with an uploaded picture, and that picture's version (for the URL). */
  uploads: Partial<Record<CalendarArtSlot, number>>;
};

export function parseCalendarArtIndex(value: unknown): CalendarArtIndex {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const raw = row.uploads && typeof row.uploads === "object" ? (row.uploads as Record<string, unknown>) : {};
  const uploads: Partial<Record<CalendarArtSlot, number>> = {};
  for (const [slot, version] of Object.entries(raw)) {
    if (isCalendarArtSlot(slot) && typeof version === "number" && Number.isFinite(version)) uploads[slot] = version;
  }
  return {
    version: typeof row.version === "number" ? row.version : 0,
    show: typeof row.show === "boolean" ? row.show : true,
    uploads,
  };
}

export type CalendarArtImage = { mime: OrgLogoMime; data: string };

export function parseCalendarArtImage(value: unknown): CalendarArtImage | null {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const mime = row.mime;
  return (mime === "image/png" || mime === "image/jpeg" || mime === "image/webp") &&
    typeof row.data === "string" &&
    row.data.length > 0
    ? { mime, data: row.data }
    : null;
}

/** The uploaded picture's address, or null when the drawn one shows. */
export function calendarArtUrl(index: CalendarArtIndex, slot: CalendarArtSlot): string | null {
  const version = index.uploads[slot];
  return typeof version === "number" ? `/calendar-art?slot=${slot}&v=${version}` : null;
}
