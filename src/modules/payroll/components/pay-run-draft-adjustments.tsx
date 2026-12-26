"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ChevronRight, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import {
  saveBulkVariableEarnings,
  type PayRunFormState,
} from "@/src/modules/payroll/actions/manage-pay-run";
import type { PayRunPayslipRow } from "@/src/modules/payroll/data/get-pay-runs";
import {
  countDirtyDraftAdjustmentRows,
  DRAFT_ADJUSTMENT_CODES,
  DRAFT_ADJUSTMENT_FULL_LABELS,
  DRAFT_ADJUSTMENT_LABELS,
  draftAdjustmentFieldName,
  effectivePeriodSalary,
  formatDraftAdjustmentAmount,
  formatEmployeeIdentityLabel,
  isDraftAdditionalDeductionLine,
  isDraftPeriodSalaryOverrideLine,
  nextDraftAdjustmentCell,
  readDraftAdjustmentsExpanded,
  writeDraftAdjustmentsExpanded,
  type DraftAdjustmentCode,
} from "@/src/modules/payroll/lib/pay-run-draft-adjustments";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: PayRunFormState = {
  status: "idle",
  message: "",
};

function parseLineAmount(amount: string): number {
  const cleaned = amount.replace(/[^0-9.-]/g, "");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : 0;
}

function amountForCode(
  slip: PayRunPayslipRow,
  code: DraftAdjustmentCode,
): string {
  if (code === "SALARY") {
    const override = slip.lineItems.find((item) =>
      isDraftPeriodSalaryOverrideLine(item),
    );
    const delta = override ? parseLineAmount(override.amount) : 0;
    return formatDraftAdjustmentAmount(
      effectivePeriodSalary(slip.baseSalary, delta),
      { keepZero: true },
    );
  }

  if (code === "ADDITIONAL_DEDUCTION") {
    const line = slip.lineItems.find((item) =>
      isDraftAdditionalDeductionLine(item),
    );
    return formatDraftAdjustmentAmount(line?.amount ?? null);
  }

  const line = slip.lineItems.find(
    (item) => item.code === code && item.lineType === "EARNING",
  );
  return formatDraftAdjustmentAmount(line?.amount ?? null);
}

function focusAdjustmentCell(row: number, col: number) {
  const el = document.querySelector<HTMLInputElement>(
    `input[data-adj-row="${row}"][data-adj-col="${col}"]`,
  );
  if (!el) return;
  el.focus();
  el.select();
}

/**
 * Draft REGULAR pay-run Adjustments grid: period salary, OT / Bonus /
 * Commission, and additional deduction before Calculate all.
 * Collapsible; dense spreadsheet-style keyboard entry.
 */
