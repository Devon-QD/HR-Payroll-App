/** A vehicle's odometer, and service due by distance as well as by date. Pure, client-safe. */
import { dueState, everyLabel, type DueState } from "@/src/modules/assets/lib/maintenance";

/** How close, in km, a service counts as "due soon". */
export const DUE_SOON_KM = 500;
export const MOST_KM = 5_000_000;
/** What a new service is set to come back after, unless changed. */
export const USUAL_SERVICE = { everyKm: 5_000, everyMonths: 6 } as const;
export const SERVICE_DISTANCES = [5_000, 7_500, 10_000, 15_000, 20_000] as const;
export const SERVICE_MONTHS = [3, 4, 6, 12] as const;

export const kmText = (km: number) => `${km.toLocaleString("en-US")} km`;

/** "48,200", "48200 km" or 48200 as a whole number of km; null when it is not one. */
export function parseKm(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().replace(/\s*km$/i, "").replace(/[,\s]/g, "");
  if (!/^\d+$/.test(text)) return null;
  const km = Number(text);
  return km <= MOST_KM ? km : null;
}

const RANK = { later: 0, soon: 1, overdue: 2 } as const;

/** Due by date, and by distance where both the target and the odometer are known: whichever comes first. */
export function serviceDue(nextDueOn: string, today: string, nextDueKm: number | null, km: number | null): DueState {
  const byDate = dueState(nextDueOn, today);
  if (nextDueKm === null || km === null) return byDate;
  const left = nextDueKm - km;
  const state = left < 0 ? "overdue" : left <= DUE_SOON_KM ? "soon" : "later";
  if (RANK[state] < RANK[byDate.state] || (state === byDate.state && state !== "later")) return byDate;
  return { state, days: byDate.days, label: left < 0 ? `${kmText(-left)} overdue` : left === 0 ? "Due now" : `Due in ${kmText(left)}` };
}

/** "Every 5,000 km or 6 months". */
export function scheduleText(everyMonths: number, everyKm: number | null): string {
  const time = everyLabel(everyMonths);
  if (everyKm === null) return time;
  return `Every ${kmText(everyKm)} or ${time === "Every month" ? "month" : time === "Every year" ? "year" : time.replace(/^Every /, "")}`;
}

export type Reading = { id: string; km: number; on: string };

/** Why a reading cannot be right against the others, or null. The distance only goes up. */
export function readingProblem(km: number, on: string, others: readonly Reading[]): string | null {
  const before = others.filter((one) => one.on <= on).reduce<Reading | null>((most, one) => (!most || one.km > most.km ? one : most), null);
  const after = others.filter((one) => one.on > on).reduce<Reading | null>((least, one) => (!least || one.km < least.km ? one : least), null);
  if (before && km < before.km) return `It already read ${kmText(before.km)}. Enter that or more, or correct the earlier reading.`;
  if (after && km > after.km) return `It read ${kmText(after.km)} on a later day. Enter that or less, or correct the later reading.`;
  return null;
}

/** Kept by its odometer: the Vehicles category, or one whose details ask for the odometer. */
export function isDriven(codes: readonly string[], fieldKeys: readonly string[]): boolean {
  return codes.some((code) => code === "VEHICLES" || code === "VEHICLE") || fieldKeys.includes("odometer_km");
}
