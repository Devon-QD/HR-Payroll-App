"use client";

import { useState, useTransition } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { CalmCard } from "@/src/components/record/detail";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { tryLifecycleTemplate } from "@/src/modules/hr/actions/manage-lifecycle-tasks";
import { taskSteps } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import { findCircle, type TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";
import type { TrialResult } from "@/src/modules/hr/services/lifecycle-template-trial";

type Line = { taskKey: string; label: string; note?: string; warn?: boolean; optional: boolean };

/** Read-only picture of the order, worked out from "Do these first". */
function Steps({ steps }: { steps: Line[][] }) {
  return (
    <ol className="space-y-3">
      {steps.map((tasks, i) => (
        <li key={i} className="grid gap-2 sm:grid-cols-[7rem_1fr]">
          <p className="text-sm font-medium">Step {i + 1}{tasks.length > 1 ? <span className="block text-xs font-normal text-muted-foreground">Any order</span> : null}</p>
          <ul className="grid gap-2 border-l-2 border-border pl-3 sm:grid-cols-2">
            {tasks.map((t) => (
              <li key={t.taskKey} className="rounded-lg border border-border px-3 py-2 text-sm">
                {t.label || "New task"}{t.optional ? <Badge variant="outline" className="ml-2">Optional</Badge> : null}
                {t.note ? <span className={`block text-xs ${t.warn ? "text-destructive" : "text-muted-foreground"}`}>{t.note}</span> : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/** The order tasks can be done in, and a trial on one person. Saves nothing. */
export function LifecycleTemplateTrial({ kind, tasks, people, today }: { kind: LifecycleKind; tasks: TemplateTaskInput[]; people: { id: string; name: string }[]; today: string }) {
  const [employeeId, setEmployee] = useState("");
  const [date, setDate] = useState(today);
  const [result, setResult] = useState<{ for: string; answer: TrialResult } | null>(null);
  const [pending, start] = useTransition();
  const asked = JSON.stringify([tasks, employeeId, date]);
  // An answer about something that has since changed is not shown.
  const answer = result?.for === asked ? result.answer : null;
  const run = () => start(async () => {
    try {
      setResult({ for: asked, answer: await tryLifecycleTemplate({ kind, tasks, employeeId, date }) });
    } catch {
      setResult({ for: asked, answer: { ok: false, message: "It could not be tried. Check your connection and try again." } });
    }
  });
  if (!tasks.length) return null;
  return (
    <CalmCard title="Order and trial">
      <div className="mb-5 grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div>
          <FieldLabel htmlFor="trial-person">Try it on</FieldLabel>
          <select id="trial-person" className="mt-1.5 w-full" value={employeeId} onChange={(e) => setEmployee(e.target.value)}>
            <option value="">Choose a person…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="trial-date">{kind === "onboarding" ? "Start date" : "Last working day"}</FieldLabel>
          <Input id="trial-date" type="date" className="mt-1.5" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <Button type="button" variant="outline" disabled={!employeeId || !date || pending} onClick={run}>{pending ? "Trying…" : "Try it"}</Button>
      </div>
      <div aria-live="polite">
        {answer && !answer.ok ? <p className="mb-3 text-sm text-destructive">{answer.message}</p> : null}
        {answer?.ok ? (
          <p className="mb-3 text-sm">
            What {answer.person} would get. Nothing was saved or sent.
            {answer.leftOut.length ? <span className="block text-muted-foreground">Left out: {answer.leftOut.join(", ")}.</span> : null}
          </p>
        ) : null}
      </div>
      {answer?.ok ? (
        <Steps steps={answer.steps.map((s) => s.map((t) => ({ taskKey: t.taskKey, label: t.label, optional: !t.mandatory, warn: t.nobody, note: `${t.who}${t.due ? ` · due ${formatDisplayDate(t.due)}` : ""}` })))} />
      ) : findCircle(tasks) ? (
        <p className="text-sm text-destructive">Some tasks wait for each other, so there is no order to show.</p>
      ) : (
        <Steps steps={taskSteps(tasks).map((s) => s.map((t) => ({ taskKey: t.taskKey, label: t.label, optional: !t.mandatory })))} />
      )}
    </CalmCard>
  );
}
