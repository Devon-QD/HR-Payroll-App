/**
 * Statutory changes vs the employee's last posted period, for pay run review.
 *
 * Net-pay variance (`pay-variance.ts`) only flags large swings, so a small
 * PAYE that starts for the first time (e.g. $0.00 → $37.19 at a new tax
 * year) passes unnoticed. These checks flag:
 * - PAYE, NIS or Health Surcharge that started or stopped;
 * - PAYE that moved by at least 25% and at least $10.
 * NIS and Health Surcharge amounts move every month with the number of
 * contribution weeks, so only a start or stop is flagged for them.
 */

import { roundToCents } from "@/src/modules/payroll/lib/money";

export type StatutoryAmounts = {
  paye: number;
  nis: number;
  healthSurcharge: number;
};

const PAYE_CHANGE_RELATIVE = 0.25;
const PAYE_CHANGE_ABSOLUTE = 10;

function money(value: number): string {
  return `$${roundToCents(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function startStop(label: string, prior: number, current: number): string | null {
  const before = roundToCents(prior);
  const now = roundToCents(current);
  if (before === 0 && now > 0) return `${label} started: ${money(before)} → ${money(now)}`;
  if (before > 0 && now === 0) return `${label} stopped: ${money(before)} → ${money(now)}`;
  return null;
}

/** Plain-language lines; empty when nothing notable changed or there is no prior period. */
export function describeStatutoryChanges(
  prior: StatutoryAmounts | null,
  current: StatutoryAmounts,
): string[] {
  if (!prior) return [];
  const lines: string[] = [];

  const paye = startStop("PAYE", prior.paye, current.paye);
  if (paye) {
    lines.push(paye);
  } else {
    const before = roundToCents(prior.paye);
    const now = roundToCents(current.paye);
    const delta = Math.abs(now - before);
    if (before > 0 && delta >= PAYE_CHANGE_ABSOLUTE && delta >= before * PAYE_CHANGE_RELATIVE) {
      lines.push(`PAYE changed: ${money(before)} → ${money(now)}`);
    }
  }

  const nis = startStop("NIS", prior.nis, current.nis);
  if (nis) lines.push(nis);
  const hs = startStop("Health Surcharge", prior.healthSurcharge, current.healthSurcharge);
  if (hs) lines.push(hs);
  return lines;
}
