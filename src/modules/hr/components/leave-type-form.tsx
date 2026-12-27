"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Save, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormSaveBar } from "@/src/components/layout/form-save-bar";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  createLeaveType,
  updateLeaveType,
  type LeaveTypeFormState,
} from "@/src/modules/hr/actions/manage-leave-type";
import type { LeaveTypeDetailRecord } from "@/src/modules/hr/data/get-leave-types";
import {
  inferLeaveTypeCategory,
  LEAVE_TYPE_CATEGORY_OPTIONS,
  type InferredLeaveTypeCategory,
  isLeaveTypeCategory,
} from "@/src/modules/hr/lib/infer-leave-type-category";
import { leaveTypeUsesPipelineLabel } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import {
  LEAVE_YEAR_BASES,
  LEAVE_YEAR_BASIS_LABELS,
} from "@/src/modules/hr/lib/leave-year";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { LeaveDocumentRulesFields, type LeaveDocumentKindOption } from "@/src/modules/hr/components/leave-document-rules-fields";
import { LeaveBalanceLinkFields, type LinkableLeaveOption } from "@/src/modules/hr/components/leave-balance-link-fields";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import {
  LEAVE_PAY_STEP_COUNT_LABEL,
  LEAVE_PAY_STEP_COUNTS,
  type LeavePaySteps,
} from "@/src/modules/payroll/lib/leave-pay-steps";

const initialState: LeaveTypeFormState = {
  status: "idle",
  message: "",
};

