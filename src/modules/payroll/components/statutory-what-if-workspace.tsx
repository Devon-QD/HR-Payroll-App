"use client";

import { useMemo, useState, useTransition } from "react";
import { Calculator, Download, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { PageAlert } from "@/src/components/ui/page-alert";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatMoney } from "@/src/lib/format";
import { previewStatutoryWhatIf } from "@/src/modules/payroll/actions/run-statutory-what-if";
import type { StatutoryWhatIfOutcome } from "@/src/modules/payroll/data/run-statutory-what-if";
import type { PayeTaxConfigRecord } from "@/src/modules/payroll/lib/paye-contribution";
import {
  payeDraftFromRecord,
  type WhatIfFigures,
  type WhatIfPayeDraft,
} from "@/src/modules/payroll/lib/statutory-what-if";

type Option = { value: string; label: string };

type DraftForm = {
  personalAllowanceAnnual: string;
  nisDeductiblePortion: string;
  approvedDeductionCapAnnual: string;
  brackets: Array<{ upToAmount: string; ratePercent: string }>;
};

function toForm(draft: WhatIfPayeDraft | null): DraftForm {
  return {
    personalAllowanceAnnual: draft ? String(draft.personalAllowanceAnnual) : "",
    nisDeductiblePortion: draft ? String(draft.nisDeductiblePortion) : "",
    approvedDeductionCapAnnual: draft ? String(draft.approvedDeductionCapAnnual) : "",
    brackets: draft
      ? draft.brackets.map((bracket) => ({
          upToAmount: bracket.upToAmount == null ? "" : String(bracket.upToAmount),
          ratePercent: String(bracket.ratePercent),
        }))
      : [{ upToAmount: "", ratePercent: "" }],
  };
}

function payeInEffect(
  configs: PayeTaxConfigRecord[],
  asOf: string | null,
): PayeTaxConfigRecord | null {
  if (!asOf) return null;
  return (
    configs
      .filter(
        (config) =>
          config.isActive &&
          config.effectiveFrom <= asOf &&
          (config.effectiveTo == null || config.effectiveTo >= asOf),
      )
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null
  );
}

const SUMMARY_KEYS: Array<{ key: keyof WhatIfFigures; label: string }> = [
  { key: "paye", label: "PAYE" },
  { key: "nisEmployee", label: "NIS (employee)" },
  { key: "nisEmployer", label: "NIS (employer)" },
  { key: "healthSurcharge", label: "Health Surcharge" },
  { key: "netPay", label: "Net pay" },
];

function deltaClass(value: number): string {
  if (value > 0) return "text-warning-ink";
  if (value < 0) return "text-success";
  return "text-muted-foreground";
}

function signedMoney(value: number): string {
  if (value === 0) return "—";
  return `${value > 0 ? "+" : "−"}${formatMoney(Math.abs(value))}`;
}

