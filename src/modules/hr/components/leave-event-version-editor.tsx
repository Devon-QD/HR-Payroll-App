"use client";

import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, CircleAlert, Plus, Save, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useToastAction } from "@/src/lib/use-toast-action";
import { activateLeaveEventVersion, discardLeaveEventDraft, newLeaveEventDraft, saveLeaveEventDraft, type LeaveEventRulesState } from "@/src/modules/hr/actions/manage-leave-events";
import { checkLeaveEventKinds, describeLeaveEvent, LEAVE_EVENT_LIMITS, type LeaveEventKindRow, type LeaveEventPeriod } from "@/src/modules/hr/lib/leave-event";

const idle: LeaveEventRulesState = { status: "idle", message: "" };
const selectClass = "h-9 w-full rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm";
const PERIOD_CHOICES: [LeaveEventPeriod, string][] = [
  ["CALENDAR_YEAR", "in a calendar year"],
  ["CONTRACT", "in one contract"],
  ["LAST_MONTHS", "in a number of months"],
  ["EVER", "while employed here"],
];

type Row = LeaveEventKindRow & { /** As typed, so a new line can be started. */ people: string };
const toRow = (kind: LeaveEventKindRow): Row => ({ ...rulesOf(kind), people: kind.relationships.join("\n") });
/** Only what is saved, in one order, so "unsaved changes" compares like with like. */
function rulesOf(row: LeaveEventKindRow): LeaveEventKindRow {
  const { key, name, helpText, relationships, asksEventDate, daysAllowed, dayBasis, maxEvents, period, periodMonths, startsWithinDaysBefore, startsWithinDaysAfter, needsDocument, documentKindId } = row;
  // Older drafts hold no conditions: nothing asked.
  const { minimumServiceMonths = null, minimumDaysWorked = null, daysWorkedMonths = null, noticeDaysBeforeEvent = null, statement = null, paidOnceInMonths = null } = row;
  return { key, name, helpText, relationships, asksEventDate, daysAllowed, dayBasis, maxEvents, period, periodMonths, startsWithinDaysBefore, startsWithinDaysAfter, needsDocument, documentKindId, minimumServiceMonths, minimumDaysWorked, daysWorkedMonths, noticeDaysBeforeEvent, statement, paidOnceInMonths };
}

