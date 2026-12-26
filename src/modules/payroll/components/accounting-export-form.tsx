"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { saveAccountingExport, type AccountingExportState } from "@/src/modules/payroll/actions/save-accounting-export";
import {
  JOURNAL_ACCOUNT_INFO,
  JOURNAL_ACCOUNT_KEYS,
  JOURNAL_DATE_FORMATS,
  MAX_DEDUCTION_RULES,
  type AccountingExportSettings,
} from "@/src/modules/payroll/lib/accounting-export";

const idle: AccountingExportState = { status: "idle", message: "" };

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-destructive">{message}</p> : null;
}

export function AccountingExportForm({ settings, canChange }: { settings: AccountingExportSettings; canChange: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveAccountingExport, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  const errors = state.fieldErrors ?? {};
  const disabled = !canChange || pending;
  const rules = Array.from({ length: MAX_DEDUCTION_RULES }, (_, index) => settings.deductionRules[index] ?? { match: "", code: "", name: "" });

  const accountRow = (key: (typeof JOURNAL_ACCOUNT_KEYS)[number]) => {
    const info = JOURNAL_ACCOUNT_INFO[key];
    const ref = settings.accounts[key];
    return (
      <tr key={key} className="border-b border-border/50 align-top">
        <td className="py-2 pr-3">
          <p className="font-medium text-heading">{info.label}</p>
          <p className="text-xs text-muted-foreground">{info.hint}</p>
        </td>
        <td data-label="Side" className="py-2 pr-3 text-xs text-muted-foreground">{info.side === "debit" ? "Debit" : "Credit"}</td>
        <td data-label="Code" className="w-32 py-2 pr-3">
          <Input name={`${key}.code`} defaultValue={ref.code} disabled={disabled} aria-label={`${info.label} account code`} autoComplete="off" data-testid={`account-${key}-code`} />
          <FieldError message={errors[`${key}.code`]} />
        </td>
        <td data-label="Account name" className="py-2">
          <Input name={`${key}.name`} defaultValue={ref.name} disabled={disabled} aria-label={`${info.label} account name`} autoComplete="off" data-testid={`account-${key}-name`} />
          <FieldError message={errors[`${key}.name`]} />
        </td>
      </tr>
    );
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5" data-testid="accounting-export-form">
      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold text-heading">Accounts</h2>
          <p className="text-xs text-muted-foreground">
            Use the codes and names exactly as they are in your accounting system. QuickBooks matches accounts by name; Xero and the plain CSV by code. Several lines can share one account.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="phone-cards w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Line</th>
                <th className="py-2 pr-3 font-medium">Side</th>
                <th className="py-2 pr-3 font-medium">Code</th>
                <th className="py-2 font-medium">Account name</th>
              </tr>
            </thead>
            <tbody>{JOURNAL_ACCOUNT_KEYS.map(accountRow)}</tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="text-sm font-semibold text-heading">Deductions with their own account</h2>
          <p className="text-xs text-muted-foreground">
            A deduction whose name contains the text (for example &ldquo;Credit Union&rdquo; or &ldquo;Loan&rdquo;) is credited to that account instead of Other deductions. First match wins.
          </p>
        </div>
        <div className="space-y-2">
          {rules.map((rule, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[1fr_8rem_1fr]">
              <div>
                <Input name={`rule.${index}.match`} defaultValue={rule.match} disabled={disabled} placeholder="Deduction name contains…" aria-label={`Rule ${index + 1} text`} autoComplete="off" data-testid={`rule-${index}-match`} />
              </div>
              <div>
                <Input name={`rule.${index}.code`} defaultValue={rule.code} disabled={disabled} placeholder="Code" aria-label={`Rule ${index + 1} account code`} autoComplete="off" data-testid={`rule-${index}-code`} />
                <FieldError message={errors[`rule.${index}.code`]} />
              </div>
              <div>
                <Input name={`rule.${index}.name`} defaultValue={rule.name} disabled={disabled} placeholder="Account name" aria-label={`Rule ${index + 1} account name`} autoComplete="off" data-testid={`rule-${index}-name`} />
                <FieldError message={errors[`rule.${index}.name`]} />
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
        <label className="flex items-start gap-3 text-sm sm:col-span-2">
          <input type="checkbox" name="splitByDepartment" defaultChecked={settings.splitByDepartment} disabled={disabled} className="mt-1 size-4" data-testid="split-by-department" />
          <span>
            <span className="font-medium text-heading">Split expenses by department</span>
            <span className="block text-xs text-muted-foreground">
              Salary, allowance and employer NIS lines are split per department, using the department code (or its name when it has no code) as the cost centre — a Class in QuickBooks, a &ldquo;Department&rdquo; tracking category in Xero. Liabilities stay as one line each.
            </span>
          </span>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-heading">Journal number prefix</span>
          <Input name="journalPrefix" defaultValue={settings.journalPrefix} disabled={disabled} autoComplete="off" />
          <span className="text-xs text-muted-foreground">Monthly journals are numbered PREFIX-YYYY-MM; a single pay run uses its run number.</span>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-heading">Date format in the file</span>
          <select name="dateFormat" defaultValue={settings.dateFormat} disabled={disabled} className="h-9 rounded-lg border border-border bg-card px-2 text-sm">
            {JOURNAL_DATE_FORMATS.map((format) => (
              <option key={format} value={format}>
                {format}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">Pick the same format when importing.</span>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-heading">Xero tax rate</span>
          <Input name="xeroTaxRate" defaultValue={settings.xeroTaxRate} disabled={disabled} autoComplete="off" />
          <span className="text-xs text-muted-foreground">The tax rate name in your Xero organisation for payroll lines (usually no tax).</span>
        </label>
      </section>

      {canChange ? (
        <Button type="submit" disabled={pending} data-testid="accounting-export-save">
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only payroll setup can change these.</p>
      )}
    </form>
  );
}
