"use client";

import Link from "next/link";
import { useEffect } from "react";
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
  PERSONAL_FROM_VACATION_LABELS,
  PERSONAL_FROM_VACATION_MODES,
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
  CONTRACT:
    "Each contract year decides: when personal days are set on the contract year, personal leave also comes off vacation.",
  ALWAYS: "Every personal leave day is also taken off the person's vacation leave.",
  NEVER: "Personal leave has its own balance and never touches vacation leave.",
};

function PersonalLeaveRule({ rules }: { rules: LeaveRulesSettings }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveRules, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-4" data-testid="leave-rules-personal-form">
      <SectionHeading>Personal leave</SectionHeading>
      <fieldset className="space-y-3">
        <legend className="text-sm text-muted-foreground">Is personal leave taken from vacation leave?</legend>
        {PERSONAL_FROM_VACATION_MODES.map((mode) => (
          <label key={mode} className="flex items-start gap-3">
            <input
              type="radio"
              name="personalFromVacation"
              value={mode}
              defaultChecked={rules.personalFromVacation === mode}
              className="mt-1 size-4"
            />
            <span>
              <span className="block text-sm font-medium">{PERSONAL_FROM_VACATION_LABELS[mode]}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{PERSONAL_HELP[mode]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Applies to new requests and date changes. Leave already booked keeps what it took.
      </p>
      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save personal leave rule"}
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
                  ? `Can be taken after ${type.waitBeforeUseMonths} month${type.waitBeforeUseMonths === 1 ? "" : "s"} of the contract`
                  : "Can be taken from the first day"}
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
          placeholder="HR_OFFICER"
        />
        <p className="mt-1 text-xs text-muted-foreground">Comma-separated access role codes (defaults to HR_OFFICER).</p>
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
      <WaitingPeriods leaveTypes={leaveTypes} />
      <section className="rounded-xl border border-border bg-card p-5">
        <UseOrLose settings={forfeiture} />
      </section>
    </div>
  );
}
