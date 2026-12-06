import { zonedDayStartUtc } from "@/src/modules/registry/data/get-registry";

export { getRegistryViewer } from "@/src/modules/registry/data/registry-access";

/** Effective date (YYYY-MM-DD) → start of that day in the organisation's zone. */
export function zonedDayStartUtcSafe(day: string, timeZone: string): Date | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? zonedDayStartUtc(day, timeZone) : null;
}
