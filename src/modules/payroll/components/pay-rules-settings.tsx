"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useChange } from "@/src/modules/governance/components/use-change";
import { deletePayRulesVersion, savePayRulesVersion } from "@/src/modules/payroll/actions/manage-pay-rules";
import {
  LEAVE_PAY_LABEL,
  LEAVE_PAY_METHODS,
  PART_MONTH_LABEL,
  PART_MONTH_METHODS,
  DEDUCTION_LIMIT_LABEL,
  DEDUCTION_LIMIT_METHODS,
  PAYE_REFUND_LABEL,
  PAYE_REFUND_METHODS,
  BACK_PAY_LABEL,
  BACK_PAY_METHODS,
  type BackPayMethod,
  BONUS_TAX_LABEL,
  BONUS_TAX_METHODS,
  MID_YEAR_PAYE_LABEL,
  MID_YEAR_PAYE_METHODS,
  NIS_CLASS_LABEL,
  NIS_CLASS_METHODS,
  NIS_ESTIMATE_LABEL,
  NIS_ESTIMATE_METHODS,
  NIS_WEEK_LABEL,
  NIS_WEEK_METHODS,
  UNPAID_LEAVE_TAX_LABEL,
  UNPAID_LEAVE_TAX_METHODS,
  UNPAID_LEAVE_LABEL,
  UNPAID_LEAVE_METHODS,
  SALARIED_HOURLY_LABEL,
  SALARIED_HOURLY_METHODS,
  leavePayText,
  payRulesOn,
  salariedHourlyRate,
  salariedHourlyText,
  weekdaysInMonth,
  type LeavePayMethod,
  type PartMonthMethod,
  type DeductionLimitMethod,
  type PayeRefundMethod,
  type PayRulesVersion,
  type UnpaidLeaveMethod,
  type SalariedHourlyMethod,
} from "@/src/modules/payroll/lib/pay-rules";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const LABEL = "text-sm font-medium";
const money = (value: number) => formatMoney(value, { currency: "TTD" });

type Draft = {
  from: string;
  source: string;
  salariedHourly: SalariedHourlyMethod;
  monthlyHours: string;
  leavePay: LeavePayMethod;
  averageWeeks: string;
  partMonth: PartMonthMethod;
  unpaidLeave: UnpaidLeaveMethod;
  unpaidLeaveAllowances: boolean;
  payeRefund: PayeRefundMethod;
  backPay: BackPayMethod;
  unpaidLeaveTax: PayRulesVersion["unpaidLeaveTax"];
  midYearPaye: PayRulesVersion["midYearPaye"];
  bonusTax: PayRulesVersion["bonusTax"];
  nisEstimate: PayRulesVersion["nisEstimate"];
  nisWeeks: PayRulesVersion["nisWeeks"];
  nisClass: PayRulesVersion["nisClass"];
  filingDueDay: string;
  td4Due: string;
  longDayHours: string;
  nisSickWaitingDays: string;
  nisSickBenefitPercent: string;
  nisSickClaimDays: string;
  gratuityReminderDays: string;
  travelLimit: string;
  deductionLimit: DeductionLimitMethod;
  deductionLimitPercent: string;
  deductionMinimumNet: string;
  severance: {
    minimumMonths: string;
    bands: Array<{ fromYear: string; weeks: string; monthShare: string }>;
    partYears: "PRO_RATA" | "WHOLE_YEARS";
    capWeeks: string;
    taxed: boolean;
  };
};

const SEVERANCE_ROWS = 3;

/** One choice in the Tax and NIS group: a title, a hint and radios. */
function Choice<T extends string>({ name, title, hint, methods, labels, value, onChange }: {
  name: string;
  title: string;
  hint?: string;
  methods: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1" role="radiogroup" aria-label={title} data-testid={`pay-rules-${name}-choice`}>
      <p className="text-sm">{title}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {methods.map((method) => (
        <label key={method} className="flex items-start gap-2 text-sm">
          <input type="radio" className="mt-1" name={name} value={method} checked={value === method} onChange={() => onChange(method)} />
          {labels[method]}
        </label>
      ))}
    </div>
  );
}