export function StatutoryWhatIfWorkspace({
  periods,
  nisVersions,
  healthConfigs,
  payeConfigs,
  perEmployeeVisible,
}: {
  periods: Array<Option & { periodEnd: string }>;
  nisVersions: Option[];
  healthConfigs: Option[];
  payeConfigs: PayeTaxConfigRecord[];
  perEmployeeVisible: boolean;
}) {
  const [periodId, setPeriodId] = useState(periods[0]?.value ?? "");
  const periodEnd =
    periods.find((period) => period.value === periodId)?.periodEnd ?? null;
  const basePaye = useMemo(
    () => payeInEffect(payeConfigs, periodEnd),
    [payeConfigs, periodEnd],
  );
  const [usePayeDraft, setUsePayeDraft] = useState(true);
  const [form, setForm] = useState<DraftForm>(() =>
    toForm(basePaye ? payeDraftFromRecord(basePaye) : null),
  );
  const [nisVersion, setNisVersion] = useState("");
  const [healthConfigId, setHealthConfigId] = useState("");
  const [outcome, setOutcome] = useState<StatutoryWhatIfOutcome | null>(null);
  const [pending, startTransition] = useTransition();
  const [exporting, setExporting] = useState(false);

  function payload() {
    return {
      payrollPeriodId: periodId,
      paye: usePayeDraft
        ? {
            personalAllowanceAnnual: form.personalAllowanceAnnual,
            nisDeductiblePortion: form.nisDeductiblePortion,
            approvedDeductionCapAnnual: form.approvedDeductionCapAnnual,
            brackets: form.brackets.map((row) => ({
              upToAmount: row.upToAmount.trim() === "" ? null : row.upToAmount,
              ratePercent: row.ratePercent,
            })),
          }
        : null,
      nisVersionEffectiveFrom: nisVersion || null,
      healthConfigId: healthConfigId || null,
    };
  }

  function run() {
    startTransition(async () => {
      const result = await previewStatutoryWhatIf(payload());
      setOutcome(result);
      if (!result.ok) toast.error(result.message);
    });
  }

  async function exportXlsx() {
    setExporting(true);
    try {
      const response = await fetch("/payroll/settings/what-if/export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload()),
      });
      if (!response.ok) {
        toast.error((await response.text()) || "Export failed.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        /filename="([^"]+)"/.exec(
          response.headers.get("content-disposition") ?? "",
        )?.[1] ?? "statutory-what-if.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  function updateBracket(index: number, changes: Partial<DraftForm["brackets"][number]>) {
    setForm((current) => ({
      ...current,
      brackets: current.brackets.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...changes } : row,
      ),
    }));
  }

  const result = outcome?.ok ? outcome : null;

  return (
    <SettingsSectionChrome
      title="Statutory what-if"
      description="Try a draft PAYE configuration or a different NIS / Health Surcharge schedule against a pay period. Calculated in memory with the live payroll code — nothing is saved and no payslips change."
      icon={Calculator}
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={exportXlsx}
            disabled={!result || exporting || pending}
          >
            <Download />
            {exporting ? "Exporting…" : "Export XLSX"}
          </Button>
          <Button type="button" onClick={run} disabled={pending || !periodId}>
            <Calculator />
            {pending ? "Calculating…" : "Run what-if"}
          </Button>
        </div>
      }
    >
      <PageAlert severity="information" title="Preview only" className="mb-6">
        Draft settings here are never saved. To adopt them, add a new effective-dated
        configuration under Payroll Settings.
      </PageAlert>

      <section className="grid gap-5 md:grid-cols-3">
        <label className="space-y-2 text-sm font-medium">
          <span>Pay period</span>
          <select
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={periodId}
            onChange={(event) => {
              const nextId = event.target.value;
              const nextEnd =
                periods.find((period) => period.value === nextId)?.periodEnd ?? null;
              const nextBase = payeInEffect(payeConfigs, nextEnd);
              setPeriodId(nextId);
              setForm(toForm(nextBase ? payeDraftFromRecord(nextBase) : null));
              setOutcome(null);
            }}
          >
            {periods.length === 0 ? <option value="">No pay periods</option> : null}
            {periods.map((period) => (
              <option key={period.value} value={period.value}>
                {period.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm font-medium">
          <span>NIS schedule</span>
          <select
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={nisVersion}
            onChange={(event) => setNisVersion(event.target.value)}
          >
            <option value="">Current for the period</option>
            {nisVersions.map((version) => (
              <option key={version.value} value={version.value}>
                {version.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-2 text-sm font-medium">
          <span>Health Surcharge schedule</span>
          <select
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={healthConfigId}
            onChange={(event) => setHealthConfigId(event.target.value)}
          >
            <option value="">Current for the period</option>
            {healthConfigs.map((config) => (
              <option key={config.value} value={config.value}>
                {config.label}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="mt-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeading icon={Calculator}>Draft PAYE configuration</SectionHeading>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={usePayeDraft}
                onChange={(event) => setUsePayeDraft(event.target.checked)}
              />
              Use draft PAYE
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setForm(toForm(basePaye ? payeDraftFromRecord(basePaye) : null))
              }
            >
              <RotateCcw />
              Reset to period&apos;s current
            </Button>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Prefilled from the PAYE configuration in effect at the period end
          {basePaye
            ? ` (${basePaye.versionLabel ?? basePaye.effectiveFrom})`
            : " (none)"}
          . Leaving it unchanged reproduces the live calculation.
        </p>

        <fieldset disabled={!usePayeDraft} className="space-y-4 disabled:opacity-60">
          <div className="grid gap-5 md:grid-cols-3">
            <label className="space-y-2 text-sm font-medium">
              <span>Personal allowance (annual)</span>
              <Input
                inputMode="decimal"
                value={form.personalAllowanceAnnual}
                onChange={(event) =>
                  setForm({ ...form, personalAllowanceAnnual: event.target.value })
                }
              />
            </label>
            <label className="space-y-2 text-sm font-medium">
              <span>NIS deductible portion (0–1)</span>
              <Input
                inputMode="decimal"
                value={form.nisDeductiblePortion}
                onChange={(event) =>
                  setForm({ ...form, nisDeductiblePortion: event.target.value })
                }
              />
            </label>
            <label className="space-y-2 text-sm font-medium">
              <span>Approved deduction cap (annual)</span>
              <Input
                inputMode="decimal"
                value={form.approvedDeductionCapAnnual}
                onChange={(event) =>
                  setForm({ ...form, approvedDeductionCapAnnual: event.target.value })
                }
              />
            </label>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Tax bands (chargeable income)</p>
            {form.brackets.map((row, index) => (
              <div key={index} className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Up to (blank = and above)</span>
                  <Input
                    inputMode="decimal"
                    value={row.upToAmount}
                    onChange={(event) =>
                      updateBracket(index, { upToAmount: event.target.value })
                    }
                  />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>Rate %</span>
                  <Input
                    inputMode="decimal"
                    value={row.ratePercent}
                    onChange={(event) =>
                      updateBracket(index, { ratePercent: event.target.value })
                    }
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove band ${index + 1}`}
                  disabled={form.brackets.length === 1}
                  onClick={() =>
                    setForm({
                      ...form,
                      brackets: form.brackets.filter((_, rowIndex) => rowIndex !== index),
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setForm({
                  ...form,
                  brackets: [...form.brackets, { upToAmount: "", ratePercent: "" }],
                })
              }
            >
              <Plus />
              Add band
            </Button>
          </div>
        </fieldset>
      </section>

      {outcome && !outcome.ok ? (
        <PageAlert severity="error" title="Could not run the what-if" className="mt-8">
          {outcome.message}
        </PageAlert>
      ) : null}

      {result ? (
        <section className="mt-10 space-y-4">
          <SectionHeading icon={Calculator}>
            {`Results — ${result.period.name}`}
          </SectionHeading>
          <p className="text-sm text-muted-foreground">
            {result.result.employeeCount} employees (
            {result.population === "PAY_RUN"
              ? "from the period's pay run, with its pay-run lines"
              : "payroll-ready people; no pay run for this period yet"}
            ), {result.result.changedCount} with a change.
            {result.skippedCount > 0
              ? ` ${result.skippedCount} could not be calculated.`
              : ""}{" "}
            Current: PAYE {result.currentLabels.paye}, NIS {result.currentLabels.nis},
            Health {result.currentLabels.health}. Draft: PAYE {result.draftLabels.paye},
            NIS {result.draftLabels.nis}, Health {result.draftLabels.health}.
          </p>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="phone-cards w-full min-w-[640px] text-sm">
              <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Total</th>
                  <th className="px-3 py-2 text-right font-medium">Current</th>
                  <th className="px-3 py-2 text-right font-medium">Draft</th>
                  <th className="px-3 py-2 text-right font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {SUMMARY_KEYS.map(({ key, label }) => (
                  <tr key={key} className="border-t border-border/60">
                    <td className="px-3 py-2">{label}</td>
                    <td data-label="Current" className="px-3 py-2 text-right tabular-nums">
                      {formatMoney(result.result.totals.current[key])}
                    </td>
                    <td data-label="Draft" className="px-3 py-2 text-right tabular-nums">
                      {formatMoney(result.result.totals.draft[key])}
                    </td>
                    <td data-label="Change"
                      className={`px-3 py-2 text-right tabular-nums ${deltaClass(result.result.totals.delta[key])}`}
                    >
                      {signedMoney(result.result.totals.delta[key])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {result.result.perEmployeeVisible && perEmployeeVisible ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="phone-cards w-full min-w-[880px] text-sm">
                <thead className="bg-muted/40 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Employee</th>
                    <th className="px-3 py-2 text-right font-medium">PAYE now</th>
                    <th className="px-3 py-2 text-right font-medium">PAYE draft</th>
                    <th className="px-3 py-2 text-right font-medium">Δ PAYE</th>
                    <th className="px-3 py-2 text-right font-medium">Δ NIS</th>
                    <th className="px-3 py-2 text-right font-medium">Δ HS</th>
                    <th className="px-3 py-2 text-right font-medium">Net now</th>
                    <th className="px-3 py-2 text-right font-medium">Δ Net</th>
                  </tr>
                </thead>
                <tbody>
                  {result.result.rows.map((row) => (
                    <tr key={row.employeeId} className="border-t border-border/60 align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium">{row.employeeName}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.employeeNumber}
                          {row.workforceCategory !== "EMPLOYEE"
                            ? ` · ${row.workforceCategory.toLowerCase()}`
                            : ""}
                        </div>
                        {row.notes.map((note) => (
                          <div key={note} className="text-xs text-warning-ink">
                            {note}
                          </div>
                        ))}
                      </td>
                      <td data-label="PAYE now" className="px-3 py-2 text-right tabular-nums">
                        {formatMoney(row.current.paye)}
                      </td>
                      <td data-label="PAYE draft" className="px-3 py-2 text-right tabular-nums">
                        {formatMoney(row.draft.paye)}
                      </td>
                      <td data-label="Δ PAYE" className={`px-3 py-2 text-right tabular-nums ${deltaClass(row.delta.paye)}`}>
                        {signedMoney(row.delta.paye)}
                      </td>
                      <td data-label="Δ NIS" className={`px-3 py-2 text-right tabular-nums ${deltaClass(row.delta.nisEmployee)}`}>
                        {signedMoney(row.delta.nisEmployee)}
                      </td>
                      <td data-label="Δ HS" className={`px-3 py-2 text-right tabular-nums ${deltaClass(row.delta.healthSurcharge)}`}>
                        {signedMoney(row.delta.healthSurcharge)}
                      </td>
                      <td data-label="Net now" className="px-3 py-2 text-right tabular-nums">
                        {formatMoney(row.current.netPay)}
                      </td>
                      <td data-label="Δ Net" className={`px-3 py-2 text-right tabular-nums ${deltaClass(-row.delta.netPay)}`}>
                        {signedMoney(row.delta.netPay)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <PageAlert severity="information" title="Per-employee figures hidden">
              Your role can see totals only. Per-employee amounts need salary
              visibility (payroll setup or officer).
            </PageAlert>
          )}
        </section>
      ) : null}
    </SettingsSectionChrome>
  );
}
