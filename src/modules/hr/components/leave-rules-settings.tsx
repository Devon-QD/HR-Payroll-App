"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  saveLeaveForfeitureSettings,
  type LeaveForfeitureFormState,
} from "@/src/modules/hr/actions/save-leave-forfeiture-settings";
import { saveLeaveRules, type LeaveRulesFormState } from "@/src/modules/hr/actions/save-leave-rules";
import type { LeaveForfeitureSettings } from "@/src/modules/hr/lib/leave-forfeiture-settings";
import {
  ABSENCE_GAP_BASIS_LABELS,
  ABSENCE_GAP_DAYS_MAX,
  type AbsenceGapBasis,
  SHORT_NOTICE_LABELS,
  SHORT_NOTICE_MINIMUM_DAYS_MAX,
  type ShortNoticeMode,
  SICK_LEAVE_ENTRY_LABELS,
  type SickLeaveEntry,
  PERSONAL_AFTER_FIRST_MONTHS_LABELS,
  PERSONAL_FIRST_MONTHS_MAX,
  PERSONAL_FIRST_MONTHS_MIN,
  PERSONAL_FROM_VACATION_LABELS,
  PERSONAL_FROM_VACATION_MODES,
  type PersonalAfterFirstMonths,
  type LeaveRulesSettings,
  type PersonalFromVacationMode,
} from "@/src/modules/hr/lib/leave-rules";

type FormState = LeaveRulesFormState | LeaveForfeitureFormState;
const idle: FormState = { status: "idle", message: "" };

export type LeaveRulesWaitRow = {
  id: string;
  name: string;
  code: string;
  waitBeforeUseMonths: number | null;
  waitCountsEachYear: boolean;
  minimumNoticeDays: number;
  carryForwardAllowed: boolean;
  carryForwardExpiryDays: number | null;
};

function useResult(state: FormState) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);
}

const PERSONAL_HELP: Record<PersonalFromVacationMode, string> = {
  FIRST_MONTHS:
    "Personal leave is for the start of each contract, before vacation can be taken. Those days come off vacation leave. Counted from each contract's start, so a new contract starts again.",
  CONTRACT:
    "Each contract year decides: when personal days are set on the contract year, personal leave also comes off vacation.",
  ALWAYS: "Every personal leave day is also taken off the person's vacation leave.",
  NEVER: "Personal leave has its own balance and never touches vacation leave.",
};

