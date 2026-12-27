"use client";

import { Lock } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { checkLeaveEventAnswer, checkLeaveEventLimits, isLeaveEventWithoutPay, leaveEventConditions, LEAVE_EVENT_LIMITS, type LeaveEventCheck, type LeaveEventKindInUse, type LeaveEventProblem, type LeaveEventRecord, type LeaveEventVersionInUse } from "@/src/modules/hr/lib/leave-event";

/** What is typed so far. The event is held by its key, which stays the same when the dates move into another version. */
export type LeaveEventDraft = { key: string; relationship: string; eventDate: string; note: string; /** The event's statement is ticked. */ confirmed?: boolean };
export const EMPTY_LEAVE_EVENT: LeaveEventDraft = { key: "", relationship: "", eventDate: "", note: "" };

export type LeaveEventState = {
  kind: LeaveEventKindInUse | null;
  /** Something still to fill in. Not shown as an error while typing. */
  missing: LeaveEventProblem | null;
  check: LeaveEventCheck | null;
  /** False when the viewer isn't told the person's earlier events, so days left can't be stated. */
  historyKnown: boolean;
  /** Another event of this kind was paid too recently. Only said when the history is known. */
  withoutPay: boolean;
  ready: boolean;
};

/** The draft judged as the server will judge it. */
export function judgeLeaveEvent(input: JudgeInput): LeaveEventState {
  const state = judge(input);
  const { startDate, leaveTypeId, history, draft } = input;
  const withoutPay = state.check != null && history != null && state.kind != null
    && isLeaveEventWithoutPay({ kind: state.kind, leaveTypeId, relationship: state.kind.relationships.length > 0 ? draft.relationship : null, eventDate: state.kind.asksEventDate ? draft.eventDate : null, startDate }, history);
  return { ...state, historyKnown: history != null, withoutPay };
}

type JudgeInput = {
  version: LeaveEventVersionInUse;
  draft: LeaveEventDraft;
  leaveTypeId: string;
  contractId: string;
  startDate: string;
  endDate: string;
  quantity: number;
  history: readonly LeaveEventRecord[] | null;
  /** HR recording leave already approved: the event may be left out, and limits aren't asked. */
  pastRecord: boolean;
};

function judge(input: JudgeInput): Omit<LeaveEventState, "historyKnown" | "withoutPay"> {
  const { version, draft, startDate, endDate } = input;
  const kind = version.kinds.find((row) => row.key === draft.key) ?? null;
  if (!kind && input.pastRecord) return { kind: null, missing: null, check: null, ready: true };
  const relationship = kind?.relationships.includes(draft.relationship) ? draft.relationship : null;
  const eventDate = (kind?.asksEventDate && draft.eventDate) || null;
  const answer = checkLeaveEventAnswer(version, { eventKindId: kind?.id ?? "", relationship, eventDate, note: draft.note || null, confirmed: draft.confirmed === true }, { pastRecord: input.pastRecord });
  if (!answer.ok) return { kind, missing: { field: answer.field, message: answer.message }, check: null, ready: false };
  if (input.pastRecord || !startDate || !endDate || endDate < startDate) return { kind, missing: null, check: null, ready: true };
  const check = checkLeaveEventLimits({ kind: answer.kind, leaveTypeId: input.leaveTypeId, relationship, eventDate, startDate, endDate, quantity: input.quantity, contractId: input.contractId, history: input.history ?? [] });
  return { kind, missing: null, check, ready: check.problem == null };
}

const selectClass = "mt-2 h-9 w-full rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm";

/** Who can read what is written here. */
export function whoSeesLeaveEvent(isOnBehalf: boolean, approversSeeDetails: boolean): string {
  const who = isOnBehalf ? "this employee, HR and you" : "you and HR";
  return approversSeeDetails ? `Private: only ${who}, and the people deciding this request, can see this.` : `Private: only ${who} can see this. The people deciding are told only that HR has the details.`;
}

