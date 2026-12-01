/**
 * Length of service for the record summary rail, e.g. "4 yrs 9 mths",
 * "1 yr", "3 mths", "Less than a month". Whole calendar months, UTC dates.
 */
export function formatTenure(start: Date, now: Date = new Date()): string {
  let months =
    (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - start.getUTCMonth());
  if (now.getUTCDate() < start.getUTCDate()) months -= 1;
  if (months <= 0) return now < start ? "Starts later" : "Less than a month";

  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? "yr" : "yrs"}`);
  if (rest > 0) parts.push(`${rest} ${rest === 1 ? "mth" : "mths"}`);
  return parts.join(" ");
}
