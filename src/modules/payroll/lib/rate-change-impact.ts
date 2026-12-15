/**
 * Saving a statutory rate (PAYE, NIS, Class Z, Health Surcharge) recalculates
 * every open pay run from the effective date in that tax year, and clears
 * any approval on them. These helpers let the form say so before saving and
 * the list page report what happened afterwards.
 */

import { taxYearFromAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";

export type OpenPayRunForRateChange = {
  id: string;
  runNumber: string;
  periodName: string;
  /** Pay period year: the tax year the cascade matches on. */
  periodYear: number;
  /** Pay period end, YYYY-MM-DD. */
  periodEndKey: string;
  approved: boolean;
};

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The open runs a save with this effective date would recalculate: same tax
 * year, period ending on or after the date (as recalculateAfterTaxChange).
 */
export function payRunsAffectedByRateChange(
  runs: readonly OpenPayRunForRateChange[],
  effectiveFromKey: string,
): OpenPayRunForRateChange[] {
  const key = effectiveFromKey.trim().slice(0, 10);
  if (!DATE_KEY.test(key)) return [];
  const taxYear = taxYearFromAsOfKey(key);
  return runs.filter(
    (run) => run.periodYear === taxYear && run.periodEndKey >= key,
  );
}

function runLabel(run: OpenPayRunForRateChange): string {
  return `${run.runNumber} · ${run.periodName}`;
}

/** Confirm-dialog copy, or null when the save touches no open run. */
export function rateChangeConfirmCopy(
  affected: readonly OpenPayRunForRateChange[],
): { title: string; lines: string[]; approvedCount: number } | null {
  if (affected.length === 0) return null;
  const approvedCount = affected.filter((run) => run.approved).length;
  const plural = affected.length === 1 ? "" : "s";
  return {
    title: `Recalculate ${affected.length} open pay run${plural}?`,
    approvedCount,
    lines: affected.map((run) =>
      run.approved
        ? `${runLabel(run)}: approved. The approval will be cleared and it must be approved again.`
        : `${runLabel(run)}: draft.`,
    ),
  };
}

/** Query string the save action appends to its redirect. */
export function rateChangeResultQuery(result: {
  draftRunsRecalculated: number;
  draftRunsFailed: number;
  approvalsCleared: number;
}): string {
  const params = new URLSearchParams({
    saved: "1",
    recalculated: String(result.draftRunsRecalculated),
    failed: String(result.draftRunsFailed),
    cleared: String(result.approvalsCleared),
  });
  return params.toString();
}

function count(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** Toast text for the list page after a save, or null when there was none. */
export function rateChangeResultMessage(
  params: Pick<URLSearchParams, "get">,
): { tone: "success" | "warning"; text: string } | null {
  if (params.get("saved") !== "1") return null;
  const recalculated = count(params.get("recalculated"));
  const failed = count(params.get("failed"));
  const cleared = count(params.get("cleared"));
  const parts = ["Saved."];
  if (recalculated > 0) {
    parts.push(
      `${recalculated} open pay run${recalculated === 1 ? "" : "s"} recalculated.`,
    );
  }
  if (cleared > 0) {
    parts.push(
      `${cleared} approval${cleared === 1 ? " was" : "s were"} cleared and need${cleared === 1 ? "s" : ""} approving again.`,
    );
  }
  if (failed > 0) {
    parts.push(
      `${failed} pay run${failed === 1 ? "" : "s"} could not be recalculated: open ${failed === 1 ? "it" : "them"} and press Calculate all.`,
    );
  }
  return { tone: failed > 0 || cleared > 0 ? "warning" : "success", text: parts.join(" ") };
}
