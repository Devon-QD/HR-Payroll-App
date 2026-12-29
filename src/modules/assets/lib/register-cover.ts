/**
 * Cover on a register while someone is away, and the warning when everyone
 * who manages it is leaving. Client-safe and pure.
 */
import { isoDateInTimeZone } from "@/src/lib/today";
import { registerLevelOf, type RegisterGrantFacts } from "@/src/modules/assets/lib/asset-registers";

/** The register this access covers until a date: Manage on one whole register, for one person. */
export function registerCover(grant: RegisterGrantFacts): { groupId: string } | null {
  if (
    grant.effectiveUntil === null ||
    grant.subjectKind !== "user" ||
    grant.organisationWide ||
    grant.delegatedFromGrantId !== null ||
    grant.managementGroupIds.length !== 1 ||
    grant.categoryCodes.length + grant.locationIds.length + grant.departmentIds.length > 0 ||
    registerLevelOf(grant.actions) !== "MANAGE"
  ) {
    return null;
  }
  return { groupId: grant.managementGroupIds[0]! };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Why these dates cannot be used, or null. */
export function coverDatesError(from: string, until: string, today: string): string | null {
  if (!DAY.test(from) || !DAY.test(until) || Number.isNaN(Date.parse(from)) || Number.isNaN(Date.parse(until))) return "Choose the first and last day.";
  if (from < today) return "The first day cannot be before today.";
  if (until < from) return "The last day is before the first day.";
  if (Date.parse(until) - Date.parse(from) > 366 * 24 * 60 * 60 * 1000) return "Cover can last up to a year. For longer, add the person to the register.";
  return null;
}

/**
 * Everyone who manages a register is leaving: who, and the last day anyone is
 * there. Null while someone stays, or when nobody manages it (that is said already).
 */
export function everyManagerLeaving(managers: readonly { name: string; lastDay: string | null }[]): { names: string[]; lastDay: string } | null {
  if (managers.length === 0 || managers.some((manager) => manager.lastDay === null)) return null;
  return { names: managers.map((manager) => manager.name), lastDay: managers.map((manager) => manager.lastDay!).sort().at(-1)! };
}

/**
 * The day an access ends, as chosen. Cover ends with the last moment of a day
 * here; the older form keeps the chosen day itself, as midnight UTC.
 */
export function accessDay(at: string): string {
  return at.endsWith("T00:00:00.000Z") ? at.slice(0, 10) : isoDateInTimeZone(new Date(at));
}
