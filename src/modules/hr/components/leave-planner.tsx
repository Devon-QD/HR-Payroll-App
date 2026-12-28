"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, Bookmark, CalendarRange, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  createLeaveRequest,
  type LeaveRequestFormState,
} from "@/src/modules/hr/actions/create-leave-request";
import {
  loadLeavePlan,
  searchLeavePlanPeople,
  type LeavePlanPerson,
} from "@/src/modules/hr/actions/leave-plan";
import {
  previewLeaveRequestRoute,
  type LeaveRequestRoutePreview,
} from "@/src/modules/hr/actions/preview-leave-request-route";
import type { LeaveCalendarEntry, LeaveCalendarTeam } from "@/src/modules/hr/data/get-leave-calendar";
import type { NewLeaveRequestData } from "@/src/modules/hr/data/get-new-leave-request-data";
import type { LeavePlanAccess } from "@/src/modules/hr/data/get-leave-plan-access";
import { sickLeaveAheadMessage } from "@/src/modules/hr/lib/leave-rules";
import { previewLeaveDocuments } from "@/src/modules/hr/lib/leave-document-preview";
import { forecastLeave } from "@/src/modules/hr/lib/leave-forecast";
import { planCover, type PlanRange } from "@/src/modules/hr/lib/leave-plan";
import {
  deleteLeavePlanDraft,
  listLeavePlanDrafts,
  saveLeavePlanDraft,
} from "@/src/modules/hr/actions/leave-plan-drafts";
import type { LeavePlanDraft } from "@/src/modules/hr/lib/leave-plan-drafts";

const idle: LeaveRequestFormState = { status: "idle", message: "" };

