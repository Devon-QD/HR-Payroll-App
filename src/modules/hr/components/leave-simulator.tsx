"use client";

import { CircleAlert, CircleCheck, Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { tryLeavePolicy, type TryLeaveState } from "@/src/modules/hr/actions/try-leave-policy";
import type { SimulationOptions } from "@/src/modules/hr/data/get-simulation-options";
import type { SimulationResult } from "@/src/modules/hr/lib/leave-simulation";
import { LEAVE_MISSING_DOCUMENT_LABELS, type LeaveMissingDocumentMode } from "@/src/modules/hr/lib/leave-document-rules";

const idle: TryLeaveState = { status: "idle", message: "" };
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const card = "rounded-xl border border-border bg-card p-5";
const KINDS_OF_EMPLOYMENT = [
  ["CONTRACT", "Contract"],
  ["PERMANENT", "Permanent"],
  ["TEMPORARY", "Temporary"],
  ["PART_TIME", "Part time"],
  ["INTERN", "Intern"],
  ["CONSULTANT", "Consultant"],
] as const;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Choice({ label, name, options, empty, value, onChange }: { label: string; name: string; options: readonly { id: string; name: string }[]; empty: string; value?: string; onChange?: (value: string) => void }) {
  return (
    <Field label={label}>
      <select name={name} className={selectClass} {...(onChange ? { value, onChange: (event) => onChange(event.target.value) } : { defaultValue: "" })}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function LeaveSimulator({ options }: { options: SimulationOptions }) {
  const [madeUp, setMadeUp] = useState(false);
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [eventId, setEventId] = useState("");
  const [state, onSubmit, pending] = useKeepValuesFormAction(async (previous: TryLeaveState, formData: FormData) => {
    const result = await tryLeavePolicy(previous, formData);
    if (result.status === "error") toast.error(result.message);
    return result;
  }, idle);
  const events = options.leaveTypes.find((row) => row.id === leaveTypeId)?.events ?? [];
  const event = events.find((row) => row.id === eventId);
  const grid = "grid gap-4 sm:grid-cols-2 xl:grid-cols-3";
  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} className={`${card} space-y-5`} data-testid="leave-simulator">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-heading">Who</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="subject" value="PERSON" className="size-4" checked={!madeUp} onChange={() => setMadeUp(false)} />
              Someone here
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="subject" value="MADE_UP" className="size-4" checked={madeUp} onChange={() => setMadeUp(true)} />
              A made-up person
            </label>
          </div>
          <div className={grid}>
            {madeUp ? (
              <>
                <Field label="Contract starts"><Input type="date" name="contractStart" required /></Field>
                <Field label="Contract ends (empty: no end)"><Input type="date" name="contractEnd" /></Field>
                <Field label="Service counts from (empty: contract start)"><Input type="date" name="serviceFrom" /></Field>
                <Field label="Monthly salary"><Input type="number" name="monthlySalary" min="0" step="0.01" inputMode="decimal" /></Field>
                <Field label="Kind of employment">
                  <select name="employmentType" className={selectClass} defaultValue="CONTRACT">
                    {KINDS_OF_EMPLOYMENT.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
                {options.jobClasses.length > 0 ? <Choice label="Job class" name="jobClassificationId" options={options.jobClasses} empty="None" /> : null}
                <Choice label="Same approvers as" name="routeLikeEmployeeId" options={options.people} empty="Don't show approvers" />
              </>
            ) : (
              <Choice label="Person" name="employeeId" options={options.people} empty="Choose…" />
            )}
            <Choice label="Employment profile to try" name="profileVersionId" options={options.versions} empty={madeUp ? "No profile" : "The one in force for them"} />
          </div>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-heading">Leave</legend>
          <div className={grid}>
            <Choice label="Leave" name="leaveTypeId" options={options.leaveTypes} empty="Choose…" value={leaveTypeId} onChange={(value) => { setLeaveTypeId(value); setEventId(""); }} />
            <Field label="First day"><Input type="date" name="startDate" required /></Field>
            <Field label="Last day"><Input type="date" name="endDate" required /></Field>
            {events.length > 0 ? <Choice label="What it is for" name="eventKindId" options={events} empty="Choose…" value={eventId} onChange={setEventId} /> : null}
            {event && event.relationships.length > 0 ? <Choice label="Who it concerns" name="eventRelationship" options={event.relationships.map((name) => ({ id: name, name }))} empty="Choose…" /> : null}
            {event?.asksDate ? <Field label="Date of the event"><Input type="date" name="eventDate" /></Field> : null}
            <Field label="Earlier leave of this kind, first day"><Input type="date" name="earlierStart" /></Field>
            <Field label="Earlier leave of this kind, last day"><Input type="date" name="earlierEnd" /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="hasDocument" className="size-4" />
            The supporting document is attached
          </label>
        </fieldset>
        <Button type="submit" size="sm" disabled={pending}>
          <Play />
          {pending ? "Working it out…" : "Try it"}
        </Button>
      </form>
      {state.status === "success" && state.result ? <Outcome result={state.result} /> : null}
    </div>
  );
}

function Outcome({ result }: { result: SimulationResult }) {
  const { entitlement, documents, route } = result;
  const heading = "text-[0.9375rem] font-semibold text-heading";
  const number = (label: string, value: string) => (
    <div className="rounded-lg bg-muted/40 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-heading">{value}</p>
    </div>
  );
  return (
    <section className={`${card} space-y-5`} data-testid="leave-simulation-result" aria-live="polite">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-heading">
          {result.allowed ? <CircleCheck className="size-5 shrink-0" /> : <CircleAlert className="size-5 shrink-0 text-destructive" />}
          {result.allowed ? "This request could be sent" : "This request would be refused"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {result.who}, {result.leaveName}. This is a trial: nothing was saved, sent or taken from a balance.
        </p>
      </div>
      {result.problems.length > 0 ? <ul className="list-disc space-y-1 pl-5 text-sm text-destructive" data-testid="simulation-problems">{result.problems.map((text) => <li key={text}>{text}</li>)}</ul> : null}
      {result.warnings.length > 0 ? (
        <div className="text-sm">
          <h3 className={heading}>To note</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">{result.warnings.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {number("Days asked for", result.daysAsked == null ? "Not known" : String(result.daysAsked))}
        {entitlement ? (
          <>
            {number(`Days given to ${formatDisplayDate(entitlement.to)}`, String(entitlement.days))}
            {number("Days left before", String(entitlement.available))}
            {number("Days left after", entitlement.after == null ? "Not worked out" : String(entitlement.after))}
          </>
        ) : (
          number("Balance", "None")
        )}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="text-sm">
          <h3 className={heading}>Documents</h3>
          {documents.needed.length === 0 ? <p className="mt-1 text-muted-foreground">None needed.</p> : (
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {documents.needed.map((name) => <li key={name}>{name}</li>)}
              {documents.why.map((text) => <li key={text} className="text-muted-foreground">{text}</li>)}
              {documents.when ? <li className="text-muted-foreground">{LEAVE_MISSING_DOCUMENT_LABELS[documents.when as LeaveMissingDocumentMode]}.</li> : null}
            </ul>
          )}
        </div>
        <div className="text-sm" data-testid="simulation-route">
          <h3 className={heading}>Who would decide</h3>
          {route.name ? <p className="mt-1 text-muted-foreground">{route.name}</p> : null}
          {route.message ? <p className="mt-1">{route.message}</p> : null}
          <ol className="mt-1 list-decimal space-y-1 pl-5">{route.steps.map((step, index) => <li key={index}>{step.label}: {step.who}</li>)}</ol>
        </div>
        <div className="text-sm">
          <h3 className={heading}>Pay</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">{result.pay.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      </div>
      <div>
        <h3 className={heading}>Why</h3>
        <dl className="mt-1 divide-y divide-border text-sm" data-testid="simulation-reasons">
          {result.reasons.map((row, index) => (
            <div key={index} className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd>{row.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