export function NewLeaveEventDraftButton({ leaveTypeId, label }: { leaveTypeId: string; label: string }) {
  const router = useRouter();
  const [start, busy] = useToastAction(newLeaveEventDraft, idle, () => router.refresh());
  return (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      onClick={() => {
        const data = new FormData();
        data.set("leaveTypeId", leaveTypeId);
        start(data);
      }}
    >
      <Plus />
      {label}
    </Button>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid content-start gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/** One draft: the events a leave is given for and the limits of each. */
export function LeaveEventVersionEditor({
  versionId,
  version,
  initial,
  approversSee,
  documentKinds,
  openRequests,
  today,
}: {
  versionId: string;
  version: number;
  initial: LeaveEventKindRow[];
  approversSee: boolean;
  documentKinds: { id: string; name: string }[];
  openRequests: number;
  today: string;
}) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [rows, setRows] = useState<Row[]>(() => initial.map(toRow));
  const [seeDetails, setSeeDetails] = useState(approversSee);
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const kinds = rows.map(rulesOf);
  const current = JSON.stringify({ kinds, seeDetails });
  const [saved, setSaved] = useState(() => JSON.stringify({ kinds: initial.map(rulesOf), seeDetails: approversSee }));
  const [save, saving] = useToastAction(saveLeaveEventDraft, idle, () => {
    setSaved(current);
    router.refresh();
  });
  const [activate, activating] = useToastAction(activateLeaveEventVersion, idle, () => router.refresh());
  const [discard, discarding] = useToastAction(discardLeaveEventDraft, idle, () => router.refresh());
  const busy = saving || activating || discarding;
  const dirty = current !== saved;
  const problems = checkLeaveEventKinds(kinds, documentKinds);

  const change = (index: number, values: Partial<Row>) => setRows((list) => list.map((row, at) => (at === index ? { ...row, ...values } : row)));
  const move = (index: number, by: number) =>
    setRows((list) => {
      const next = [...list];
      const [row] = next.splice(index, 1);
      next.splice(index + by, 0, row!);
      return next;
    });
  const add = () =>
    setRows((list) => [
      ...list,
      { key: crypto.randomUUID(), name: "", helpText: null, relationships: [], people: "", asksEventDate: true, daysAllowed: null, dayBasis: "CHARGEABLE", maxEvents: null, period: null, periodMonths: null, startsWithinDaysBefore: null, startsWithinDaysAfter: null, needsDocument: false, documentKindId: null },
    ]);
  const number = (value: string) => (value.trim() === "" || Number.isNaN(Number(value)) ? null : Number(value));

  return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-5" data-testid="leave-event-draft">
      <div>
        <h2 className="text-[0.9375rem] font-semibold text-heading">Version {version} · Draft</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Leave a limit blank where none applies. Take each number from the Act, circular, agreement or contract that sets it.
        </p>
      </div>

      <ul className="space-y-4">
        {rows.map((row, index) => (
          <li key={row.key} className="space-y-4 rounded-lg border border-border p-4" data-testid="leave-event-row">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Event">
                  <Input value={row.name} maxLength={LEAVE_EVENT_LIMITS.name} placeholder="For example, Death in the family" disabled={busy} onChange={(event) => change(index, { name: event.target.value })} />
                </Field>
              </div>
              <span className="flex">
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${row.name || "event"} up`} disabled={busy || index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${row.name || "event"} down`} disabled={busy || index === rows.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${row.name || "event"}`} disabled={busy} onClick={() => setRows((list) => list.filter((_, at) => at !== index))}><Trash2 /></Button>
              </span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Who it may concern" hint="One on each line, such as Parent. Blank: not asked.">
                <textarea
                  rows={3}
                  className="w-full rounded-[var(--radius-control)] border border-input bg-card px-3 py-2 text-sm"
                  value={row.people}
                  disabled={busy}
                  onChange={(event) => change(index, { people: event.target.value, relationships: [...new Set(event.target.value.split("\n").map((name) => name.trim().slice(0, LEAVE_EVENT_LIMITS.relationship)).filter(Boolean))].slice(0, LEAVE_EVENT_LIMITS.relationships) })}
                />
              </Field>
              <Field label="Note for the employee (optional)">
                <Input value={row.helpText ?? ""} maxLength={LEAVE_EVENT_LIMITS.helpText} disabled={busy} onChange={(event) => change(index, { helpText: event.target.value || null })} />
              </Field>
              <Field label="Days for each event" hint="Blank: no limit; the people deciding judge it.">
                <span className="flex gap-2">
                  <Input type="number" min={0} step="0.5" className="w-24" value={row.daysAllowed ?? ""} disabled={busy} onChange={(event) => change(index, { daysAllowed: number(event.target.value) })} />
                  <select aria-label="Days counted as" className={selectClass} value={row.dayBasis} disabled={busy} onChange={(event) => change(index, { dayBasis: event.target.value === "CALENDAR" ? "CALENDAR" : "CHARGEABLE" })}>
                    <option value="CHARGEABLE">working days</option>
                    <option value="CALENDAR">calendar days</option>
                  </select>
                </span>
              </Field>
              <Field label="How often" hint="Blank: as often as it happens.">
                <span className="flex flex-wrap gap-2">
                  <Input type="number" min={1} step="1" className="w-20" value={row.maxEvents ?? ""} disabled={busy} onChange={(event) => { const maxEvents = number(event.target.value); change(index, maxEvents == null ? { maxEvents, period: null, periodMonths: null } : { maxEvents, period: row.period ?? "CALENDAR_YEAR" }); }} />
                  <select aria-label="Over which time" className={`${selectClass} min-w-40 flex-1`} value={row.period ?? "CALENDAR_YEAR"} disabled={busy || row.maxEvents == null} onChange={(event) => { const period = event.target.value as LeaveEventPeriod; change(index, { period, periodMonths: period === "LAST_MONTHS" ? row.periodMonths : null }); }}>
                    {PERIOD_CHOICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  {row.period === "LAST_MONTHS" ? <Input type="number" min={1} step="1" aria-label="Number of months" placeholder="Months" className="w-24" value={row.periodMonths ?? ""} disabled={busy} onChange={(event) => change(index, { periodMonths: number(event.target.value) })} /> : null}
                </span>
              </Field>
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4" checked={row.asksEventDate} disabled={busy} onChange={(event) => change(index, event.target.checked ? { asksEventDate: true } : { asksEventDate: false, minimumServiceMonths: null, minimumDaysWorked: null, daysWorkedMonths: null, noticeDaysBeforeEvent: null, startsWithinDaysBefore: null, startsWithinDaysAfter: null })} />
                  Ask for the date of the event
                </label>
                {row.asksEventDate ? (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Starts at most … days before"><Input type="number" min={0} step="1" value={row.startsWithinDaysBefore ?? ""} disabled={busy} onChange={(event) => change(index, { startsWithinDaysBefore: number(event.target.value) })} /></Field>
                    <Field label="Starts at most … days after"><Input type="number" min={0} step="1" value={row.startsWithinDaysAfter ?? ""} disabled={busy} onChange={(event) => change(index, { startsWithinDaysAfter: number(event.target.value) })} /></Field>
                  </div>
                ) : <p className="text-xs text-muted-foreground">Without a date, each request counts as a new event.</p>}
              </div>
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4" checked={row.needsDocument} disabled={busy} onChange={(event) => change(index, { needsDocument: event.target.checked, documentKindId: event.target.checked ? row.documentKindId : null })} />
                  Needs a document
                </label>
                {row.needsDocument ? (
                  <select aria-label="Document asked for" className={selectClass} value={row.documentKindId ?? ""} disabled={busy} onChange={(event) => change(index, { documentKindId: event.target.value || null })}>
                    <option value="">Any supporting document</option>
                    {documentKinds.map((kind) => <option key={kind.id} value={kind.id}>{kind.name}</option>)}
                  </select>
                ) : null}
              </div>
            </div>
            <details className="rounded-lg border border-border px-4 py-3" data-testid="leave-event-conditions-editor" open={[row.minimumServiceMonths, row.minimumDaysWorked, row.noticeDaysBeforeEvent, row.statement, row.paidOnceInMonths].some((value) => value != null) || undefined}>
              <summary className="cursor-pointer text-sm font-medium">Who can have it, notice and pay</summary>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {row.asksEventDate ? (
                  <>
                    <Field label="Months of service by the event" hint="Blank: none. HR can waive it, and the notice, for one person.">
                      <Input type="number" min={1} step="1" className="w-24" value={row.minimumServiceMonths ?? ""} disabled={busy} onChange={(event) => change(index, { minimumServiceMonths: number(event.target.value) })} />
                    </Field>
                    <Field label="Days of notice before the event" hint="Counted from the day the request is sent. Blank: none.">
                      <Input type="number" min={1} step="1" className="w-24" value={row.noticeDaysBeforeEvent ?? ""} disabled={busy} onChange={(event) => change(index, { noticeDaysBeforeEvent: number(event.target.value) })} />
                    </Field>
                    <Field label="People paid by the day" hint="Counted from their time sheets, in place of the months of service.">
                      <span className="flex flex-wrap items-center gap-2">
                        <Input type="number" min={1} step="1" aria-label="Days worked needed" className="w-24" value={row.minimumDaysWorked ?? ""} disabled={busy} onChange={(event) => change(index, { minimumDaysWorked: number(event.target.value) })} />
                        <span>days worked in</span>
                        <Input type="number" min={1} step="1" aria-label="Months the days worked are counted over" className="w-20" value={row.daysWorkedMonths ?? ""} disabled={busy} onChange={(event) => change(index, { daysWorkedMonths: number(event.target.value) })} />
                        <span>months</span>
                      </span>
                    </Field>
                  </>
                ) : null}
                <Field label="Paid once in … months" hint="Another event of this kind sooner than that is allowed, without pay. Blank: always paid as the leave type says.">
                  <Input type="number" min={1} step="1" className="w-24" value={row.paidOnceInMonths ?? ""} disabled={busy} onChange={(event) => change(index, { paidOnceInMonths: number(event.target.value) })} />
                </Field>
                <Field label="What they must confirm" hint="They tick this when asking, and the words are kept with the request. Blank: nothing.">
                  <Input value={row.statement ?? ""} maxLength={LEAVE_EVENT_LIMITS.statement} placeholder="For example, I intend to return to work after this leave" disabled={busy} onChange={(event) => change(index, { statement: event.target.value || null })} />
                </Field>
              </div>
            </details>
            <p className="text-xs text-muted-foreground">{describeLeaveEvent({ ...row, documentKindName: documentKinds.find((kind) => kind.id === row.documentKindId)?.name }).join(" · ")}</p>
          </li>
        ))}
      </ul>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No events. Activated like this, the leave stops asking what it is for.</p> : null}
      <Button type="button" size="sm" variant="outline" disabled={busy || rows.length >= LEAVE_EVENT_LIMITS.kinds} onClick={add}><Plus />Add an event</Button>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4" checked={seeDetails} disabled={busy} onChange={(event) => setSeeDetails(event.target.checked)} />
        <span>
          <span className="block font-medium">The people deciding may see the event and its documents</span>
          <span className="block text-xs text-muted-foreground">Unticked: only the employee, whoever sent it for them, and HR. Everyone else always sees just &ldquo;Leave&rdquo;.</span>
        </span>
      </label>

      {problems.length > 0 ? (
        <ul className="space-y-1 text-sm text-destructive">
          {problems.map((problem) => (
            <li key={problem} className="flex items-start gap-2"><CircleAlert className="mt-0.5 size-4 shrink-0" />{problem}</li>
          ))}
        </ul>
      ) : null}

      {openRequests > 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="leave-event-impact">
          {openRequests === 1 ? "1 request for this leave is" : `${openRequests} requests for this leave are`} waiting or still to come. {openRequests === 1 ? "It keeps" : "They keep"} what {openRequests === 1 ? "it was" : "they were"} sent with.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          disabled={busy || !dirty || problems.length > 0}
          onClick={() => {
            const data = new FormData();
            data.set("versionId", versionId);
            data.set("kinds", JSON.stringify(kinds));
            if (seeDetails) data.set("approversSeeDetails", "on");
            save(data);
          }}
        >
          <Save />
          Save draft
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            if (!(await confirm({ title: `Discard version ${version}?`, description: "The draft is kept in the history as discarded.", confirmLabel: "Discard", tone: "destructive" }))) return;
            const data = new FormData();
            data.set("versionId", versionId);
            discard(data);
          }}
        >
          Discard draft
        </Button>
        {dirty ? <span className="text-sm text-muted-foreground">Unsaved changes. Save before activating.</span> : null}
      </div>

      <form
        className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
        data-testid="leave-event-activate"
        onSubmit={(event) => {
          event.preventDefault();
          activate(new FormData(event.currentTarget));
        }}
      >
        <input type="hidden" name="versionId" value={versionId} />
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">For leave starting from</span>
          <Input type="date" name="effectiveFrom" min={today} value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} disabled={busy || dirty} required />
        </label>
        <label className="grid min-w-48 flex-1 gap-1.5 text-sm">
          <span className="font-medium">What changed (optional)</span>
          <Input name="changeNote" maxLength={LEAVE_EVENT_LIMITS.changeNote} disabled={busy || dirty} />
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="reviewed" className="size-4" disabled={busy || dirty} required />
          I have checked the events, their limits and who sees the details
        </label>
        <Button type="submit" size="sm" disabled={busy || dirty || problems.length > 0}>Activate version {version}</Button>
      </form>
      {dialog}
    </section>
  );
}