function PersonalLeaveRule({ rules }: { rules: LeaveRulesSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  const [mode, setMode] = useState<PersonalFromVacationMode>(rules.personalFromVacation);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-rules-personal-form">
      <input type="hidden" name="section" value="personal" />
      <SectionHeading>Personal leave</SectionHeading>
      <fieldset className="space-y-3">
        <legend className="text-sm text-muted-foreground">Is personal leave taken from vacation leave?</legend>
        {PERSONAL_FROM_VACATION_MODES.map((option) => (
          <div key={option}>
            <label className="flex items-start gap-3">
              <input
                type="radio"
                name="personalFromVacation"
                value={option}
                checked={mode === option}
                onChange={() => setMode(option)}
                className="mt-1 size-4"
              />
              <span>
                <span className="block text-sm font-medium">{PERSONAL_FROM_VACATION_LABELS[option]}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{PERSONAL_HELP[option]}</span>
              </span>
            </label>
            {option === "FIRST_MONTHS" && mode === "FIRST_MONTHS" ? (
              <div className="mt-3 ml-7 space-y-3 rounded-lg border border-border p-3" data-testid="leave-rules-first-months">
                <label className="block space-y-1">
                  <span className="text-sm font-medium">Months from the contract start</span>
                  <Input
                    type="number"
                    name="personalFirstMonths"
                    min={PERSONAL_FIRST_MONTHS_MIN}
                    max={PERSONAL_FIRST_MONTHS_MAX}
                    step={1}
                    defaultValue={rules.personalFirstMonths}
                    className="w-28"
                    required
                  />
                  <span className="block text-xs text-muted-foreground">12 is the first contract year.</span>
                </label>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium">After that</legend>
                  {(Object.keys(PERSONAL_AFTER_FIRST_MONTHS_LABELS) as PersonalAfterFirstMonths[]).map((after) => (
                    <label key={after} className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="personalAfterFirstMonths"
                        value={after}
                        defaultChecked={rules.personalAfterFirstMonths === after}
                        className="mt-1 size-4"
                      />
                      <span className="text-sm">{PERSONAL_AFTER_FIRST_MONTHS_LABELS[after]}</span>
                    </label>
                  ))}
                </fieldset>
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Personal leave can be applied for from the start of a contract, even while vacation leave is still in its
        waiting period; when it comes off vacation it uses vacation days. Applies to new requests and date changes.
        Leave already booked keeps what it took.
      </p>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save personal leave rule"}
      </Button>
    </form>
  );
}

const SHORT_NOTICE_HELP: Record<ShortNoticeMode, string> = {
  REFUSE: "A request that starts sooner than the leave type's notice is refused.",
  WITH_REASON:
    "The request form asks why it is needed at short notice. HR and the approvers see the reason and the days of notice given, and decide.",
};

function ShortNoticeRule({ rules }: { rules: LeaveRulesSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  const [mode, setMode] = useState<ShortNoticeMode>(rules.shortNotice);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-rules-notice-form">
      <input type="hidden" name="section" value="notice" />
      <SectionHeading>Short notice</SectionHeading>
      <fieldset className="space-y-3">
        <legend className="text-sm text-muted-foreground">
          Can leave be asked for with less notice than the leave type requires (for example 15 days when it asks for
          30)?
        </legend>
        {(Object.keys(SHORT_NOTICE_LABELS) as ShortNoticeMode[]).map((option) => (
          <div key={option}>
            <label className="flex items-start gap-3">
              <input
                type="radio"
                name="shortNotice"
                value={option}
                checked={mode === option}
                onChange={() => setMode(option)}
                className="mt-1 size-4"
              />
              <span>
                <span className="block text-sm font-medium">{SHORT_NOTICE_LABELS[option]}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{SHORT_NOTICE_HELP[option]}</span>
              </span>
            </label>
            {option === "WITH_REASON" && mode === "WITH_REASON" ? (
              <div className="mt-3 ml-7 rounded-lg border border-border p-3">
                <label className="block space-y-1">
                  <span className="text-sm font-medium">Fewest days&apos; notice, even with a reason</span>
                  <Input
                    type="number"
                    name="shortNoticeMinimumDays"
                    min={0}
                    max={SHORT_NOTICE_MINIMUM_DAYS_MAX}
                    step={1}
                    defaultValue={rules.shortNoticeMinimumDays}
                    className="w-28"
                    required
                  />
                  <span className="block text-xs text-muted-foreground">0 = any notice, even the same day.</span>
                </label>
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Each leave type&apos;s notice is set on the leave type (listed below). Sick and other leave with no notice is
        not affected.
      </p>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save short-notice rule"}
      </Button>
    </form>
  );
}

function SickLeaveEntryRule({ rules }: { rules: LeaveRulesSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-rules-sick-form">
      <input type="hidden" name="section" value="sick" />
      <SectionHeading>Entering sick leave</SectionHeading>
      <fieldset className="space-y-3">
        <legend className="text-sm text-muted-foreground">When can a day of sick leave be entered?</legend>
        {(Object.keys(SICK_LEAVE_ENTRY_LABELS) as SickLeaveEntry[]).map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="sickLeaveEntry"
              value={option}
              defaultChecked={rules.sickLeaveEntry === option}
              className="mt-1 size-4"
            />
            <span className="text-sm font-medium">{SICK_LEAVE_ENTRY_LABELS[option]}</span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        For several days, the last day decides. Applies to everyone, HR included, for new requests and for making
        sick leave longer. Sick leave already entered stays as it is.
      </p>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save sick leave rule"}
      </Button>
    </form>
  );
}

function AbsenceGapRule({ rules }: { rules: LeaveRulesSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  const [basis, setBasis] = useState<AbsenceGapBasis>(rules.absenceGapBasis);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-rules-absence-form">
      <input type="hidden" name="section" value="absences" />
      <SectionHeading>When separate requests count as one absence</SectionHeading>
      <p className="text-sm text-muted-foreground">
        Two requests of the same kind of leave (for example two sick leave requests) count as one absence when the
        person was back at work for no more than this many days in between. Document rules on each leave type count
        the whole absence, so an illness split into short requests still needs its certificate.
      </p>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Days back at work that still count as the same absence</span>
        <Input
          type="number"
          name="absenceGapDays"
          min={0}
          max={ABSENCE_GAP_DAYS_MAX}
          step={1}
          defaultValue={rules.absenceGapDays}
          className="w-28"
          required
        />
        <span className="block text-xs text-muted-foreground">0 = only requests that follow straight on.</span>
      </label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Count those days as</legend>
        {(Object.keys(ABSENCE_GAP_BASIS_LABELS) as AbsenceGapBasis[]).map((option) => (
          <label key={option} className="flex items-start gap-3">
            <input
              type="radio"
              name="absenceGapBasis"
              value={option}
              checked={basis === option}
              onChange={() => setBasis(option)}
              className="mt-1 size-4"
            />
            <span className="text-sm">{ABSENCE_GAP_BASIS_LABELS[option]}</span>
          </label>
        ))}
      </fieldset>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save absence rule"}
      </Button>
    </form>
  );
}

function WaitingPeriods({ leaveTypes }: { leaveTypes: LeaveRulesWaitRow[] }) {
  return (
    <section className="space-y-3" data-testid="leave-rules-waiting">
      <SectionHeading>When leave can be taken, and carried-over leave</SectionHeading>
      <p className="text-sm text-muted-foreground">
        Set on each leave type. The waiting period is counted from the start of each contract. HR can make an
        exception for one person, with the reason and authority, on{" "}
        <Link href="/people/leave/balances" className="text-primary hover:underline">
          Leave balances
        </Link>
        .
      </p>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {leaveTypes.map((type) => (
          <li key={type.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-heading">
                {type.name} <span className="text-xs text-muted-foreground">({type.code})</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {type.waitBeforeUseMonths
                  ? type.waitCountsEachYear
                    ? `Each year's allowance can be taken after ${type.waitBeforeUseMonths} month${type.waitBeforeUseMonths === 1 ? "" : "s"} of that year`
                    : `Can be taken after ${type.waitBeforeUseMonths} month${type.waitBeforeUseMonths === 1 ? "" : "s"} of the contract`
                  : "Can be taken from the first day"}
                {" · "}
                {type.minimumNoticeDays > 0
                  ? `Ask ${type.minimumNoticeDays} day${type.minimumNoticeDays === 1 ? "" : "s"} ahead`
                  : "No notice needed"}
                {" · "}
                {!type.carryForwardAllowed
                  ? "Unused leave is not carried over"
                  : type.carryForwardExpiryDays
                    ? `Carried-over leave must be taken within ${type.carryForwardExpiryDays} days`
                    : "Carried-over leave lasts the whole year"}
              </p>
            </div>
            <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/leave/types/${type.id}/edit`} />}>
              Change<span className="sr-only"> {type.name}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UseOrLose({ settings }: { settings: LeaveForfeitureSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveForfeitureSettings, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-forfeiture-form">
      <SectionHeading>Use it or lose it</SectionHeading>
      <p className="text-sm text-muted-foreground">
        Warn people that leave must be taken or it will be lost: unused vacation before the contract ends, and
        carried-over leave before its take-by date. Reminders repeat every two weeks until the leave is booked or lost.
      </p>

      <div className="max-w-xs">
        <label htmlFor="noticeDays" className="text-sm font-medium">
          Start warning (days before it is lost)
        </label>
        <Input
          id="noticeDays"
          name="noticeDays"
          type="number"
          min={1}
          max={365}
          defaultValue={settings.noticeDays}
          className="mt-2"
          required
        />
      </div>

      <label className="flex items-start gap-3">
        <input type="checkbox" name="warnCarriedOver" defaultChecked={settings.warnCarriedOver} className="mt-1 size-4" />
        <span>
          <span className="block text-sm font-medium">Warn before carried-over leave is lost</span>
          <span className="mt-1 block text-xs text-muted-foreground">
            For leave types with a take-by limit on carried-over days.
          </span>
        </span>
      </label>

      <p className="pt-2 text-sm font-medium text-heading">Who is told</p>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="notifyEmployee" defaultChecked={settings.notifyEmployee} className="mt-1 size-4" />
        <span className="text-sm font-medium">The employee</span>
      </label>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="notifySupervisor" defaultChecked={settings.notifySupervisor} className="mt-1 size-4" />
        <span className="text-sm font-medium">Their reporting officer</span>
      </label>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          name="notifyLeaveManagers"
          defaultChecked={settings.notifyLeaveManagers}
          className="mt-1 size-4"
        />
        <span>
          <span className="block text-sm font-medium">HR (people who manage leave)</span>
          <span className="mt-1 block text-xs text-muted-foreground">Users with the leave.manage permission.</span>
        </span>
      </label>
      <div>
        <label htmlFor="notifyHrRoleCodes" className="text-sm font-medium">
          Also these role codes
        </label>
        <input
          id="notifyHrRoleCodes"
          name="notifyHrRoleCodes"
          defaultValue={settings.notifyHrRoleCodes.join(", ")}
          className="mt-2 w-full max-w-md rounded-md border border-input bg-background px-3 py-2 text-sm"
          placeholder="e.g. HR_OFFICER"
        />
        <p className="mt-1 text-xs text-muted-foreground">The codes of the roles to tell, with commas between them. Leave as HR_OFFICER to tell HR.</p>
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="sendEmailAlerts" defaultChecked={settings.sendEmailAlerts} className="mt-1 size-4" />
        <span>
          <span className="block text-sm font-medium">Also send email</span>
          <span className="mt-1 block text-xs text-muted-foreground">For people with an email address on file.</span>
        </span>
      </label>

      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save use-it-or-lose-it alerts"}
      </Button>
    </form>
  );
}

/** One yes or no, saved on its own. */
function SwitchRule({ section, name, title, label, help, on }: { section: string; name: "secondCheck" | "officersSeeSickDocuments"; title: string; label: string; help: string; on: boolean }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid={`leave-rules-${section}-form`}>
      <input type="hidden" name="section" value={section} />
      <SectionHeading>{title}</SectionHeading>
      <label className="flex items-start gap-3">
        <input type="checkbox" name={name} defaultChecked={on} className="mt-1 size-4" />
        <span>
          <span className="block text-sm font-medium">{label}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{help}</span>
        </span>
      </label>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function LeaveRulesSettingsPanel({
  rules,
  forfeiture,
  leaveTypes,
}: {
  rules: LeaveRulesSettings;
  forfeiture: LeaveForfeitureSettings;
  leaveTypes: LeaveRulesWaitRow[];
}) {
  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-border bg-card p-5">
        <PersonalLeaveRule rules={rules} />
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <ShortNoticeRule rules={rules} />
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <SickLeaveEntryRule rules={rules} />
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <AbsenceGapRule rules={rules} />
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <SwitchRule
          section="medical"
          name="officersSeeSickDocuments"
          title="Medical documents"
          label="Officers deciding sick leave can open its documents"
          help="Untick to keep medical certificates between the employee and HR. Officers still see that a document is on file."
          on={rules.officersSeeSickDocuments}
        />
      </section>
      <section className="rounded-xl border border-border bg-card p-5">
        <SwitchRule
          section="checks"
          name="secondCheck"
          title="Second check on policy changes"
          label="Someone else checks a new version before it is activated"
          help="For employment profiles, events and sick leave policies. At least two people must manage leave. Versions already in force are not affected."
          on={rules.secondCheck}
        />
      </section>
      <WaitingPeriods leaveTypes={leaveTypes} />
      <section className="rounded-xl border border-border bg-card p-5">
        <UseOrLose settings={forfeiture} />
      </section>
    </div>
  );
}
