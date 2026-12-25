"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToastAction } from "@/src/lib/use-toast-action";
import { saveSickCaseAlertSettings, type SickCaseAlertState } from "@/src/modules/hr/actions/sick-case-alert-settings";
import { DEFAULT_SICK_CASE_ALERTS, type SickCaseAlertSettings } from "@/src/modules/hr/lib/sick-case-alerts";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: SickCaseAlertState = { status: "idle", message: "" };

const FIELDS: { key: keyof SickCaseAlertSettings; label: string; hint: string }[] = [
  { key: "reviewWarningDays", label: "Review due (days before)", hint: "From each stage's “review every” days" },
  { key: "certificateWarningDays", label: "Certificate runs out (days before)", hint: "Only while the absence goes on past it" },
  { key: "nisWarningDays", label: "NIS claim deadline (days before)", hint: "Until a claim is sent" },
  { key: "readyToCloseDays", label: "Ready to close (days after the last sick day)", hint: "When nothing is left to decide" },
];

/** Sick leave policies: the one editor for when case reminders show. */
export function SickCaseAlertForm({ settings }: { settings: SickCaseAlertSettings }) {
  const router = useRouter();
  const [run, pending] = useToastAction(saveSickCaseAlertSettings, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3" data-testid="sick-case-alert-form">
      <p className="text-sm text-muted-foreground">
        Reminders show on Home and the calendar for people who decide sick leave. Pay held until decided always shows, from a week before the first held day.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <label key={field.key} className="space-y-1" htmlFor={`sick-alert-${field.key}`}>
            <span className="block text-sm">{field.label}</span>
            <Input id={`sick-alert-${field.key}`} name={field.key} type="number" min={0} step={1} defaultValue={settings[field.key]} className="w-28" disabled={pending} />
            <span className="block text-xs text-muted-foreground">
              {field.hint}; {DEFAULT_SICK_CASE_ALERTS[field.key]} by default.
            </span>
          </label>
        ))}
      </div>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save reminders"}
      </Button>
    </form>
  );
}
