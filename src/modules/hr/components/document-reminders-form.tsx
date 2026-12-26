"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction } from "@/src/lib/use-toast-action";
import { setDocumentReminders, type DocumentRemindersState } from "@/src/modules/hr/actions/document-reminders";
import {
  MAX_FIRST_REMINDER_DAYS,
  MIN_FIRST_REMINDER_DAYS,
  type DocumentReminderSettings,
} from "@/src/modules/hr/lib/document-expiry";

const idle: DocumentRemindersState = { status: "idle", message: "" };

function Tick({ name, label, hint, checked, disabled }: { name?: string; label: string; hint?: string; checked: boolean; disabled: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 border-b border-border py-2.5 last:border-b-0 has-disabled:cursor-default">
      <input type="checkbox" name={name} defaultChecked={checked} disabled={disabled} className="mt-0.5 size-5 shrink-0 accent-primary" />
      <span>
        <span className="block text-sm font-semibold text-heading">{label}</span>
        {hint ? <span className="block text-[0.8125rem] text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
  );
}

/** Settings → Employment setup: the one editor for document expiry reminders. */
export function DocumentRemindersForm({ settings, canChange }: { settings: DocumentReminderSettings; canChange: boolean }) {
  const router = useRouter();
  const [run, pending] = useToastAction(setDocumentReminders, idle, () => router.refresh());
  const off = !canChange || pending;
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-4" data-testid="document-reminders-form">
      <label className="block space-y-1.5" htmlFor="document-reminders-first">
        <span className="block text-sm font-semibold text-heading">First reminder (days before)</span>
        <Input
          id="document-reminders-first"
          name="firstDays"
          type="number"
          min={MIN_FIRST_REMINDER_DAYS}
          max={MAX_FIRST_REMINDER_DAYS}
          step={1}
          required
          defaultValue={settings.firstDays}
          disabled={off}
          className="w-40"
        />
      </label>
      <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className="text-sm font-semibold text-heading">Remind again</legend>
          <Tick name="at30" label="30 days before" checked={settings.at30} disabled={off} />
          <Tick name="at7" label="7 days before" checked={settings.at7} disabled={off} />
          <Tick name="onDay" label="On the day it runs out" checked={settings.onDay} disabled={off} />
          <Tick name="weekly" label="Every week after that" hint="Until a new copy is added or it is marked not needed" checked={settings.weekly} disabled={off} />
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="text-sm font-semibold text-heading">Who is reminded</legend>
          <Tick name="person" label="The person" hint="Only for documents they can see in their own file" checked={settings.person} disabled={off} />
          <Tick label="HR" hint="Always on, so nothing is missed. It also shows on HR's Home from 30 days before" checked disabled />
          <Tick name="manager" label="Their manager" hint="Sees the document name and date, never the copy" checked={settings.manager} disabled={off} />
        </fieldset>
      </div>
      {canChange ? (
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only people who may manage employment setup can change this.</p>
      )}
    </form>
  );
}