/** Pay while on this leave: full pay, or in steps (Pay engine). */
function PayStepsFields({ steps, error, offsetsNisBenefit, nisBenefitTopsUp, countsFullyForGratuity }: { steps: LeavePaySteps | null; error?: string; offsetsNisBenefit: boolean; nisBenefitTopsUp: boolean; countsFullyForGratuity: boolean }) {
  const [nis, setNis] = useState(offsetsNisBenefit);
  const [mode, setMode] = useState<"FULL" | "STEPS">(steps ? "STEPS" : "FULL");
  return (
    <fieldset className="space-y-3 py-6" data-testid="leave-pay-steps">
      <legend className="text-sm font-medium">Pay while on this leave</legend>
      <p className="text-xs text-muted-foreground">
        For paid leave. Full pay is as before. Steps pay a share of a normal day for a number of days, for
        example 100% for 30 days, 50% for 60 days, then 0%. The part not paid comes off the
        payslip like unpaid leave, using the Pay rules for unpaid leave.
      </p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" name="payStepsMode" value="FULL" checked={mode === "FULL"} onChange={() => setMode("FULL")} />
          Full pay
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="payStepsMode" value="STEPS" checked={mode === "STEPS"} onChange={() => setMode("STEPS")} />
          Pay in steps
        </label>
      </div>
      {mode === "STEPS" ? (
        <div className="space-y-3 pl-6">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-14 text-muted-foreground">{index === 0 ? "First" : "Then"}</span>
              <Input
                name={`payStepDays${index + 1}`}
                aria-label={`Step ${index + 1} days`}
                className="w-24"
                inputMode="decimal"
                defaultValue={steps?.steps[index]?.days ?? ""}
              />
              <span>days at</span>
              <Input
                name={`payStepPercent${index + 1}`}
                aria-label={`Step ${index + 1} pay %`}
                className="w-20"
                inputMode="decimal"
                defaultValue={steps?.steps[index]?.percent ?? ""}
              />
              <span>% pay</span>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-14 text-muted-foreground">After</span>
            <Input name="payStepsAfter" aria-label="Pay after the steps %" className="w-20" inputMode="decimal" defaultValue={steps?.after ?? 0} />
            <span>% pay</span>
          </div>
          <div className="space-y-1 text-sm">
            <span className="text-muted-foreground">Count the days</span>
            {LEAVE_PAY_STEP_COUNTS.map((count) => (
              <label key={count} className="flex items-center gap-2">
                <input type="radio" name="payStepsCount" value={count} defaultChecked={(steps?.count ?? "EACH_LEAVE") === count} />
                {LEAVE_PAY_STEP_COUNT_LABEL[count]}
              </label>
            ))}
          </div>
          <div className="space-y-1 text-sm">
            <span className="text-muted-foreground">Days in the steps are</span>
            {([["WORKING", "Working days of the leave"], ["CALENDAR", "Calendar days, weekends and holidays too"]] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2">
                <input type="radio" name="payStepsDayUnit" value={value} defaultChecked={(steps?.dayUnit ?? "WORKING") === value} />
                {label}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Leave a step blank to use fewer steps.</p>
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      <label className="flex items-start gap-2 pt-2 text-sm" data-testid="leave-offsets-nis-benefit">
        <input type="checkbox" name="offsetsNisBenefit" className="mt-0.5 size-4" checked={nis} onChange={(event) => setNis(event.target.checked)} />
        <span>
          <span className="block font-medium">Count the NIS benefit in the pay for this leave</span>
          <span className="block text-xs text-muted-foreground">
            For leave NIS pays a benefit for, such as sickness or maternity. Payroll records what NIS paid for each
            leave on the person&apos;s Pay page, and it is settled on their next payslip after the leave ends.
          </span>
        </span>
      </label>
      {nis ? (
        <div className="space-y-2 pl-6 text-sm" data-testid="leave-nis-benefit-rule">
          {([
            ["TAKE_OFF", "Take all of it off", "So the leave isn't paid twice."],
            ["TOP_UP", "Make it up to full pay", "They get what the steps pay. If that and the NIS benefit come to less than full pay for the leave, the difference is added. Needs steps counted for each leave."],
          ] as const).map(([value, label, help]) => (
            <label key={value} className="flex items-start gap-2">
              <input type="radio" name="nisBenefitRule" value={value} className="mt-0.5" defaultChecked={(nisBenefitTopsUp ? "TOP_UP" : "TAKE_OFF") === value} />
              <span>
                <span className="block font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{help}</span>
              </span>
            </label>
          ))}
        </div>
      ) : null}
      <label className="flex items-start gap-2 pt-2 text-sm" data-testid="leave-counts-for-gratuity">
        <input type="checkbox" name="countsFullyForGratuity" className="mt-0.5 size-4" defaultChecked={countsFullyForGratuity} />
        <span>
          <span className="block font-medium">Counts in full for gratuity</span>
          <span className="block text-xs text-muted-foreground">
            Only matters when the Gratuity policy lets unpaid leave lower the earnings counted. Ticked: this leave doesn&apos;t lower them.
          </span>
        </span>
      </label>
    </fieldset>
  );
}

function CheckboxField({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-4 rounded border-border"
      />
      {label}
    </label>
  );
}

function initialCategory(
  leaveType?: LeaveTypeDetailRecord | null,
): InferredLeaveTypeCategory {
  if (leaveType?.category && isLeaveTypeCategory(leaveType.category)) {
    return leaveType.category;
  }
  if (leaveType) {
    return inferLeaveTypeCategory(leaveType.code, leaveType.name);
  }
  return "OTHER";
}

export function LeaveTypeForm({
  leaveType,
  documentKinds,
  linkable,
}: {
  leaveType?: LeaveTypeDetailRecord | null;
  documentKinds: LeaveDocumentKindOption[];
  /** Leave its days can come from. */
  linkable: LinkableLeaveOption[];
}) {
  const action = leaveType ? updateLeaveType : createLeaveType;
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [code, setCode] = useState(leaveType?.code ?? "");
  const [name, setName] = useState(leaveType?.name ?? "");
  const [category, setCategory] = useState<InferredLeaveTypeCategory>(
    initialCategory(leaveType),
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction}>
      <SettingsSectionChrome
        title={leaveType ? "Edit leave type" : "New leave type"}
        description="Configure leave categories, balance requirements, and document rules."
        
      >
        {leaveType && <input type="hidden" name="id" value={leaveType.id} />}

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="code">
              Code
            </label>
            <Input
              id="code"
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              // readOnly, not disabled: a disabled field is not submitted, so
              // saving a system leave type (VAC, SICK) failed on "Code".
              readOnly={leaveType?.isSystem}
              aria-readonly={leaveType?.isSystem}
              required
            />
            {state.fieldErrors?.code && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.code}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="name">
              Name
            </label>
            <Input
              id="name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
            {state.fieldErrors?.name && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.name}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="category">
              Category
            </label>
            <div className="flex gap-2">
              <select
                id="category"
                name="category"
                value={category}
                onChange={(event) => {
                  if (isLeaveTypeCategory(event.target.value)) {
                    setCategory(event.target.value);
                  }
                }}
                className="flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                required
              >
                {LEAVE_TYPE_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                title="Suggest category from code and name"
                onClick={() => {
                  setCategory(inferLeaveTypeCategory(code, name));
                }}
              >
                <Sparkles />
                Suggest
              </Button>
            </div>
            {state.fieldErrors?.category && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.category}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {leaveTypeUsesPipelineLabel(category)}.{" "}
              <Link
                href="/people/leave/workflow"
                className="font-medium underline underline-offset-2 hover:text-foreground"
              >
                Configure pipelines
              </Link>
            </p>
          </div>

          <div className="space-y-2 md:col-span-2">
            <label className="text-sm font-medium" htmlFor="description">
              Description
            </label>
            <Textarea
              id="description"
              name="description"
              defaultValue={leaveType?.description ?? ""}
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="minimumNoticeDays">
              Minimum notice (days)
            </label>
            <Input
              id="minimumNoticeDays"
              name="minimumNoticeDays"
              type="number"
              min={0}
              defaultValue={leaveType?.minimumNoticeDays ?? 0}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="waitBeforeUseMonths">
              Can be taken after (months of the contract)
            </label>
            <Input
              id="waitBeforeUseMonths"
              name="waitBeforeUseMonths"
              type="number"
              min={0}
              max={120}
              defaultValue={leaveType?.waitBeforeUseMonths ?? ""}
              placeholder="No wait"
            />
            {state.fieldErrors?.waitBeforeUseMonths && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.waitBeforeUseMonths}
              </p>
            )}
            <label className="flex items-start gap-2 pt-1 text-sm">
              <input
                type="checkbox"
                name="waitCountsEachYear"
                defaultChecked={leaveType?.waitCountsEachYear ?? false}
                className="mt-0.5 size-4 rounded border-border"
              />
              <span>
                <span className="block font-medium">Count it again each contract year</span>
                <span className="block text-xs text-muted-foreground">
                  Each year&apos;s allowance opens after these months of that year (for example 11: year 1 at month
                  11, year 2 at month 23). Days carried over from earlier years can be taken at any time.
                </span>
              </span>
            </label>
            <p className="text-xs text-muted-foreground">
              Without the tick it is counted once, from the contract start. For
              example 6: vacation can be taken from six months into each
              contract. HR can waive it for one person with an override on Leave
              balances.
            </p>
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="maximumConsecutiveDays"
            >
              Max consecutive days
            </label>
            <Input
              id="maximumConsecutiveDays"
              name="maximumConsecutiveDays"
              defaultValue={leaveType?.maximumConsecutiveDays ?? ""}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="sortOrder">
              Sort order
            </label>
            <Input
              id="sortOrder"
              name="sortOrder"
              type="number"
              defaultValue={leaveType?.sortOrder ?? 0}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="colour">
              Colour
            </label>
            <Input
              id="colour"
              name="colour"
              defaultValue={leaveType?.colour ?? ""}
              placeholder="e.g. #2563eb"
            />
          </div>
        </div>

        <fieldset
          className="mt-6 space-y-4 rounded-xl border border-border p-4"
          data-testid="leave-type-year-end"
        >
          <legend className="px-1 text-sm font-semibold text-heading">
            Leave year and year end
          </legend>
          <div className="grid gap-6 md:grid-cols-3">
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="leaveYearBasis">
                Leave year
              </label>
              <select
                id="leaveYearBasis"
                name="leaveYearBasis"
                defaultValue={leaveType?.leaveYearBasis ?? ""}
                className="flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">Same as the organisation</option>
                {LEAVE_YEAR_BASES.map((basis) => (
                  <option key={basis} value={basis}>
                    {LEAVE_YEAR_BASIS_LABELS[basis]}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                When this leave&apos;s year starts and ends.{" "}
                <Link
                  href="/people/leave/year"
                  className="font-medium underline underline-offset-2 hover:text-foreground"
                >
                  Organisation leave year
                </Link>
              </p>
            </div>

            <div className="space-y-2">
              <label
                className="text-sm font-medium"
                htmlFor="carryForwardLimit"
              >
                Most days carried into the next year
              </label>
              <Input
                id="carryForwardLimit"
                name="carryForwardLimit"
                inputMode="decimal"
                defaultValue={leaveType?.carryForwardLimit ?? ""}
                placeholder="No limit"
              />
              {state.fieldErrors?.carryForwardLimit && (
                <p className="text-xs text-destructive">
                  {state.fieldErrors.carryForwardLimit}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Leave above this is lost at year end. Blank: all unused leave
                carries over. Only applies when &ldquo;Unused leave carries
                over&rdquo; is ticked; otherwise all unused leave is lost.
              </p>
            </div>

            <div className="space-y-2">
              <label
                className="text-sm font-medium"
                htmlFor="carryForwardExpiryDays"
              >
                Carried leave must be used within (days)
              </label>
              <Input
                id="carryForwardExpiryDays"
                name="carryForwardExpiryDays"
                type="number"
                min={1}
                defaultValue={leaveType?.carryForwardExpiryDays ?? ""}
                placeholder="No time limit"
              />
              {state.fieldErrors?.carryForwardExpiryDays && (
                <p className="text-xs text-destructive">
                  {state.fieldErrors.carryForwardExpiryDays}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Days carried over are lost if not used this many days into the
                new leave year (for example 90 = by the end of March for a
                calendar year). Blank: they last the whole year.
              </p>
            </div>
          </div>
          <CheckboxField
            name="carryForwardAllowed"
            label="Unused leave carries over to the next year"
            defaultChecked={leaveType?.carryForwardAllowed ?? false}
          />
          <CheckboxField
            name="carryIntoRenewal"
            label="Unused leave also carries into a renewed contract"
            defaultChecked={leaveType?.carryIntoRenewal ?? false}
          />
          <p className="text-xs text-muted-foreground">
            For leave counted by contract year, when unused leave carries over.
            The same limit applies. What counts as a renewal is on{" "}
            <Link href="/people/leave/year" className="underline underline-offset-2">Leave year</Link>.
          </p>
          <CheckboxField
            name="payOutAtContractEnd"
            label="Pay out unused leave when the contract ends"
            defaultChecked={leaveType?.payOutAtContractEnd ?? false}
          />
          <p className="text-xs text-muted-foreground">
            Paid on the last payslip of a contract, for leave that would
            otherwise be lost: when the person leaves, or when leave years
            follow the contract. A day is paid at the hourly rate (Pay rules)
            × the contract&apos;s hours in a day. Leave that carries into a renewal
            is not paid out.
          </p>
        </fieldset>

        <LeaveBalanceLinkFields key={category === "PERSONAL" ? "personal" : "other"} link={leaveType?.balanceLink ?? null} linkedLeaveTypeId={leaveType?.linkedLeaveTypeId ?? null} options={linkable} isPersonal={category === "PERSONAL"} error={state.fieldErrors?.balanceLink} />

        <fieldset className="space-y-2 border-b border-border py-6" data-testid="leave-day-count">
          <legend className="text-sm font-medium">How its days are counted</legend>
          {([["WORKING", "Working days: Monday to Friday, without public holidays"], ["CALENDAR", "Calendar days: every day, with weekends and public holidays"]] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input type="radio" name="dayCount" value={value} defaultChecked={(leaveType?.countsCalendarDays ? "CALENDAR" : "WORKING") === value} />
              {label}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            Applies to leave booked from now on. Pay for this leave still follows the working days in it.
          </p>
        </fieldset>

        <fieldset className="space-y-2 border-b border-border py-6" data-testid="leave-weekend-between">
          <legend className="text-sm font-medium">A weekend between two days of this leave</legend>
          {(
            [
              ["DEFAULT", "Charged only if this is sick leave (default)"],
              ["YES", "Charged: Friday to Monday counts 4 days"],
              ["NO", "Not charged: Friday to Monday counts 2 days"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="chargesWeekendBetween"
                value={value}
                defaultChecked={
                  (leaveType?.chargesWeekendBetween == null ? "DEFAULT" : leaveType.chargesWeekendBetween ? "YES" : "NO") === value
                }
              />
              {label}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            For leave counted in working days. Applies to leave booked from now on and to pay for this leave. Public holidays are never charged.
          </p>
        </fieldset>

        <div className="grid gap-3 border-b border-border py-6 sm:grid-cols-2 lg:grid-cols-3">
          <CheckboxField
            name="isPaid"
            label="Paid leave"
            defaultChecked={leaveType?.isPaid ?? true}
          />
          <CheckboxField
            name="requiresBalance"
            label="Uses a balance of days"
            defaultChecked={leaveType?.requiresBalance ?? true}
          />
          <CheckboxField
            name="allowsHalfDay"
            label="Allows half day"
            defaultChecked={leaveType?.allowsHalfDay ?? false}
          />
          <CheckboxField
            name="allowsNegativeBalance"
            label="Allows negative balance"
            defaultChecked={leaveType?.allowsNegativeBalance ?? false}
          />
          <CheckboxField
            name="isActive"
            label="Active"
            defaultChecked={leaveType?.isActive ?? true}
          />
        </div>

        <LeaveDocumentRulesFields
          rules={leaveType?.documentRules ?? []}
          match={leaveType?.documentRulesMatch ?? "ANY"}
          mode={leaveType?.missingDocumentMode ?? null}
          dueDays={leaveType?.documentDueDays ?? null}
          reminderDays={leaveType?.documentReminderDays ?? null}
          allowsWaiver={leaveType?.allowsDocumentWaiver ?? false}
          documentKinds={documentKinds}
          isNew={!leaveType}
          error={state.fieldErrors?.documentRules}
          fieldErrors={state.fieldErrors}
        />

        <PayStepsFields steps={leaveType?.paySteps ?? null} error={state.fieldErrors?.paySteps} offsetsNisBenefit={leaveType?.offsetsNisBenefit ?? false} nisBenefitTopsUp={leaveType?.nisBenefitTopsUp ?? false} countsFullyForGratuity={leaveType?.countsFullyForGratuity ?? false} />
      <FormSaveBar state={state}
            cancelHref={
              leaveType
                ? `/people/leave/types/${leaveType.id}`
                : "/people/leave/types"
            }
          >
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Saving…" : "Save"}
            </Button>
            {leaveType ? (
              <RemoveRecordButton kind="leaveType" id={leaveType.id} name={leaveType.name} iconOnly menuLabel="More for this leave type" redirectTo="/people/leave/types" />
            ) : null}
          </FormSaveBar>
</SettingsSectionChrome>
    </form>
  );
}