const toDraft = (version: PayRulesVersion, from: string): Draft => ({
  from,
  source: version.source ?? "",
  salariedHourly: version.salariedHourly,
  monthlyHours: String(version.monthlyHours),
  leavePay: version.leavePay,
  averageWeeks: String(version.averageWeeks),
  partMonth: version.partMonth,
  unpaidLeave: version.unpaidLeave,
  unpaidLeaveAllowances: version.unpaidLeaveAllowances,
  payeRefund: version.payeRefund,
  backPay: version.backPay,
  unpaidLeaveTax: version.unpaidLeaveTax,
  midYearPaye: version.midYearPaye,
  bonusTax: version.bonusTax,
  nisEstimate: version.nisEstimate,
  nisWeeks: version.nisWeeks,
  nisClass: version.nisClass,
  filingDueDay: String(version.filingDueDay),
  td4Due: version.td4Due,
  longDayHours: String(version.longDayHours),
  nisSickWaitingDays: String(version.nisSickWaitingDays),
  nisSickBenefitPercent: String(version.nisSickBenefitPercent),
  nisSickClaimDays: String(version.nisSickClaimDays),
  gratuityReminderDays: version.gratuityReminderDays.join(", "),
  travelLimit: String(version.travelLimit),
  deductionLimit: version.deductionLimit,
  deductionLimitPercent: String(version.deductionLimitPercent),
  deductionMinimumNet: String(version.deductionMinimumNet),
  severance: {
    minimumMonths: String(version.severance.minimumMonths),
    bands: Array.from({ length: SEVERANCE_ROWS }, (_, index) => {
      const band = version.severance.bands[index];
      return band
        ? { fromYear: String(band.fromYear), weeks: String(band.weeks), monthShare: String(band.monthShare) }
        : { fromYear: "", weeks: "", monthShare: "" };
    }),
    partYears: version.severance.partYears,
    capWeeks: version.severance.capWeeks == null ? "" : String(version.severance.capWeeks),
    taxed: version.severance.taxed,
  },
});

function severanceText(version: PayRulesVersion): string {
  const rule = version.severance;
  const bands = rule.bands
    .map((band, index) => {
      const next = rule.bands[index + 1];
      const years = next ? `years ${band.fromYear}–${next.fromYear - 1}` : `year ${band.fromYear} on`;
      return `${years}: ${band.weeks} weeks a year (${band.monthShare} of a month for monthly pay)`;
    })
    .join("; ");
  return `On retrenchment after ${rule.minimumMonths} months' service: ${bands}. ${
    rule.partYears === "PRO_RATA" ? "Part years pro rata" : "Whole years only"
  }${rule.capWeeks != null ? `, at most ${rule.capWeeks} weeks` : ""}. ${rule.taxed ? "Taxed like pay." : "Not taxed, no NIS."}`;
}

function td4DueText(due: string): string {
  const [month, day] = due.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("en-TT", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2028, month - 1, day)));
}

function deductionLimitText(version: PayRulesVersion): string {
  if (version.deductionLimit === "SHARE_OF_PAY") {
    return `Loans and other deductions take at most ${version.deductionLimitPercent}% of pay after PAYE, NIS and Health Surcharge`;
  }
  if (version.deductionLimit === "MINIMUM_NET") {
    return `Loans and other deductions always leave at least ${money(version.deductionMinimumNet)} to be paid`;
  }
  return DEDUCTION_LIMIT_LABEL.NONE;
}