const dayFmt = new Intl.DateTimeFormat("en-TT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00.000Z`));
const qty = (value: string | number) =>
  new Intl.NumberFormat("en-TT", { maximumFractionDigits: 2 }).format(Number(value));
const days = (n: number) => `${qty(n)} ${Math.abs(n) === 1 ? "day" : "days"}`;

type Person = { id: string | null; name: string };

/**
 * Plan my leave: pick days on Who's Out, see what they cost and what they do
 * to the team, then send the request. The same figures as the leave form
 * (forecastLeave) and the same server action (createLeaveRequest), so a plan
 * sent from here is an ordinary leave request. A plan can be saved instead
 * and opened again later; saved plans are yours alone and reserve nothing.
 */
export function LeavePlanner({
  access,
  viewerEmployeeId,
  range,
  pickingEnd,
  onClearRange,
  onPickRange,
  onClose,
  teams,
  entries,
  holidays,
  windowFrom,
  windowTo,
  today,
}: {
  access: LeavePlanAccess;
  viewerEmployeeId: string | null;
  range: PlanRange | null;
  /** The first day is picked and the next click ends the range. */
  pickingEnd: boolean;
  onClearRange: () => void;
  /** Put a saved plan's days back on the calendar. */
  onPickRange: (range: PlanRange) => void;
  onClose: () => void;
  teams: LeaveCalendarTeam[];
  entries: LeaveCalendarEntry[];
  holidays: Record<string, string>;
  /** The days loaded on screen; cover is only known for these. */
  windowFrom: string;
  windowTo: string;
  today: string;
}) {
  const [person, setPerson] = useState<Person>(() =>
    access.own ? { id: null, name: "Me" } : { id: "", name: "" },
  );
  const [data, setData] = useState<NewLeaveRequestData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [balanceId, setBalanceId] = useState("");
  const [reason, setReason] = useState("");
  const [coverEmployeeId, setCoverEmployeeId] = useState("");
  const [routeFor, setRouteFor] = useState<{ key: string; preview: LeaveRequestRoutePreview } | null>(null);
  const [state, submit, sending] = useKeepValuesFormAction(createLeaveRequest, idle);
  const [drafts, setDrafts] = useState<LeavePlanDraft[] | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  // The leave type a saved plan asks for, applied once the person's balances load.
  const wantedBalance = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listLeavePlanDrafts().then(
      (rows) => !cancelled && setDrafts(rows),
      () => !cancelled && setDrafts([]),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the person's balances, holidays and leave years (the form's data).
  useEffect(() => {
    if (person.id === "") return;
    let cancelled = false;
    startLoading(async () => {
      const result = await loadLeavePlan(person.id);
      if (cancelled) return;
      if (result.ok) {
        setData(result.data);
        setLoadError(null);
        const first =
          result.data.balances.find((b) => b.leaveTypeCategory === "VACATION") ?? result.data.balances[0];
        const wanted = wantedBalance.current;
        wantedBalance.current = null;
        setBalanceId(wanted && result.data.balances.some((b) => b.id === wanted) ? wanted : (first?.id ?? ""));
        setCoverEmployeeId("");
      } else {
        setData(null);
        setLoadError(result.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [person.id]);

  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
  }, [state]);

  const start = range?.start ?? "";
  const end = range?.end ?? "";
  const forecast = useMemo(
    () => (data ? forecastLeave(data, balanceId, start, end) : null),
    [data, balanceId, start, end],
  );
  const balance = forecast?.selectedBalance;

  // Who approves it, for this person and this kind of leave.
  const routeKey = data && balance ? `${data.employee.id}:${balance.leaveTypeId}` : null;
  const route = routeFor && routeFor.key === routeKey ? routeFor.preview : null;
  useEffect(() => {
    if (!data || !balance || !routeKey) return;
    let cancelled = false;
    void previewLeaveRequestRoute({
      employeeId: data.employee.id,
      leaveTypeCategory: balance.leaveTypeCategory,
      leaveTypeId: balance.leaveTypeId,
      mode: data.mode,
      historicalRecord: false,
    }).then((preview) => {
      if (!cancelled) setRouteFor({ key: routeKey, preview });
    });
    return () => {
      cancelled = true;
    };
  }, [data, balance, routeKey]);

  const holidaySet = useMemo(() => new Set(Object.keys(holidays)), [holidays]);
  const employeeId = data?.employee.id ?? (person.id || viewerEmployeeId);
  // Cover is checked only for the days loaded on screen.
  const coverRange = range
    ? { start: range.start < windowFrom ? windowFrom : range.start, end: range.end > windowTo ? windowTo : range.end }
    : null;
  const cover = useMemo(
    () =>
      employeeId && coverRange && coverRange.start <= coverRange.end
        ? planCover({ employeeId, range: coverRange, teams, entries, holidays: holidaySet })
        : null,
    // coverRange is rebuilt from range and the window each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [employeeId, range?.start, range?.end, windowFrom, windowTo, teams, entries, holidaySet],
  );
  const coverPartial = Boolean(range && (range.start < windowFrom || range.end > windowTo));

  const holidaysInRange = range && !balance?.countsCalendarDays
    ? Object.entries(holidays)
        .filter(([day]) => day >= range.start && day <= range.end)
        .sort(([a], [b]) => (a < b ? -1 : 1))
    : [];
  const weekendDays = forecast?.chargeableDays.filter((d) => d.quantity === 0 && !d.isPublicHoliday).length ?? 0;
  const charged = forecast?.workingDays ?? 0;

  // Leave rules: a document that must come with the request means the full form.
  const documentCheck =
    data && range
      ? previewLeaveDocuments({
          context: data.documentContext,
          balance,
          startDate: range.start,
          endDate: range.end,
          quantity: charged,
          available: forecast?.balanceForecast?.available ?? null,
        })
      : null;
  const documentRequired = Boolean(documentCheck?.documents.required && documentCheck.documents.mode === "BEFORE_SUBMIT");
  const noticeDays = balance?.minimumNoticeDays ?? 0;
  const daysAhead = range ? Math.round((Date.parse(range.start) - Date.parse(today)) / 86_400_000) : 0;
  const shortNotice = Boolean(range && noticeDays > 0 && daysAhead >= 0 && daysAhead < noticeDays);
  const past = Boolean(range && range.start < today);
  const shortfall = forecast?.balanceForecast?.shortfall ?? false;

  const forSelf = person.id === null;
  const fullFormHref = (() => {
    const q = new URLSearchParams();
    if (!forSelf && data) q.set("employeeId", data.employee.id);
    if (range) {
      q.set("from", range.start);
      q.set("to", range.end);
    }
    const qs = q.toString();
    return `${forSelf ? "/me/leave/new" : "/people/leave/new"}${qs ? `?${qs}` : ""}`;
  })();

  const sickAhead =
    data && range
      ? sickLeaveAheadMessage({ category: balance?.leaveTypeCategory, entry: data.sickLeaveEntry, endDate: range.end, today })
      : null;

  const blocker = !range
    ? null
    : sickAhead || past
      ? (sickAhead ?? "Past dates are recorded on the full form.")
      : charged <= 0
        ? "These days are all weekends or holidays, so there is nothing to book."
        : documentRequired
          ? `${documentCheck?.documents.documentKinds.join(", ") || "A supporting document"} has to come with this request. Add it on the full form.`
          : shortfall
            ? `Not enough ${balance?.leaveTypeName ?? "leave"} left for these days.`
            : null;
  const canSend = Boolean(data && balance && range && !blocker && !loading);
  const canSave = Boolean(data && range && !pickingEnd && !loading);

  function openDraft(draft: LeavePlanDraft) {
    const next: Person = draft.forSelf ? { id: null, name: "Me" } : { id: draft.employeeId, name: draft.employeeName };
    if (draft.forSelf && !access.own) return;
    setDraftId(draft.id);
    setReason(draft.reason ?? "");
    onPickRange({ start: draft.startDate, end: draft.endDate });
    if (next.id === person.id && data) {
      if (draft.leaveBalanceId && data.balances.some((b) => b.id === draft.leaveBalanceId)) setBalanceId(draft.leaveBalanceId);
    } else {
      wantedBalance.current = draft.leaveBalanceId;
      setPerson(next);
      setData(null);
      setLoadError(null);
    }
  }

  function saveDraft() {
    if (!data || !range) return;
    startSaving(async () => {
      const result = await saveLeavePlanDraft({
        draftId,
        employeeId: data.employee.id,
        leaveBalanceId: balanceId || null,
        startDate: range.start,
        endDate: range.end,
        reason,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(draftId ? "Plan updated." : "Plan saved. It's here when you come back.");
      setDraftId(result.draft.id);
      setDrafts((rows) =>
        [...(rows ?? []).filter((row) => row.id !== result.draft.id), result.draft].sort((a, b) =>
          a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0,
        ),
      );
    });
  }

  async function removeDraft(id: string) {
    const result = await deleteLeavePlanDraft(id);
    if (result.ok) {
      setDrafts((rows) => (rows ?? []).filter((row) => row.id !== id));
      if (draftId === id) setDraftId(null);
    }
    return result.ok ? { ok: true, message: "Saved plan deleted." } : result;
  }

  return (
    <section
      aria-label="Plan my leave"
      className="wo-plan-panel rounded-xl border border-primary/40 bg-card shadow-card"
      data-testid="leave-planner"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="grid gap-0.5">
          <h3 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-heading">
            <CalendarRange className="size-4 text-primary" aria-hidden />
            {forSelf ? "Plan my leave" : "Plan leave"}
          </h3>
          <p className="text-xs text-muted-foreground" aria-live="polite" data-testid="leave-planner-hint">
            {!range
              ? "Click the first day on the calendar, then the last. Or drag across."
              : pickingEnd
                ? `From ${fmt(range.start)}. Now click the last day.`
                : range.start === range.end
                  ? fmt(range.start)
                  : `${fmt(range.start)} – ${fmt(range.end)}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Stop planning"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div className="grid gap-4 px-4 py-4 text-sm">
        {drafts && drafts.length > 0 ? (
          <SavedPlans drafts={drafts} openId={draftId} busy={saving} onOpen={openDraft} onDelete={removeDraft} />
        ) : null}

        {access.others ? (
          <PersonPicker
            own={access.own}
            person={person}
            onPick={(next) => {
              setPerson(next);
              setData(null);
              setLoadError(null);
              setDraftId(null);
            }}
          />
        ) : null}

        {person.id === "" ? (
          <p className="text-muted-foreground">Choose who the leave is for.</p>
        ) : loadError ? (
          <p className="rounded-lg bg-destructive-bg px-3 py-2 text-destructive" role="alert">
            {loadError}
          </p>
        ) : !data || loading ? (
          <div className="grid gap-2" aria-busy="true" aria-label="Loading leave balances">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : data.balances.length === 0 ? (
          <p className="text-muted-foreground">No leave balances are set up on the current contract.</p>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <input type="hidden" name="mode" value={data.mode} />
            <input type="hidden" name="employeeId" value={data.employee.id} />
            <input type="hidden" name="leaveTypeId" value={balance?.leaveTypeId ?? ""} />
            <input type="hidden" name="contractId" value={balance?.contractId ?? ""} />
            <input type="hidden" name="startDate" value={start} />
            <input type="hidden" name="endDate" value={end} />
            {draftId ? <input type="hidden" name="planDraftId" value={draftId} /> : null}

            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Leave type</span>
              <select
                name="leaveBalanceId"
                value={balanceId}
                onChange={(ev) => setBalanceId(ev.target.value)}
                className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm"
                data-testid="leave-planner-type"
              >
                {data.balances.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.leaveTypeName}{b.link?.mode === "SHARED" ? ` · ${qty(b.link.available)} left` : b.requiresBalance ? ` · ${qty(b.availableBalance)} left` : ""}
                  </option>
                ))}
              </select>
            </label>

            {range && forecast ? (
              <dl className="grid grid-cols-2 gap-2" data-testid="leave-planner-figures">
                <Figure label="Days charged" value={days(charged)} testId="leave-planner-charged" />
                <Figure
                  label="Left after"
                  value={forecast.balanceForecast ? days(forecast.balanceForecast.after) : "—"}
                  tone={shortfall ? "bad" : undefined}
                  testId="leave-planner-after"
                />
                {weekendDays > 0 || holidaysInRange.length > 0 ? (
                  <p className="col-span-2 text-xs text-muted-foreground">
                    Not charged:{" "}
                    {[
                      weekendDays > 0 ? `${weekendDays} weekend ${weekendDays === 1 ? "day" : "days"}` : null,
                      ...holidaysInRange.map(([day, name]) => `${name} (${fmt(day)})`),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                ) : null}
                {forecast.requestYearIsLater && forecast.requestYear ? (
                  <p className="col-span-2 text-xs text-muted-foreground">
                    These dates fall in {forecast.requestYear.label.toLowerCase()}, which has its own allowance.
                  </p>
                ) : null}
              </dl>
            ) : null}

            {range && cover ? <CoverCheck cover={cover} partial={coverPartial} /> : null}
            {range && !cover && employeeId ? (
              <p className="text-xs text-muted-foreground">
                Their team isn’t on screen, so cover can’t be checked here. Show their department to see it.
              </p>
            ) : null}

            {range && shortNotice && !past ? (
              <Note>
                {balance?.leaveTypeName} asks for {days(noticeDays)} notice; this starts in {days(daysAhead)}.
              </Note>
            ) : null}

            {route ? (
              <div className="grid gap-1" data-testid="leave-planner-route">
                <span className="text-xs font-medium text-muted-foreground">Who approves it</span>
                {route.ok ? (
                  <ol className="flex flex-wrap items-center gap-1 text-xs">
                    {route.steps.map((step, index) => (
                      <li key={step.sequenceNumber} className="flex items-center gap-1">
                        {index > 0 ? <span aria-hidden className="text-muted-foreground">→</span> : null}
                        <span className="rounded-full bg-muted px-2 py-0.5" title={step.stepLabel}>
                          {step.assigneeDisplay}
                        </span>
                      </li>
                    ))}
                    {route.steps.length === 0 ? <li className="text-muted-foreground">{route.terminalLabel}</li> : null}
                  </ol>
                ) : (
                  <p className="text-xs text-destructive">{route.message}</p>
                )}
              </div>
            ) : null}

            {range && !blocker ? (
              <>
                {data.coverOptions.length > 0 ? (
                  <label className="grid gap-1.5">
                    <span className="text-xs font-medium text-muted-foreground">
                      {forSelf ? "Who covers while you’re away? (optional)" : "Who covers while they’re away? (optional)"}
                    </span>
                    <select
                      name="coverEmployeeId"
                      value={coverEmployeeId}
                      onChange={(ev) => setCoverEmployeeId(ev.target.value)}
                      className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm"
                    >
                      <option value="">No one named</option>
                      {data.coverOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="grid gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Reason (optional)</span>
                  <Textarea
                    name="reason"
                    value={reason}
                    onChange={(ev) => setReason(ev.target.value)}
                    rows={2}
                    maxLength={1000}
                  />
                </label>
              </>
            ) : null}

            {blocker ? <Note>{blocker}</Note> : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={!canSend || sending} data-testid="leave-planner-send">
                {sending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {sending ? "Sending…" : "Send request"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={saveDraft}
                disabled={!canSave || saving || sending}
                data-testid="leave-planner-save"
              >
                <Bookmark aria-hidden />
                {draftId ? "Update saved plan" : "Save for later"}
              </Button>
              {range ? (
                <Button type="button" variant="ghost" size="sm" onClick={onClearRange}>
                  Clear dates
                </Button>
              ) : null}
              <Link
                href={fullFormHref}
                className="ml-auto text-xs font-medium text-primary hover:underline"
                data-testid="leave-planner-full-form"
              >
                Open the full form
              </Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/** Plans saved earlier: open one to put its days back on the calendar. */
function SavedPlans({
  drafts,
  openId,
  onOpen,
  onDelete,
}: {
  drafts: LeavePlanDraft[];
  openId: string | null;
  busy: boolean;
  onOpen: (draft: LeavePlanDraft) => void;
  onDelete: (id: string) => Promise<{ ok: boolean; message?: string }>;
}) {
  return (
    <div className="grid gap-1.5" data-testid="leave-planner-saved">
      <span className="text-xs font-medium text-muted-foreground">Saved plans</span>
      <ul className="grid gap-1">
        {drafts.map((draft) => (
          <li
            key={draft.id}
            className={cn(
              "flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5",
              openId === draft.id && "border-primary/60 bg-primary/5",
            )}
          >
            <button
              type="button"
              onClick={() => onOpen(draft)}
              className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="leave-planner-saved-open"
            >
              <span className="block truncate text-xs font-medium text-heading">
                {draft.startDate === draft.endDate ? fmt(draft.startDate) : `${fmt(draft.startDate)} – ${fmt(draft.endDate)}`}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {draft.forSelf ? "For me" : `For ${draft.employeeName}`}
                {openId === draft.id ? " · open now" : ""}
              </span>
            </button>
            {/* The row's ⋯ menu → the one shared Delete window (v0.215.0). */}
            <RowDeleteMenu
              label={`More for the saved plan for ${fmt(draft.startDate)}`}
              className="size-7"
              noun="saved plan"
              name={draft.startDate === draft.endDate ? fmt(draft.startDate) : `${fmt(draft.startDate)} – ${fmt(draft.endDate)}`}
              detail="Only the plan goes. No leave is booked or cancelled."
              // The person's own draft, not a record: not affected by the deleting switch.
              ignoreDeletionSwitch
              refresh={false}
              onConfirm={() => onDelete(draft.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Figure({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: string;
  tone?: "bad";
  testId?: string;
}) {
  return (
    <div className={cn("rounded-lg bg-muted/50 px-3 py-2", tone === "bad" && "bg-destructive-bg")}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("text-base font-semibold tabular-nums", tone === "bad" && "text-destructive")} data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning-ink" role="status">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function CoverCheck({ cover, partial }: { cover: ReturnType<typeof planCover>; partial: boolean }) {
  if (!cover.team) return null;
  const { team, below, atMinimum, alsoOut } = cover;
  const short = (list: { day: string }[]) =>
    list.length <= 3 ? list.map((d) => fmt(d.day)).join(", ") : `${fmt(list[0].day)} and ${list.length - 1} more days`;
  return (
    <div className="grid gap-1.5 text-xs" data-testid="leave-planner-cover">
      <span className="font-medium text-muted-foreground">{team.name}</span>
      {below.length > 0 ? (
        <p className="rounded-lg bg-destructive-bg px-3 py-2 text-destructive" data-cover="below">
          {team.minimumOnDuty === null
            ? `Nobody would be at work on ${short(below)}.`
            : `Below the ${team.minimumOnDuty} needed at work on ${short(below)}.`}
        </p>
      ) : atMinimum.length > 0 ? (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-warning-ink" data-cover="atMinimum">
          Exactly {team.minimumOnDuty} at work on {short(atMinimum)}.
        </p>
      ) : (
        <p className="rounded-lg bg-success-bg px-3 py-2 text-success" data-cover="covered">
          {team.minimumOnDuty === null ? "Others are at work on every day." : "The team stays covered."}
        </p>
      )}
      {alsoOut.length > 0 ? (
        <ul className="grid gap-0.5 text-muted-foreground">
          {alsoOut.slice(0, 5).map((p) => (
            <li key={p.employeeId}>
              {p.name} off {p.from === p.to ? fmt(p.from) : `${fmt(p.from)} – ${fmt(p.to)}`}
              {p.pending ? " (awaiting approval)" : ""}
            </li>
          ))}
          {alsoOut.length > 5 ? <li>and {alsoOut.length - 5} more</li> : null}
        </ul>
      ) : null}
      {partial ? <p className="text-muted-foreground">Checked for the days on screen.</p> : null}
    </div>
  );
}

function PersonPicker({
  own,
  person,
  onPick,
}: {
  own: boolean;
  person: Person;
  onPick: (person: Person) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(person.id === "");
  const [matches, setMatches] = useState<LeavePlanPerson[] | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      void searchLeavePlanPeople(query).then((found) => {
        if (mine === seq.current) setMatches(found);
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2">
        <span className="min-w-0">
          <span className="block text-xs font-medium text-muted-foreground">For</span>
          <span className="block truncate font-semibold" data-testid="leave-planner-person">
            {person.name}
          </span>
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-1.5">
      <label className="grid gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">Who is the leave for?</span>
        <span className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            placeholder="Search by name or number"
            className="h-9 w-full rounded-[var(--radius-control)] border border-input bg-card pr-3 pl-8 text-sm"
            data-testid="leave-planner-search"
            autoFocus
          />
        </span>
      </label>
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-border" data-testid="leave-planner-people">
        {own ? (
          <PersonOption
            label="Me"
            detail="Your own leave"
            onClick={() => {
              onPick({ id: null, name: "Me" });
              setOpen(false);
            }}
          />
        ) : null}
        {matches === null ? (
          <li className="px-3 py-2 text-xs text-muted-foreground">Loading…</li>
        ) : matches.length === 0 ? (
          <li className="px-3 py-2 text-xs text-muted-foreground">No one found you can plan leave for.</li>
        ) : (
          matches.map((m) => (
            <PersonOption
              key={m.id}
              label={m.name}
              detail={[m.employeeNumber, m.departmentName].filter(Boolean).join(" · ")}
              onClick={() => {
                onPick({ id: m.id, name: m.name });
                setOpen(false);
              }}
            />
          ))
        )}
      </ul>
      {person.id !== "" ? (
        <button type="button" className="justify-self-start text-xs text-muted-foreground hover:text-foreground" onClick={() => setOpen(false)}>
          Keep {person.name}
        </button>
      ) : null}
    </div>
  );
}

function PersonOption({ label, detail, onClick }: { label: string; detail: string; onClick: () => void }) {
  return (
    <li className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        onClick={onClick}
        className="grid w-full px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
      >
        <span className="text-sm font-medium">{label}</span>
        {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
      </button>
    </li>
  );
}