export function PayRunDraftAdjustments({
  runId,
  currency,
  payslips,
}: {
  runId: string;
  currency: string;
  payslips: PayRunPayslipRow[];
}) {
  const included = useMemo(
    () => payslips.filter((slip) => !slip.isExcluded),
    [payslips],
  );

  const [state, formAction, pending] = useKeepValuesFormAction(
    saveBulkVariableEarnings,
    initialState, { resetOnSuccess: true },
  );
  const [formKey, setFormKey] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [edits, setEdits] = useState<Map<string, string>>(() => new Map());
  const lastHandledState = useRef<PayRunFormState | null>(null);

  useEffect(() => {
    const stored = readDraftAdjustmentsExpanded(runId);
    setExpanded(stored ?? false);
    setHydrated(true);
  }, [runId]);

  useEffect(() => {
    if (!hydrated) return;
    writeDraftAdjustmentsExpanded(runId, expanded);
  }, [expanded, hydrated, runId]);

  const baselines = useMemo(() => {
    const map = new Map<string, string>();
    for (const slip of included) {
      for (const code of DRAFT_ADJUSTMENT_CODES) {
        map.set(
          draftAdjustmentFieldName(code, slip.id),
          amountForCode(slip, code),
        );
      }
    }
    return map;
  }, [included]);

  useEffect(() => {
    if (state.status === "idle") return;
    if (lastHandledState.current === state) return;
    lastHandledState.current = state;

    if (state.status === "error") {
      toast.error(state.message);
      return;
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setEdits(new Map());
      setFormKey((key) => key + 1);
    }
  }, [state]);

  const dirtyRowCount = useMemo(
    () => countDirtyDraftAdjustmentRows(baselines, edits),
    [baselines, edits],
  );

  const onCellValueChange = useCallback((field: string, value: string) => {
    setEdits((prev) => {
      const next = new Map(prev);
      next.set(field, value);
      return next;
    });
  }, []);

  const onCellKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
      if (event.key !== "Tab" && event.key !== "Enter") return;
      const next = nextDraftAdjustmentCell(
        { row, col },
        included.length,
        DRAFT_ADJUSTMENT_CODES.length,
        event.key,
        event.shiftKey,
      );
      if (!next) return;
      event.preventDefault();
      focusAdjustmentCell(next.row, next.col);
    },
    [included.length],
  );

  const payeeLabel =
    included.length === 1 ? "1 payee" : `${included.length} payees`;

  return (
    <section>
      <details
        className="group rounded-xl border border-border bg-card px-5 py-2"
        open={expanded}
        onToggle={(event) => {
          setExpanded(event.currentTarget.open);
        }}
      >
        <summary className="flex cursor-pointer list-none flex-wrap items-center min-h-9 gap-x-3 gap-y-1 rounded-sm py-1 outline-none marker:content-none focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2">
            <ChevronRight
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform",
                expanded && "rotate-90",
              )}
              aria-hidden
            />
            <span className="text-sm font-semibold text-heading">
              Adjustments for this month
            </span>
          </span>
          <span className="text-xs text-muted-foreground">
            {included.length === 0
              ? "No included payees"
              : `${payeeLabel} · Salary, overtime, bonus, commission, deductions (${currency})`}
            {dirtyRowCount > 0 ? (
              <>
                {" "}
                ·{" "}
                <span className="text-foreground">
                  {dirtyRowCount} unsaved
                  {dirtyRowCount === 1 ? " row" : " rows"}
                </span>
              </>
            ) : null}
          </span>
          <span className="ml-auto text-xs font-medium text-muted-foreground">
            {expanded ? "Close" : "Open"}
          </span>
        </summary>

        <div className="mt-3 space-y-3">
          {included.length === 0 ? (
            <HubEmptyState message="Include employees on this run before entering salary overrides, overtime, bonus, commission, or deductions." />
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Edit period salary, variable earnings, or an additional
                deduction for included payees, save, then{" "}
                <span className="font-medium text-foreground">Calculate all</span>{" "}
                to fold them into the paysheet. Salary changes apply to this pay
                run only — the employment contract is unchanged.
              </p>

              <form key={formKey} onSubmit={formAction} className="space-y-3">
                <input type="hidden" name="payRunId" value={runId} />

                <div className="overflow-x-auto">
                  <table className="phone-cards w-full min-w-[44rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border/70 text-xs uppercase tracking-wide text-muted-foreground">
                        <th className="sticky left-0 z-20 bg-card px-2 py-1.5 font-medium">
                          Employee
                        </th>
                        {DRAFT_ADJUSTMENT_CODES.map((code) => (
                          <th
                            key={code}
                            className="px-2 py-1.5 text-right font-medium"
                            title={DRAFT_ADJUSTMENT_FULL_LABELS[code]}
                          >
                            {DRAFT_ADJUSTMENT_LABELS[code]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {included.map((slip, rowIndex) => {
                        const identity = formatEmployeeIdentityLabel(
                          slip.employeeNumber,
                          slip.employeeName,
                        );
                        return (
                          <tr
                            key={slip.id}
                            className="hover:bg-muted/20"
                          >
                            <td className="sticky left-0 z-10 max-w-[14rem] truncate bg-card px-2 py-1 font-medium">
                              <Link
                                href={slip.viewHref}
                                className="truncate text-foreground hover:text-primary hover:underline"
                                title={identity}
                              >
                                {identity}
                              </Link>
                            </td>
                            {DRAFT_ADJUSTMENT_CODES.map((code, colIndex) => {
                              const field = draftAdjustmentFieldName(
                                code,
                                slip.id,
                              );
                              const baseline = amountForCode(slip, code);
                              return (
                                <td key={code} data-label={DRAFT_ADJUSTMENT_FULL_LABELS[code]} className="px-1 py-0.5">
                                  <Input
                                    name={field}
                                    type="text"
                                    inputMode="decimal"
                                    defaultValue={baseline}
                                    placeholder="—"
                                    data-adj-row={rowIndex}
                                    data-adj-col={colIndex}
                                    aria-label={`${DRAFT_ADJUSTMENT_FULL_LABELS[code]} for ${identity}`}
                                    className="h-7 w-full min-w-[4.5rem] border-transparent bg-transparent px-1.5 text-right tabular-nums shadow-none focus-visible:border-ring focus-visible:bg-background"
                                    onFocus={(event) => {
                                      event.currentTarget.select();
                                    }}
                                    onValueChange={(value) => {
                                      onCellValueChange(field, String(value));
                                    }}
                                    onKeyDown={(event) => {
                                      onCellKeyDown(event, rowIndex, colIndex);
                                    }}
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/50 pt-3">
                  <p className="mr-auto text-xs text-muted-foreground">
                    Tab / Enter moves between cells. Blank salary resets to
                    contract base; blank OT / Bonus / Commission / Deduct clears
                    that line.
                  </p>
                  <Button type="submit" size="sm" disabled={pending}>
                    <Save />
                    {pending ? "Saving…" : "Save adjustments"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </details>
    </section>
  );
}

/** @deprecated Use PayRunDraftAdjustments */
export const PayRunBulkVariableEarnings = PayRunDraftAdjustments;