/** Settings → Statutory rates → Pay rules. */
export function PayRulesSettings({ versions, saved, canManage }: { versions: PayRulesVersion[]; saved: boolean; canManage: boolean }) {
  const change = useChange();
  const [editing, setEditing] = useState<{ originalFrom: string | null; draft: Draft } | null>(null);
  const today = todayIsoDate();
  const inForce = payRulesOn(versions, today).from;

  return (
    <SettingsSectionChrome
      title="Pay rules"
      description="How pay is worked out where practice can differ, kept by the date each choice applies. Pay runs use the rules in force at the end of the period they pay."
      actions={
        canManage && !editing ? (
          <Button type="button" onClick={() => setEditing({ originalFrom: null, draft: toDraft(payRulesOn(versions, today), "") })}>
            <Plus />
            New rules from a date
          </Button>
        ) : undefined
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        {saved
          ? "Your own rules. Change them whenever your practice or the law changes."
          : "These are the choices the app starts with. They are not legal advice: change them to fit how you pay. Saving any change keeps your own list from then on."}
      </p>

      {editing ? (
        <PayRulesEditor
          key={editing.originalFrom ?? "new"}
          initial={editing.draft}
          pending={change.pending}
          error={change.error}
          onCancel={() => {
            change.clear();
            setEditing(null);
          }}
          onSave={(draft) => change.run(() => savePayRulesVersion({ originalFrom: editing.originalFrom, version: draft }), () => setEditing(null))}
        />
      ) : null}

      <ul className="space-y-3" data-testid="pay-rules-versions">
        {[...versions].reverse().map((version) => (
          <li key={version.from} className="rounded-lg border p-4" data-testid="pay-rules-version">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">From {formatDisplayDate(version.from)}</span>
              {version.from === inForce ? <Badge variant="secondary">In force</Badge> : null}
              {version.source ? <span className="text-sm text-muted-foreground">{version.source}</span> : null}
              {canManage && !editing ? (
                // One ⋯ menu: Edit first, Delete last → the shared Delete window (v0.215.0).
                <RowDeleteMenu
                  className="ml-auto"
                  label={`More for the rules from ${formatDisplayDate(version.from)}`}
                  hasOtherItems
                  blockedReason={versions.length > 1 ? null : "The only rules in use — add newer rules first"}
                  title="Delete these pay rules?"
                  detail={`The rules from ${formatDisplayDate(version.from)} are removed. Pay from then on uses the rules before them. Posted pay is not changed.`}
                  onConfirm={() => deletePayRulesVersion({ from: version.from })}
                >
                  <DropdownMenuItem onClick={() => setEditing({ originalFrom: version.from, draft: toDraft(version, version.from) })}>Edit</DropdownMenuItem>
                </RowDeleteMenu>
              ) : null}
            </div>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[14rem_1fr]">
              <dt className="text-muted-foreground">Hourly rate for a salary</dt>
              <dd data-testid="pay-rules-salaried-hourly">{salariedHourlyText(version)}</dd>
              <dt className="text-muted-foreground">Paid leave, for hourly pay</dt>
              <dd data-testid="pay-rules-leave-pay">{leavePayText(version)}</dd>
              <dt className="text-muted-foreground">Part of a month</dt>
              <dd data-testid="pay-rules-part-month">{PART_MONTH_LABEL[version.partMonth]}</dd>
              <dt className="text-muted-foreground">Unpaid leave, for a salary</dt>
              <dd data-testid="pay-rules-unpaid-leave">
                {UNPAID_LEAVE_LABEL[version.unpaidLeave]}
                {version.unpaidLeaveAllowances ? ". Allowances are reduced too." : ". Allowances are not reduced."}
              </dd>
              <dt className="text-muted-foreground">PAYE taken too much</dt>
              <dd data-testid="pay-rules-paye-refund">{PAYE_REFUND_LABEL[version.payeRefund]}</dd>
              <dt className="text-muted-foreground">Travelling allowance limit</dt>
              <dd data-testid="pay-rules-travel-limit">
                Up to {money(version.travelLimit)} a month tax-free, for an allowance with a travelling dispensation
              </dd>
              <dt className="text-muted-foreground">Limit on deductions</dt>
              <dd data-testid="pay-rules-deduction-limit">{deductionLimitText(version)}</dd>
              <dt className="text-muted-foreground">Severance</dt>
              <dd data-testid="pay-rules-severance">{severanceText(version)}</dd>
              <dt className="text-muted-foreground">Back pay</dt>
              <dd data-testid="pay-rules-back-pay">{BACK_PAY_LABEL[version.backPay]}</dd>
              <dt className="text-muted-foreground">Unpaid leave and tax</dt>
              <dd data-testid="pay-rules-unpaid-leave-tax">{UNPAID_LEAVE_TAX_LABEL[version.unpaidLeaveTax]}</dd>
              <dt className="text-muted-foreground">PAYE for a mid-year hire</dt>
              <dd data-testid="pay-rules-mid-year-paye">{MID_YEAR_PAYE_LABEL[version.midYearPaye]}</dd>
              <dt className="text-muted-foreground">Tax on a one-off bonus</dt>
              <dd data-testid="pay-rules-bonus-tax">{BONUS_TAX_LABEL[version.bonusTax]}</dd>
              <dt className="text-muted-foreground">NIS in the PAYE estimate</dt>
              <dd data-testid="pay-rules-nis-estimate">Before any NIS is paid this year: {NIS_ESTIMATE_LABEL[version.nisEstimate].toLowerCase()}</dd>
              <dt className="text-muted-foreground">NIS weeks</dt>
              <dd data-testid="pay-rules-nis-weeks">{NIS_WEEK_LABEL[version.nisWeeks]}</dd>
              <dt className="text-muted-foreground">NIS class</dt>
              <dd data-testid="pay-rules-nis-class">{NIS_CLASS_LABEL[version.nisClass]}</dd>
              <dt className="text-muted-foreground">Filing due dates</dt>
              <dd data-testid="pay-rules-filing-due">
                NIS, PAYE and Health Surcharge by day {version.filingDueDay} of the next month; TD4s by {td4DueText(version.td4Due)} of the next year
              </dd>
              <dt className="text-muted-foreground">Long day</dt>
              <dd data-testid="pay-rules-long-day">Over {version.longDayHours} hours in a day asks to be confirmed</dd>
              <dt className="text-muted-foreground">NIS sickness benefit</dt>
              <dd data-testid="pay-rules-nis-sick">
                {version.nisSickBenefitPercent}% after {version.nisSickWaitingDays} waiting day{version.nisSickWaitingDays === 1 ? "" : "s"}; claim within {version.nisSickClaimDays} days of the first sick day
              </dd>
              <dt className="text-muted-foreground">Gratuity reminders</dt>
              <dd data-testid="pay-rules-gratuity-reminders">
                {version.gratuityReminderDays.join(", ")} days before a contract with gratuity ends
              </dd>
            </dl>
          </li>
        ))}
      </ul>

      {!editing && change.error ? <p role="alert" className="mt-2 text-sm text-destructive">{change.error}</p> : null}

      <TryHourlyRate versions={versions} />

    </SettingsSectionChrome>
  );
}

function PayRulesEditor({
  initial,
  pending,
  error,
  onCancel,
  onSave,
}: {
  initial: Draft;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <form
      className="mb-4 space-y-4 rounded-lg border bg-muted/30 p-4"
      data-testid="pay-rules-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
    >
      <UnsavedFormGuard />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="pr-from">From</label>
          <Input id="pr-from" type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} required />
        </div>
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="pr-source">Source (optional)</label>
          <Input id="pr-source" value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} placeholder="e.g. Collective agreement, company policy" />
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Hourly rate for a monthly salary</legend>
        <p className="text-xs text-muted-foreground">Used for the minimum wage check.</p>
        {SALARIED_HOURLY_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="salariedHourly"
              value={method}
              checked={draft.salariedHourly === method}
              onChange={() => setDraft({ ...draft, salariedHourly: method })}
            />
            {SALARIED_HOURLY_LABEL[method]}
            {method === "MONTHLY_HOURS" && draft.salariedHourly === method ? (
              <Input
                aria-label="Hours a month"
                className="ml-2 h-8 w-24"
                inputMode="decimal"
                value={draft.monthlyHours}
                onChange={(event) => setDraft({ ...draft, monthlyHours: event.target.value })}
              />
            ) : null}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Paid leave for people paid by the hour</legend>
        <p className="text-xs text-muted-foreground">Daily-paid staff always get their day&apos;s rate.</p>
        {LEAVE_PAY_METHODS.map((method) => (
          <label key={method} className="flex flex-wrap items-center gap-2 text-sm">
            <input type="radio" name="leavePay" value={method} checked={draft.leavePay === method} onChange={() => setDraft({ ...draft, leavePay: method })} />
            {LEAVE_PAY_LABEL[method]}
            {method === "AVERAGE_DAY" && draft.leavePay === method ? (
              <span className="flex items-center gap-1">
                <Input
                  aria-label="Weeks to average"
                  className="ml-2 h-8 w-16"
                  inputMode="numeric"
                  value={draft.averageWeeks}
                  onChange={(event) => setDraft({ ...draft, averageWeeks: event.target.value })}
                />
                weeks before the period
              </span>
            ) : null}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Part of a month, for a salary</legend>
        <p className="text-xs text-muted-foreground">When someone joins, leaves or changes contract partway through a month.</p>
        {PART_MONTH_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input type="radio" name="partMonth" value={method} checked={draft.partMonth === method} onChange={() => setDraft({ ...draft, partMonth: method })} />
            {PART_MONTH_LABEL[method]}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Unpaid leave, for a salary</legend>
        <p className="text-xs text-muted-foreground">Daily-paid and hourly-paid staff are simply not paid for days without hours.</p>
        {UNPAID_LEAVE_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input type="radio" name="unpaidLeave" value={method} checked={draft.unpaidLeave === method} onChange={() => setDraft({ ...draft, unpaidLeave: method })} />
            {UNPAID_LEAVE_LABEL[method]}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.unpaidLeaveAllowances}
            data-testid="pay-rules-unpaid-leave-allowances"
            onChange={(event) => setDraft({ ...draft, unpaidLeaveAllowances: event.target.checked })}
          />
          Reduce allowances too, not only base salary
        </label>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className={LABEL}>PAYE taken too much this year</legend>
        <p className="text-xs text-muted-foreground">
          For cumulative PAYE it is given back in one pay; for the tax-year estimate, spread over the months left.
        </p>
        {PAYE_REFUND_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input type="radio" name="payeRefund" value={method} checked={draft.payeRefund === method} onChange={() => setDraft({ ...draft, payeRefund: method })} />
            {PAYE_REFUND_LABEL[method]}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2" data-testid="pay-rules-back-pay-editor">
        <legend className={LABEL}>Back pay</legend>
        <p className="text-xs text-muted-foreground">
          Pay owed for months already paid, for example a raise dated back. The rules in force on the day payroll settles a month are used.
        </p>
        {BACK_PAY_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input type="radio" name="backPay" value={method} checked={draft.backPay === method} onChange={() => setDraft({ ...draft, backPay: method })} />
            {BACK_PAY_LABEL[method]}
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-4" data-testid="pay-rules-tax-nis-editor">
        <legend className={LABEL}>Tax and NIS</legend>
        <Choice
          name="unpaidLeaveTax"
          title="Unpaid leave and leave at reduced pay"
          hint="Also the NIS benefit taken off for a leave."
          methods={UNPAID_LEAVE_TAX_METHODS}
          labels={UNPAID_LEAVE_TAX_LABEL}
          value={draft.unpaidLeaveTax}
          onChange={(unpaidLeaveTax) => setDraft({ ...draft, unpaidLeaveTax })}
        />
        <Choice
          name="midYearPaye"
          title="PAYE for someone hired during the tax year"
          methods={MID_YEAR_PAYE_METHODS}
          labels={MID_YEAR_PAYE_LABEL}
          value={draft.midYearPaye}
          onChange={(midYearPaye) => setDraft({ ...draft, midYearPaye })}
        />
        <Choice
          name="bonusTax"
          title="Tax on a one-off bonus"
          hint="For a Bonus line added to a pay run. An earning that repeats every month is taxed as usual pay."
          methods={BONUS_TAX_METHODS}
          labels={BONUS_TAX_LABEL}
          value={draft.bonusTax}
          onChange={(bonusTax) => setDraft({ ...draft, bonusTax })}
        />
        <Choice
          name="nisEstimate"
          title="NIS in the PAYE estimate, before any NIS has been paid this year"
          hint="For tax-year and cumulative PAYE. The NIS taken off pay for PAYE is part of the estimate."
          methods={NIS_ESTIMATE_METHODS}
          labels={NIS_ESTIMATE_LABEL}
          value={draft.nisEstimate}
          onChange={(nisEstimate) => setDraft({ ...draft, nisEstimate })}
        />
        <Choice
          name="nisWeeks"
          title="Which weeks count for NIS and Health Surcharge"
          methods={NIS_WEEK_METHODS}
          labels={NIS_WEEK_LABEL}
          value={draft.nisWeeks}
          onChange={(nisWeeks) => setDraft({ ...draft, nisWeeks })}
        />
        <Choice
          name="nisClass"
          title="What pay picks the NIS class"
          hint="They differ only in a part month, for example the month someone starts or leaves."
          methods={NIS_CLASS_METHODS}
          labels={NIS_CLASS_LABEL}
          value={draft.nisClass}
          onChange={(nisClass) => setDraft({ ...draft, nisClass })}
        />
      </fieldset>

      <div className="space-y-1">
        <label htmlFor="pr-travel" className={LABEL}>Travelling allowance limit a month (TT$)</label>
        <p className="text-xs text-muted-foreground">
          Tax-free up to this amount, for allowances marked as subject to the travelling dispensation limit. Inland
          Revenue does not grant a dispensation above $1,500 a month.
        </p>
        <Input
          id="pr-travel"
          className="w-40"
          inputMode="decimal"
          data-testid="pay-rules-travel-limit-input"
          value={draft.travelLimit}
          onChange={(event) => setDraft({ ...draft, travelLimit: event.target.value })}
        />
      </div>

      <fieldset className="space-y-2">
        <legend className={LABEL}>Limit on deductions</legend>
        <p className="text-xs text-muted-foreground">
          Covers loans, recurring deductions and one-off deductions; PAYE, NIS and Health Surcharge are always taken. When
          pay is short, deductions are taken in the payslip&apos;s order until the limit is reached, and the payslip says what
          was not taken. A loan balance only goes down by what was actually taken.
        </p>
        {DEDUCTION_LIMIT_METHODS.map((method) => (
          <label key={method} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="deductionLimit"
              value={method}
              checked={draft.deductionLimit === method}
              onChange={() => setDraft({ ...draft, deductionLimit: method })}
            />
            {DEDUCTION_LIMIT_LABEL[method]}
          </label>
        ))}
        {draft.deductionLimit === "SHARE_OF_PAY" ? (
          <div className="space-y-1 pl-6">
            <label htmlFor="pr-deduction-percent" className={LABEL}>Most they may take (% of pay after PAYE, NIS and Health Surcharge)</label>
            <Input
              id="pr-deduction-percent"
              className="w-28"
              inputMode="decimal"
              data-testid="pay-rules-deduction-percent-input"
              value={draft.deductionLimitPercent}
              onChange={(event) => setDraft({ ...draft, deductionLimitPercent: event.target.value })}
            />
          </div>
        ) : null}
        {draft.deductionLimit === "MINIMUM_NET" ? (
          <div className="space-y-1 pl-6">
            <label htmlFor="pr-deduction-net" className={LABEL}>Take-home always left (TT$)</label>
            <Input
              id="pr-deduction-net"
              className="w-40"
              inputMode="decimal"
              data-testid="pay-rules-deduction-net-input"
              value={draft.deductionMinimumNet}
              onChange={(event) => setDraft({ ...draft, deductionMinimumNet: event.target.value })}
            />
          </div>
        ) : null}
      </fieldset>

      <fieldset className="space-y-2" data-testid="pay-rules-severance-editor">
        <legend className={LABEL}>Severance on retrenchment</legend>
        <p className="text-xs text-muted-foreground">
          Paid on the last payslip when an exit is recorded with the reason Redundancy. The defaults follow the
          Retrenchment and Severance Benefits Act (s.18): two weeks&apos; basic pay a year for years 1 to 4, three weeks from
          the 5th year, half or three-quarters of a month for monthly pay, part years pro rata. Basic pay is base salary,
          without allowances. Change them here if the law or your agreement differs.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="pr-sev-min">Service needed (months)</label>
          <Input
            id="pr-sev-min"
            className="w-24"
            inputMode="numeric"
            value={draft.severance.minimumMonths}
            onChange={(event) => setDraft({ ...draft, severance: { ...draft.severance, minimumMonths: event.target.value } })}
          />
        </div>
        {draft.severance.bands.map((band, index) => {
          const setBand = (patch: Partial<typeof band>) =>
            setDraft({
              ...draft,
              severance: { ...draft.severance, bands: draft.severance.bands.map((row, at) => (at === index ? { ...row, ...patch } : row)) },
            });
          return (
            <div key={index} className="flex flex-wrap items-center gap-2 text-sm">
              <span>From year</span>
              <Input aria-label={`Rate ${index + 1}: from year`} className="w-16" inputMode="numeric" value={band.fromYear} onChange={(event) => setBand({ fromYear: event.target.value })} />
              <Input aria-label={`Rate ${index + 1}: weeks a year`} className="w-16" inputMode="decimal" value={band.weeks} onChange={(event) => setBand({ weeks: event.target.value })} />
              <span>weeks a year, or</span>
              <Input aria-label={`Rate ${index + 1}: months a year for monthly pay`} className="w-20" inputMode="decimal" value={band.monthShare} onChange={(event) => setBand({ monthShare: event.target.value })} />
              <span>of a month for monthly pay</span>
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">Leave a row blank to use fewer rates.</p>
        <div className="flex flex-wrap gap-4 text-sm">
          {(["PRO_RATA", "WHOLE_YEARS"] as const).map((value) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="severancePartYears"
                checked={draft.severance.partYears === value}
                onChange={() => setDraft({ ...draft, severance: { ...draft.severance, partYears: value } })}
              />
              {value === "PRO_RATA" ? "Part years pro rata" : "Whole years only"}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="pr-sev-cap">At most (weeks of basic pay, blank for no cap)</label>
          <Input
            id="pr-sev-cap"
            className="w-24"
            inputMode="decimal"
            value={draft.severance.capWeeks}
            onChange={(event) => setDraft({ ...draft, severance: { ...draft.severance, capWeeks: event.target.value } })}
          />
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          {[true, false].map((value) => (
            <label key={String(value)} className="flex items-center gap-2">
              <input
                type="radio"
                name="severanceTaxed"
                checked={draft.severance.taxed === value}
                onChange={() => setDraft({ ...draft, severance: { ...draft.severance, taxed: value } })}
              />
              {value ? "Taxed like pay (PAYE, NIS, Health Surcharge)" : "Not taxed, no NIS"}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-3" data-testid="pay-rules-filing-editor">
        <legend className={LABEL}>Filing and checks</legend>
        <p className="text-xs text-muted-foreground">These don&apos;t change pay. They set reminders, due dates and checks.</p>
        <div className="flex flex-wrap gap-4">
          <div className="space-y-1">
            <label htmlFor="pr-filing-day" className="text-sm">Monthly filing day (NIS, PAYE, Health Surcharge)</label>
            <Input
              id="pr-filing-day"
              className="w-28"
              inputMode="numeric"
              data-testid="pay-rules-filing-day-input"
              value={draft.filingDueDay}
              onChange={(event) => setDraft({ ...draft, filingDueDay: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Day of the next month; 15 by default.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-td4-due" className="text-sm">TD4 due (month-day)</label>
            <Input
              id="pr-td4-due"
              className="w-28"
              data-testid="pay-rules-td4-due-input"
              value={draft.td4Due}
              onChange={(event) => setDraft({ ...draft, td4Due: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Of the next year; 02-28 by default.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-long-day" className="text-sm">Long day (hours)</label>
            <Input
              id="pr-long-day"
              className="w-28"
              inputMode="decimal"
              data-testid="pay-rules-long-day-input"
              value={draft.longDayHours}
              onChange={(event) => setDraft({ ...draft, longDayHours: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">A time sheet day over this asks to be confirmed; 16 by default.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-nis-sick-waiting" className="text-sm">NIS sickness: waiting days</label>
            <Input id="pr-nis-sick-waiting" className="w-28" inputMode="numeric" data-testid="pay-rules-nis-sick-waiting-input" value={draft.nisSickWaitingDays} onChange={(event) => setDraft({ ...draft, nisSickWaitingDays: event.target.value })} />
            <p className="text-xs text-muted-foreground">Days of an illness NIS does not pay; 3 by default (confirm with NIBTT).</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-nis-sick-percent" className="text-sm">NIS sickness: benefit (%)</label>
            <Input id="pr-nis-sick-percent" className="w-28" inputMode="decimal" data-testid="pay-rules-nis-sick-percent-input" value={draft.nisSickBenefitPercent} onChange={(event) => setDraft({ ...draft, nisSickBenefitPercent: event.target.value })} />
            <p className="text-xs text-muted-foreground">Of average weekly insurable earnings, for estimates only; 60 by default (confirm with NIBTT).</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-nis-sick-claim" className="text-sm">NIS sickness: days to claim</label>
            <Input id="pr-nis-sick-claim" className="w-28" inputMode="numeric" data-testid="pay-rules-nis-sick-claim-input" value={draft.nisSickClaimDays} onChange={(event) => setDraft({ ...draft, nisSickClaimDays: event.target.value })} />
            <p className="text-xs text-muted-foreground">From the first sick day; 7 by default (confirm with NIBTT).</p>
          </div>
          <div className="space-y-1">
            <label htmlFor="pr-gratuity-days" className="text-sm">Gratuity reminders (days before the end)</label>
            <Input
              id="pr-gratuity-days"
              className="w-40"
              data-testid="pay-rules-gratuity-days-input"
              value={draft.gratuityReminderDays}
              onChange={(event) => setDraft({ ...draft, gratuityReminderDays: event.target.value })}
            />
            <p className="text-xs text-muted-foreground">Up to 6, separated by commas; 30, 60, 90 by default.</p>
          </div>
        </div>
      </fieldset>

      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>Save rules</Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  );
}

/** Try it: a salary's hourly rate under the rules in force for a month. */
function TryHourlyRate({ versions }: { versions: PayRulesVersion[] }) {
  const [salary, setSalary] = useState("6000");
  const [hours, setHours] = useState("40");
  const [month, setMonth] = useState(todayIsoDate().slice(0, 7));
  const monthly = Number(salary.replaceAll(",", ""));
  const week = Number(hours);
  const day = `${month}-01`;
  const valid = /^\d{4}-\d{2}$/.test(month) && monthly > 0 && week > 0;
  const rules = valid ? payRulesOn(versions, day) : null;
  return (
    <section className="mt-6 rounded-lg border p-4" data-testid="pay-rules-try">
      <h3 className="font-medium">Try it</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="try-salary">Monthly salary</label>
          <Input id="try-salary" inputMode="decimal" value={salary} onChange={(event) => setSalary(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="try-hours">Hours a week</label>
          <Input id="try-hours" inputMode="decimal" value={hours} onChange={(event) => setHours(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <label className={LABEL} htmlFor="try-month">Month</label>
          <Input id="try-month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </div>
      </div>
      {rules ? (
        <p className="mt-3 text-sm" data-testid="pay-rules-try-result">
          {money(salariedHourlyRate({ monthly, hoursPerWeek: week, rules, month: day }))} an hour ({salariedHourlyText(rules)}
          {rules.salariedHourly === "WORKING_DAYS" ? `: ${weekdaysInMonth(day)} working days` : ""}).
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Enter a salary, hours and a month.</p>
      )}
    </section>
  );
}