/** What the leave is for: the event, who it concerns, its date and a private note. */
export function LeaveEventFields({
  version,
  draft,
  state,
  isOnBehalf,
  optional,
  fieldErrors,
  onChange,
}: {
  version: LeaveEventVersionInUse;
  draft: LeaveEventDraft;
  state: LeaveEventState;
  isOnBehalf: boolean;
  optional: boolean;
  fieldErrors?: Record<string, string>;
  onChange: (values: Partial<LeaveEventDraft>) => void;
}) {
  const { kind, check } = state;
  const error = (field: string) => (fieldErrors?.[field] && state.check?.problem?.field !== field ? <p className="mt-1 text-xs text-destructive">{fieldErrors[field]}</p> : null);
  return (
    <section className="space-y-4 rounded-xl border border-border p-4" data-testid="leave-event">
      <div>
        <h3 className="text-sm font-semibold text-heading">What is it for?{optional ? " (optional)" : ""}</h3>
        <p className="mt-1 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
          {whoSeesLeaveEvent(isOnBehalf, version.approversSeeDetails)}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="leave-event-kind" className="text-sm font-medium">Event</label>
          <select id="leave-event-kind" className={selectClass} value={kind?.key ?? ""} onChange={(event) => onChange({ key: event.target.value })}>
            <option value="">Choose…</option>
            {version.kinds.map((row) => (
              <option key={row.key} value={row.key}>{row.name}</option>
            ))}
          </select>
          {error("eventKindId")}
        </div>
        {kind && kind.relationships.length > 0 ? (
          <div>
            <label htmlFor="leave-event-relationship" className="text-sm font-medium">Who does it concern?</label>
            <select id="leave-event-relationship" className={selectClass} value={kind.relationships.includes(draft.relationship) ? draft.relationship : ""} onChange={(event) => onChange({ relationship: event.target.value })}>
              <option value="">Choose…</option>
              {kind.relationships.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
            {error("eventRelationship")}
          </div>
        ) : null}
        {kind?.asksEventDate ? (
          <div>
            <label htmlFor="leave-event-date" className="text-sm font-medium">Date of the event</label>
            <Input id="leave-event-date" type="date" className="mt-2" value={draft.eventDate} onChange={(event) => onChange({ eventDate: event.target.value })} />
            {error("eventDate")}
          </div>
        ) : null}
      </div>
      {kind?.helpText ? <p className="text-sm text-muted-foreground">{kind.helpText}</p> : null}
      {kind && !optional && leaveEventConditions(kind).length > 0 ? (
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground" data-testid="leave-event-conditions">
          {leaveEventConditions(kind).map((line) => <li key={line}>{line}</li>)}
        </ul>
      ) : null}
      {kind?.needsDocument ? <p className="text-sm">Needs a document: {kind.documentKindName ?? "any supporting document"}. You can add it on the next step.</p> : null}
      {check?.problem ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm font-medium text-destructive" data-testid="leave-event-problem">
          {check.problem.message}
        </p>
      ) : check && check.daysAllowed != null && !state.historyKnown ? (
        <p className="text-sm text-muted-foreground">Up to {check.daysAllowed} days for this event, counting any already taken for it.</p>
      ) : check && check.daysAllowed != null ? (
        <p className="text-sm text-muted-foreground" data-testid="leave-event-left">
          {Math.round((check.daysAllowed - check.usedDays - check.requestedDays) * 100) / 100} of {check.daysAllowed} days for this event left after this.
        </p>
      ) : null}
      {state.withoutPay ? (
        <p className="rounded-lg bg-warning-bg p-3 text-sm font-medium text-warning-ink" data-testid="leave-event-without-pay">
          This leave would be without pay: another one of its kind was paid less than {kind?.paidOnceInMonths} months before it.
        </p>
      ) : null}
      {kind?.statement && !optional ? (
        <div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4" checked={draft.confirmed === true} onChange={(event) => onChange({ confirmed: event.target.checked })} data-testid="leave-event-statement" />
            <span>{isOnBehalf ? <span className="block text-xs text-muted-foreground">They have told us in writing:</span> : null}{kind.statement}</span>
          </label>
          {error("eventStatement")}
        </div>
      ) : null}
      {kind ? (
        <div>
          <label htmlFor="leave-event-note" className="text-sm font-medium">Private note (optional)</label>
          <Textarea id="leave-event-note" rows={2} maxLength={LEAVE_EVENT_LIMITS.note} className="mt-2" value={draft.note} onChange={(event) => onChange({ note: event.target.value })} />
          {error("eventNote")}
        </div>
      ) : null}
    </section>
  );
}
