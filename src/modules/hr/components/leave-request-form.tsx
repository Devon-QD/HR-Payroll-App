"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition, type RefObject } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { checkLeaveNotice, sickLeaveAheadMessage } from "@/src/modules/hr/lib/leave-rules";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { FormBottomBar } from "@/src/components/layout/form-bottom-bar";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  createLeaveRequest,
  type LeaveRequestFormState,
} from "@/src/modules/hr/actions/create-leave-request";
import { fetchLeaveOverlapHints, fetchOwnLeaveClash } from "@/src/modules/hr/actions/get-leave-overlap-hints";
import {
  previewLeaveRequestRoute,
  type LeaveRequestRoutePreview,
} from "@/src/modules/hr/actions/preview-leave-request-route";
import type { NewLeaveRequestData } from "@/src/modules/hr/data/get-new-leave-request-data";
import { EMPTY_LEAVE_EVENT, judgeLeaveEvent, LeaveEventFields, type LeaveEventDraft } from "@/src/modules/hr/components/leave-event-fields";
import { leaveEventLine, leaveEventsOn } from "@/src/modules/hr/lib/leave-event";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { forecastLeave, nextWorkday, type LeaveYearWindowRow } from "@/src/modules/hr/lib/leave-forecast";
import { availablePersonalLeave } from "@/src/modules/hr/lib/personal-leave-from-vacation";
import { previewLeaveDocuments } from "@/src/modules/hr/lib/leave-document-preview";
import { LEAVE_MISSING_DOCUMENT_LABELS } from "@/src/modules/hr/lib/leave-document-rules";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import { todayIsoDate } from "@/src/lib/today";

const initialState: LeaveRequestFormState = {
  status: "idle",
  message: "",
};

type StepId = "dates" | "details" | "review";

const STEPS: { id: StepId; label: string }[] = [
  { id: "dates", label: "Kind and dates" },
  { id: "details", label: "Details" },
  { id: "review", label: "Check and send" },
];

/** "Wed, 13 Jan" */
function formatWeekday(isoDate: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00.000Z`));
}

const daysText = (value: string | number) =>
  `${formatQuantity(value)} ${Number(value) === 1 ? "day" : "days"}`;

function formatQuantity(value: string | number): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

/** "Step 1 of 3 · Kind and dates" over three bars. Takes focus when the step changes. */
function StepProgress({
  index,
  headingRef,
}: {
  index: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="space-y-2.5" data-testid="leave-step-progress">
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="scroll-mt-24 text-sm font-medium text-muted-foreground outline-none"
      >
        Step {index + 1} of {STEPS.length} ·{" "}
        <span className="text-foreground">{STEPS[index]?.label}</span>
      </h2>
      <div aria-hidden="true" className="grid grid-cols-3 gap-1.5">
        {STEPS.map((step, position) => (
          <span
            key={step.id}
            className={cn("h-1.5 rounded-full", position <= index ? "bg-primary" : "bg-border")}
          />
        ))}
      </div>
    </div>
  );
}

/** Prefill when correcting a request that was returned for correction. */
export type LeaveRequestCorrection = {
  fromLeaveRequestId: string;
  requestNumber: string | null;
  leaveTypeId: string;
  contractId: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  employeeComment: string | null;
  /** Colleague covering while away; optional on older requests. */
  coverEmployeeId?: string | null;
  returnComment: string | null;
  /** What the returned leave was for, when it was given for an event. */
  event?: LeaveEventDraft | null;
  /** What the person said about work causing it, on the returned request. */
  workInjury?: { details: string } | null;
};

export function LeaveRequestForm({
  data,
  correction = null,
  dates = null,
  allowHistoricalRecord = true,
}: {
  data: NewLeaveRequestData;
  correction?: LeaveRequestCorrection | null;
  /** Days from an absence notice, to start from. */
  dates?: { from: string; to: string } | null;
  /**
   * "Record as past approved leave" is for HR only. A supervisor applying
   * for a direct report is not offered it (the action refuses it too).
   */
  allowHistoricalRecord?: boolean;
}) {
  const isOnBehalf = data.mode === "onBehalf";
  const cancelHref = isOnBehalf ? "/people/leave" : "/me/leave";

  const [step, setStep] = useState<StepId>("dates");
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const [state, submit, pending] = useKeepValuesFormAction(
    createLeaveRequest,
    initialState,
  );
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  // Sending redirects to the request; refused sends keep the warning.
  const unsavedDialog = useUnsavedFormWarning(formElement);

  const [leaveBalanceId, setLeaveBalanceId] = useState(
    (correction
      ? (data.balances.find(
          (balance) =>
            balance.leaveTypeId === correction.leaveTypeId &&
            balance.contractId === correction.contractId,
        ) ??
        data.balances.find(
          (balance) => balance.leaveTypeId === correction.leaveTypeId,
        ))
      : undefined
    )?.id ??
      data.balances[0]?.id ??
      "",
  );
  const [startDate, setStartDate] = useState(correction?.startDate ?? dates?.from ?? "");
  const [endDate, setEndDate] = useState(correction?.endDate ?? dates?.to ?? "");
  const [reason, setReason] = useState(correction?.reason ?? "");
  const [workInjury, setWorkInjury] = useState(correction?.workInjury != null);
  const [injuryDetails, setInjuryDetails] = useState(correction?.workInjury?.details ?? "");
  const [employeeComment, setEmployeeComment] = useState(
    correction?.employeeComment ?? "",
  );
  const [coverEmployeeId, setCoverEmployeeId] = useState(() => {
    const prefill = correction?.coverEmployeeId ?? "";
    return data.coverOptions.some((option) => option.id === prefill) ? prefill : "";
  });
  const coverOption = data.coverOptions.find((option) => option.id === coverEmployeeId);
  const sameDepartmentCover = data.coverOptions.filter((option) => option.sameDepartment);
  const otherCover = data.coverOptions.filter((option) => !option.sameDepartment);
  const [physicalDocumentReceived, setPhysicalDocumentReceived] =
    useState(false);
  const [physicalDocumentNote, setPhysicalDocumentNote] = useState("");
  const [historicalRecord, setHistoricalRecord] = useState(false);
  const [shortNoticeReason, setShortNoticeReason] = useState("");
  const [eventDraft, setEventDraft] = useState<LeaveEventDraft>(correction?.event ?? EMPTY_LEAVE_EVENT);
  // Today (UTC day) for the first-months personal-leave rule.
  const [todayIso] = useState(() => todayIsoDate());
  // First-months rule, "can no longer be taken": last day personal leave can be taken.
  const personalLastDay =
    data.personalFromVacation === "FIRST_MONTHS" &&
    data.personalAfterFirstMonths === "NOT_ALLOWED" &&
    data.personalFirstMonthsEnd
      ? new Date(Date.parse(`${data.personalFirstMonthsEnd}T00:00:00.000Z`) - 86_400_000)
          .toISOString()
          .slice(0, 10)
      : null;
  const [overlapHints, setOverlapHints] = useState<
    Awaited<ReturnType<typeof fetchLeaveOverlapHints>>
  >([]);
  // The person's own leave already on these days: never twice for one day.
  const [ownClash, setOwnClash] = useState<{
    key: string;
    message: string | null;
  } | null>(null);
  const [routePreview, setRoutePreview] =
    useState<LeaveRequestRoutePreview | null>(null);
  const [routePending, startRoutePreview] = useTransition();

  // Days, the year the dates fall in and the balance after: the one shared
  // calculation (Who's Out's Plan my leave uses it too).
  const {
    selectedBalance,
    category,
    isPersonal,
    requestYear,
    requestYearIsLater,
    availableForDates,
    chargeableDays,
    workingDays,
    personalPreview,
    linkPreview,
    balanceForecast,
  } = useMemo(
    () => forecastLeave(data, leaveBalanceId, startDate, endDate),
    [data, leaveBalanceId, startDate, endDate],
  );
  const isSick = category === "SICK";

  // Leave given for an event: what it asks, by the first day of leave.
  const eventVersion = useMemo(
    () => (selectedBalance ? leaveEventsOn(data.eventVersions[selectedBalance.leaveTypeId] ?? [], startDate || todayIso) : null),
    [selectedBalance, data.eventVersions, startDate, todayIso],
  );
  const eventState = useMemo(
    () =>
      eventVersion && selectedBalance
        ? judgeLeaveEvent({
            version: eventVersion,
            draft: eventDraft,
            leaveTypeId: selectedBalance.leaveTypeId,
            contractId: selectedBalance.contractId,
            startDate,
            endDate,
            quantity: workingDays,
            history: data.eventHistory,
            pastRecord: historicalRecord,
          })
        : null,
    [eventVersion, selectedBalance, eventDraft, startDate, endDate, workingDays, data.eventHistory, historicalRecord],
  );
  const eventKind = eventState?.kind ?? null;
  const eventReady = eventState?.ready ?? true;
  const eventNeedsDocument = eventKind?.needsDocument ?? false;
  const eventRelationship = eventKind?.relationships.includes(eventDraft.relationship) ? eventDraft.relationship : "";
  const eventDate = eventKind?.asksEventDate ? eventDraft.eventDate : "";

  // Leave rules: which document, why, and whether it must come now. The
  // server runs the same check again when the request is sent.
  const documentCheck = useMemo(
    () =>
      historicalRecord
        ? null
        : previewLeaveDocuments({
            context: data.documentContext,
            balance: selectedBalance,
            startDate,
            endDate,
            quantity: workingDays,
            available: Number(availableForDates),
            eventNeedsDocument,
          }),
    [historicalRecord, data.documentContext, selectedBalance, startDate, endDate, workingDays, availableForDates, eventNeedsDocument],
  );
  const documentNeeded = Boolean(documentCheck?.documents.required);
  // Only "must come with the request" makes the file required on the form.
  const documentRequired = documentNeeded && documentCheck?.documents.mode === "BEFORE_SUBMIT";
  const documentKindsLabel = documentCheck?.documents.documentKinds.join(", ") || "Supporting document";

  const sandwichCallout = useMemo(() => {
    if (!isSick || !startDate || !endDate || endDate < startDate) {
      return null;
    }
    const weekendCharged = chargeableDays.filter(
      (day) => !day.isWorkingDay && day.quantity > 0,
    ).length;
    if (weekendCharged === 0) {
      return null;
    }
    return {
      weekendCharged,
      total: workingDays,
    };
  }, [isSick, startDate, endDate, chargeableDays, workingDays]);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    if (!startDate || !endDate || endDate < startDate) {
      setOverlapHints([]);
      return;
    }

    void fetchLeaveOverlapHints({
      employeeId: data.employee.id,
      startDate,
      endDate,
    }).then((hints) => {
      if (!cancelled) setOverlapHints(hints);
    });
    const clashKey = `${startDate}|${endDate}`;
    void fetchOwnLeaveClash({
      employeeId: data.employee.id,
      startDate,
      endDate,
      self: !isOnBehalf,
    }).then((clash) => {
      if (!cancelled) setOwnClash({ key: clashKey, message: clash?.message ?? null });
    });

    return () => {
      cancelled = true;
    };
  }, [data.employee.id, startDate, endDate, isOnBehalf]);

  useEffect(() => {
    if (step !== "review") {
      return;
    }
    if (!selectedBalance || historicalRecord) {
      if (historicalRecord) {
        setRoutePreview({
          ok: true,
          pipelineKind: "APPROVE",
          pipelineCategory: "OTHER",
          pipelineSource: null,
          terminalLabel: "Recorded as approved (historical)",
          steps: [],
        });
      }
      return;
    }

    startRoutePreview(() => {
      void previewLeaveRequestRoute({
        employeeId: data.employee.id,
        leaveTypeCategory: selectedBalance.leaveTypeCategory,
        leaveTypeId: selectedBalance.leaveTypeId,
        days: workingDays,
        mode: data.mode,
        historicalRecord,
      }).then(setRoutePreview);
    });
  }, [
    step,
    selectedBalance,
    workingDays,
    historicalRecord,
    data.employee.id,
    data.mode,
  ]);

  // Notice: too little is refused, or (Leave rules) allowed with a reason.
  const noticeCheck =
    selectedBalance && startDate && !historicalRecord
      ? checkLeaveNotice({
          requiredDays: selectedBalance.minimumNoticeDays ?? 0,
          startDate: new Date(`${startDate}T00:00:00.000Z`),
          today: new Date(`${todayIso}T00:00:00.000Z`),
          rules: {
            shortNotice: data.shortNotice,
            shortNoticeMinimumDays: data.shortNoticeMinimumDays,
          },
          reason: shortNoticeReason,
        })
      : null;
  const shortNoticeAllowed =
    noticeCheck?.status === "NEEDS_REASON" ||
    noticeCheck?.status === "SHORT_ACCEPTED";
  const noticeBlocks =
    noticeCheck?.status === "REFUSED" || noticeCheck?.status === "NEEDS_REASON";
  // Sick leave is entered once the day has passed (Leave rules).
  const sickAhead = endDate
    ? sickLeaveAheadMessage({ category, entry: data.sickLeaveEntry, endDate, today: todayIso })
    : null;
  // Only the answer for the dates now shown counts.
  const ownClashMessage =
    ownClash && ownClash.key === `${startDate}|${endDate}` ? ownClash.message : null;

  // Dates before this year's days open can only use days left over from
  // earlier years. A warning, not a stop: the server decides.
  const yearWait = selectedBalance?.yearWait ?? null;
  const daysNotOpenYet = Boolean(
    yearWait &&
      startDate &&
      startDate < yearWait.opensOn &&
      balanceForecast &&
      balanceForecast.available - balanceForecast.after >
        Math.max(0, balanceForecast.available - yearWait.lockedDays),
  );

  const canSubmit =
    !noticeBlocks &&
    !sickAhead &&
    eventReady &&
    !ownClashMessage &&
    data.balances.length > 0 &&
    Boolean(selectedBalance) &&
    Boolean(startDate) &&
    Boolean(endDate) &&
    endDate >= startDate &&
    (historicalRecord || (data.supervisor.canApprove && routePreview?.ok !== false));

  const stepIndex = STEPS.findIndex((item) => item.id === step);

  function goTo(next: StepId) {
    setStep(next);
    // Read and show the new step from its top, not from the button below it.
    window.requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true });
      headingRef.current?.scrollIntoView({ block: "start" });
    });
  }

  function goBy(offset: 1 | -1) {
    const next = STEPS[stepIndex + offset];
    if (next) goTo(next.id);
  }

  const datesChosen = Boolean(startDate && endDate && endDate >= startDate);
  const canContinue =
    step === "dates"
      ? Boolean(selectedBalance) &&
        datesChosen &&
        !noticeBlocks &&
        !sickAhead &&
        !ownClashMessage &&
        eventReady &&
        (workingDays > 0 || historicalRecord)
      : true;
  const backAtWork = datesChosen ? nextWorkday(endDate, data.holidayDates) : null;

  const headerTitle = isOnBehalf
    ? "Request leave for an employee"
    : "Request leave";
  const headerDescription = isOnBehalf
    ? `On behalf of ${data.employee.employeeName} · ${data.employee.employeeNumber}`
    : `${data.employee.employeeName} · ${data.employee.employeeNumber}`;

  const bottomBar = (
    <FormBottomBar>
      {stepIndex === 0 ? (
        <Button
          size="lg"
          className="h-11"
          variant="outline"
          nativeButton={false}
          render={<Link href={cancelHref} />}
        >
          Cancel
        </Button>
      ) : (
        <Button type="button" size="lg" className="h-11" variant="outline" onClick={() => goBy(-1)}>
          Back
        </Button>
      )}
      {step !== "review" ? (
        // Distinct keys: React must never reuse the Continue <button> as the
        // Send <button>. Reusing it flipped type="button" to "submit" while
        // the Continue click was still being handled, so the browser sent the
        // form one step early (double-submit bug).
        <Button
          key="wizard-continue"
          type="button"
          size="lg"
          className="h-11 flex-1 sm:flex-none"
          disabled={!canContinue}
          onClick={() => goBy(1)}
        >
          Continue
        </Button>
      ) : (
        <Button
          key="wizard-submit"
          type="submit"
          size="lg"
          className="h-11 flex-1 sm:flex-none"
          name="intent"
          value="submit"
          data-wizard-submit=""
          disabled={pending || !canSubmit}
        >
          {pending
            ? historicalRecord
              ? "Recording…"
              : "Sending…"
            : historicalRecord
              ? "Record past leave"
              : "Send request"}
        </Button>
      )}
    </FormBottomBar>
  );

  return (
    <form
      ref={setFormElement}
      onSubmit={(event) => {
        // Only the explicit "Send request" button on the last step may
        // submit. Enter in a field, or any other submitter, is ignored.
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (
          step !== "review" ||
          !submitter ||
          !submitter.hasAttribute("data-wizard-submit")
        ) {
          event.preventDefault();
          return;
        }
        submit(event);
      }}
    >
      {unsavedDialog}
      <input type="hidden" name="mode" value={data.mode} />
      {correction ? (
        <input
          type="hidden"
          name="resubmitOfLeaveRequestId"
          value={correction.fromLeaveRequestId}
        />
      ) : null}
      <input type="hidden" name="employeeId" value={data.employee.id} />
      <input
        type="hidden"
        name="leaveTypeId"
        value={selectedBalance?.leaveTypeId ?? ""}
      />
      <input
        type="hidden"
        name="contractId"
        value={selectedBalance?.contractId ?? ""}
      />
      {historicalRecord ? (
        <input type="hidden" name="historicalRecord" value="on" />
      ) : null}
      {eventKind ? (
        <>
          <input type="hidden" name="eventKindId" value={eventKind.id} />
          <input type="hidden" name="eventRelationship" value={eventRelationship} />
          <input type="hidden" name="eventDate" value={eventDate} />
          <input type="hidden" name="eventNote" value={eventDraft.note} />
          {eventKind.statement && eventDraft.confirmed ? <input type="hidden" name="eventStatement" value="on" /> : null}
        </>
      ) : null}

      <PageShell>
        {isOnBehalf ? (
          <PeoplePageHeader
            title={headerTitle}
            description={headerDescription}
          />
        ) : (
          <MePageHeader
            title={headerTitle}
            description={headerDescription}
          />
        )}

        <StepProgress index={stepIndex} headingRef={headingRef} />

        {correction ? (
          <div
            role="note"
            className="border-y border-info/40 bg-info-bg py-4 text-sm text-info"
          >
            <p className="font-medium">
              Correcting {correction.requestNumber ?? "a returned request"}
            </p>
            {correction.returnComment ? (
              <p className="mt-1 text-sm">
                Returned with the comment: “{correction.returnComment}”
              </p>
            ) : null}
            <p className="mt-1 text-xs">
              Your details are filled in from the returned request. Sending it
              creates a corrected request; the returned one stays on record.
            </p>
          </div>
        ) : null}

        {!data.supervisor.canApprove && !historicalRecord ? (
          <div className="border-y border-warning/40 bg-warning/10 py-4 text-sm text-warning-ink">
            <p className="font-medium">
              {isOnBehalf ? "Nobody is set to approve this leave yet" : "HR needs to finish setting up your leave approval"}
            </p>
            <p className="mt-1 text-sm opacity-90">
              {isOnBehalf
                ? data.supervisor.issueMessage
                : "Nobody is set to approve your leave yet. This is for HR to fix, not you. Use New, then Ask for help, to let them know."}
            </p>
          </div>
        ) : null}

        {state.status === "error" ? (
          <div className="border-y border-destructive/40 bg-destructive/5 py-4 text-sm text-destructive">
            {state.message}
          </div>
        ) : null}

        {data.balances.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-medium">No leave to choose from</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {!data.currentContract
                ? isOnBehalf
                  ? "This employee needs a current employment contract first."
                  : "HR has not added your current contract yet, so there is no leave to choose from. Use New, then Ask for help, to let them know."
                : isOnBehalf
                  ? "Leave entitlement rules may be missing, or balances could not be generated for this contract."
                  : "Your leave days are not set up yet. Use New, then Ask for help, to let HR know."}
            </p>
          </div>
        ) : (
          <>
            {step === "dates" && isOnBehalf ? (
              <section className="space-y-4">
                <h3 className="text-[0.9375rem] font-semibold text-heading">
                  Requesting for
                </h3>
                <div className="rounded-xl border border-border p-4">
                  <p className="text-sm font-medium">
                    {data.employee.employeeName}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {data.employee.employeeNumber}
                    {data.currentContract
                      ? ` · ${data.currentContract.contractNumber}`
                      : ""}
                    {data.currentContract?.positionTitle
                      ? ` · ${data.currentContract.positionTitle}`
                      : ""}
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">
                  <Link
                    href="/people/leave/new"
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    Change employee
                  </Link>
                </p>
                {allowHistoricalRecord ? (
                <label className="flex items-start gap-3 rounded-xl border border-border p-3">
                  <input
                    type="checkbox"
                    checked={historicalRecord}
                    onChange={(event) =>
                      setHistoricalRecord(event.target.checked)
                    }
                    className="mt-0.5 size-4"
                  />
                  <span>
                    <span className="block text-sm font-medium">
                      Record as past approved leave
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      For paper cutover: skips notice and approval, posts the
                      days as already taken, and requires an end date before
                      today.
                    </span>
                  </span>
                </label>
                ) : null}
              </section>
            ) : null}

            {step === "dates" ? (
              <section className="space-y-3">
                <h3 id="leave-kind" className="text-sm font-semibold text-heading">
                  What kind of leave?
                </h3>
                <div role="group" aria-labelledby="leave-kind" className="grid gap-2 sm:grid-cols-2">
                  {data.balances.map((balance) => {
                    const selected = balance.id === leaveBalanceId;
                    const personalEffective =
                      balance.leaveTypeCategory === "PERSONAL" &&
                      data.vacationBalance
                        ? availablePersonalLeave({
                            personalRemaining: balance.availableBalance,
                            vacationRemaining:
                              data.vacationBalance.availableBalance,
                            sliceApplies:
                              data.personalFromVacation === "ALWAYS" ||
                              (data.personalFromVacation === "CONTRACT" &&
                                data.leaveYears.some(
                                  (year) => year.personalDays != null,
                                )) ||
                              (data.personalFromVacation === "FIRST_MONTHS" &&
                                data.personalFirstMonthsEnd != null &&
                                todayIso < data.personalFirstMonthsEnd),
                          })
                        : null;

                    return (
                      <button
                        key={balance.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setLeaveBalanceId(balance.id)}
                        className={cn(
                          "flex min-h-14 flex-col justify-center rounded-xl border px-4 py-3 text-left transition-colors",
                          selected
                            ? "border-primary bg-tint ring-1 ring-primary"
                            : "border-border hover:border-foreground/40",
                        )}
                      >
                        <span className="flex w-full items-center justify-between gap-3">
                          <span className="text-[0.9375rem] font-semibold">
                            {balance.leaveTypeName}
                          </span>
                          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                            {balance.link?.mode === "SHARED" ? `${daysText(balance.link.available)} left` : balance.requiresBalance ? `${daysText(personalEffective ?? balance.availableBalance)} left` : "No balance"}
                          </span>
                        </span>
                        {selected && balance.leaveTypeHelp ? (
                          <span className="mt-1 text-xs text-muted-foreground">{balance.leaveTypeHelp}</span>
                        ) : null}
                        {selected && balance.yearScoped && balance.entitlement != null ? (
                          <span className="mt-1 text-xs text-muted-foreground">
                            {daysText(balance.entitlement)} this year
                            {balance.rolledOverFromPriorYears
                              ? `, plus ${formatQuantity(balance.rolledOverFromPriorYears)} carried over`
                              : ""}
                          </span>
                        ) : null}
                        {selected &&
                        personalEffective != null &&
                        personalEffective !== balance.availableBalance ? (
                          <span className="mt-1 text-xs text-muted-foreground">
                            Limited by the vacation you have left (
                            {formatQuantity(balance.availableBalance)} personal days in all)
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {state.fieldErrors?.leaveTypeId ? (
                  <p className="text-xs text-destructive">
                    {state.fieldErrors.leaveTypeId}
                  </p>
                ) : null}
              </section>
            ) : null}

            {step === "dates" ? (
              <section className="space-y-4">
                <div className="grid grid-cols-2 gap-3 max-[22rem]:grid-cols-1">
                  <div>
                    <label htmlFor="startDate" className="text-sm font-medium">
                      First day
                    </label>
                    <Input
                      id="startDate"
                      name="startDate"
                      type="date"
                      value={startDate}
                      onChange={(event) => {
                        const next = event.target.value;
                        setStartDate(next);
                        // One day is the usual request: the last day follows.
                        if (next && (!endDate || endDate < next)) setEndDate(next);
                      }}
                      className="mt-2"
                      required
                    />
                    {state.fieldErrors?.startDate ? (
                      <p className="mt-1 text-xs text-destructive">
                        {state.fieldErrors.startDate}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="endDate" className="text-sm font-medium">
                      Last day
                    </label>
                    <Input
                      id="endDate"
                      name="endDate"
                      type="date"
                      value={endDate}
                      min={startDate || undefined}
                      onChange={(event) => setEndDate(event.target.value)}
                      className="mt-2"
                      required
                    />
                    {state.fieldErrors?.endDate ? (
                      <p className="mt-1 text-xs text-destructive">
                        {state.fieldErrors.endDate}
                      </p>
                    ) : null}
                  </div>
                </div>
                {sickAhead ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm font-medium text-destructive"
                    data-testid="leave-sick-ahead"
                  >
                    {sickAhead}
                  </p>
                ) : null}
                {ownClashMessage ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm font-medium text-destructive"
                    data-testid="leave-days-taken"
                  >
                    {ownClashMessage}
                  </p>
                ) : null}
                {noticeCheck?.status === "REFUSED" ? (
                  <p
                    className="text-xs font-medium text-destructive"
                    data-testid="leave-notice-refused"
                  >
                    {noticeCheck.message}
                  </p>
                ) : shortNoticeAllowed && noticeCheck ? (
                  <div
                    className="space-y-2 rounded-lg border border-warning/30 bg-warning-bg p-3"
                    data-testid="leave-short-notice"
                  >
                    <p className="text-sm font-medium">
                      Short notice: {Math.max(0, noticeCheck.daysGiven)} day
                      {noticeCheck.daysGiven === 1 ? "" : "s"} instead of{" "}
                      {noticeCheck.requiredDays}
                    </p>
                    <label
                      htmlFor="shortNoticeReason"
                      className="block text-xs text-muted-foreground"
                    >
                      Say why it is needed at short notice. HR and the approvers
                      see this and decide.
                    </label>
                    <Textarea
                      id="shortNoticeReason"
                      rows={3}
                      maxLength={1000}
                      value={shortNoticeReason}
                      onChange={(event) =>
                        setShortNoticeReason(event.target.value)
                      }
                      placeholder="For example: family emergency abroad, flight booked for the 12th."
                    />
                    {state.fieldErrors?.shortNoticeReason ? (
                      <p className="text-xs text-destructive">
                        {state.fieldErrors.shortNoticeReason}
                      </p>
                    ) : noticeCheck.status === "NEEDS_REASON" ? (
                      <p className="text-xs text-muted-foreground">
                        At least 10 characters.
                      </p>
                    ) : null}
                  </div>
                ) : selectedBalance?.minimumNoticeDays != null &&
                  selectedBalance.minimumNoticeDays > 0 &&
                  !historicalRecord ? (
                  <p className="text-xs text-muted-foreground">
                    This leave type expects at least{" "}
                    {selectedBalance.minimumNoticeDays} day(s) notice.
                  </p>
                ) : null}
                {selectedBalance?.usableFrom ? (
                  <p
                    className={
                      startDate && startDate < selectedBalance.usableFrom
                        ? "text-xs font-medium text-destructive"
                        : "text-xs text-muted-foreground"
                    }
                    data-testid="leave-usable-from"
                  >
                    {selectedBalance.leaveTypeName} can be taken from{" "}
                    {formatDisplayDate(selectedBalance.usableFrom)} (waiting
                    period in the contract).
                  </p>
                ) : null}
                {yearWait ? (
                  <p
                    className={
                      daysNotOpenYet
                        ? "text-sm font-medium text-destructive"
                        : "text-xs text-muted-foreground"
                    }
                    data-testid="leave-year-wait"
                    role={daysNotOpenYet ? "alert" : undefined}
                  >
                    {daysNotOpenYet ? "These dates are too early. " : ""}
                    This year&apos;s {formatQuantity(yearWait.lockedDays)}{" "}
                    {selectedBalance?.leaveTypeName.toLowerCase()} days can be
                    taken from {formatDisplayDate(yearWait.opensOn)}.
                  </p>
                ) : null}
                {selectedBalance?.leaveTypeCategory === "PERSONAL" && personalLastDay ? (
                  <p
                    className={
                      endDate && endDate > personalLastDay
                        ? "text-xs font-medium text-destructive"
                        : "text-xs text-muted-foreground"
                    }
                    data-testid="leave-personal-until"
                  >
                    Personal leave can be taken up to{" "}
                    {formatDisplayDate(personalLastDay)}, in the first months of
                    the contract. After that, apply for vacation leave.
                  </p>
                ) : null}
                {isSick ? (
                  <p className="text-xs text-muted-foreground">
                    This leave counts Mon–Fri working days. A Friday–Monday span
                    also charges the weekend (4 days).
                  </p>
                ) : null}
              </section>
            ) : null}

            {step === "dates" && eventVersion && eventState ? (
              <LeaveEventFields
                version={eventVersion}
                draft={eventDraft}
                state={eventState}
                isOnBehalf={isOnBehalf}
                optional={historicalRecord}
                fieldErrors={state.fieldErrors}
                onChange={(values) => setEventDraft((current) => ({ ...current, ...(values.key != null && values.key !== current.key ? { confirmed: false } : {}), ...values }))}
              />
            ) : null}

            {step === "dates" && selectedBalance && datesChosen ? (
              <section className="space-y-3" aria-live="polite">
                <div
                  className={cn(
                    "rounded-xl border p-4",
                    balanceForecast?.shortfall
                      ? "border-warning/40 bg-warning-bg"
                      : "border-border bg-card",
                  )}
                  data-testid="leave-days-result"
                >
                  <p className="text-base font-semibold">
                    {formatQuantity(workingDays)} {selectedBalance.countsCalendarDays ? "calendar" : "working"}{" "}
                    {workingDays === 1 ? "day" : "days"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {workingDays === 0 && !historicalRecord
                      ? "These are weekends or public holidays, so no leave is needed. Choose other days."
                      : balanceForecast?.shortfall
                        ? isSick
                          ? "This is more than the days left. It is allowed only where a sick leave policy covers you, and pay for the extra days waits for a decision."
                          : `This is more than the ${daysText(balanceForecast.available)} left.`
                        : `${balanceForecast ? `${daysText(balanceForecast.after)} left after this.` : selectedBalance.requiresBalance ? "" : "No days are taken from a balance."}${
                            backAtWork && !historicalRecord ? ` Back at work ${formatWeekday(backAtWork)}.` : ""
                          }`}
                  </p>
                </div>

                {requestYear ? (
                  <RequestYearNote
                    year={requestYear}
                    later={requestYearIsLater}
                    category={category}
                  />
                ) : null}

                {sandwichCallout ? (
                  <div className="rounded-xl border border-border bg-muted/20 px-3 py-3 text-sm">
                    <p className="font-medium">The weekend counts too</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      These days include a Friday and the Monday after, so{" "}
                      {sandwichCallout.weekendCharged} weekend day(s) are
                      counted. Total days:{" "}
                      <span className="font-semibold tabular-nums text-foreground">
                        {sandwichCallout.total}
                      </span>
                      .
                    </p>
                  </div>
                ) : null}


                {linkPreview && !linkPreview.shortfall && workingDays > 0 ? (
                  <p className="text-xs text-muted-foreground" data-testid="leave-linked-days">
                    {linkPreview.mode === "SHARED"
                      ? `These days come from ${linkPreview.leaveTypeName}: ${daysText(linkPreview.linkedAfter)} left after this.`
                      : linkPreview.mode === "ALSO_FROM"
                        ? `These days also come off ${linkPreview.leaveTypeName}: ${daysText(linkPreview.linkedAfter)} left there after this.`
                        : linkPreview.linked > 0
                          ? `${daysText(linkPreview.linked)} of these come from ${linkPreview.leaveTypeName}: ${daysText(linkPreview.linkedAfter)} left there after this.`
                          : `When this leave runs out, ${linkPreview.leaveTypeName} is used.`}
                  </p>
                ) : null}

                {isPersonal && personalPreview ? (
                  <p className="text-xs text-muted-foreground">
                    {personalPreview.sliceApplies
                      ? `Personal leave is also taken off your vacation leave: ${daysText(personalPreview.vacationAfter)} of vacation left after this.`
                      : data.personalFromVacation === "NEVER"
                        ? "Personal leave is separate from vacation leave."
                        : data.personalFromVacation === "FIRST_MONTHS"
                          ? data.personalRuleText
                          : "For these dates, personal leave is separate from vacation leave."}
                  </p>
                ) : null}

                {overlapHints.length > 0 ? (
                  <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-3 text-sm">
                    <p className="font-medium">
                      {overlapHints.length} other{" "}
                      {overlapHints.length === 1 ? "person" : "requests"} in the
                      department on these days
                    </p>
                    <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {overlapHints.map((hint) => (
                        <li key={hint.id}>
                          {hint.employeeName} · {hint.leaveTypeName} ·{" "}
                          {formatDisplayDate(hint.startDate)} to{" "}
                          {formatDisplayDate(hint.endDate)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {chargeableDays.length > 1 && chargeableDays.length <= 14 ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer py-1 font-medium">
                      Show each day
                    </summary>
                    <table className="phone-cards w-full mt-1 text-xs">
                      <thead>
                        <tr className="border-b border-border text-left text-muted-foreground">
                          <th className="px-2 py-2 font-medium">Date</th>
                          <th className="px-2 py-2 text-right font-medium">
                            Days
                          </th>
                          <th className="px-2 py-2 font-medium">Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {chargeableDays.map((day) => (
                          <tr
                            key={day.date}
                            className="border-b border-border last:border-b-0"
                          >
                            <td className="px-2 py-2 tabular-nums">
                              {formatWeekday(day.date)}
                            </td>
                            <td data-label="Days" className="px-2 py-2 text-right tabular-nums">
                              {day.quantity}
                            </td>
                            <td data-label="Note" className="px-2 py-2 text-muted-foreground">
                              {day.isPublicHoliday
                                ? "Holiday"
                                : !day.isWorkingDay && day.quantity > 0
                                  ? "Weekend, counted"
                                  : !day.isWorkingDay
                                    ? "Weekend"
                                    : "Working day"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </details>
                ) : null}
              </section>
            ) : null}

            {/* Keep file input + physical attestation mounted across later steps. */}
            <div className={cn(step === "details" ? "space-y-4" : "sr-only")}>
              <div className="grid gap-5">
                {step === "details" && documentNeeded && documentCheck ? (
                  <div className="rounded-xl border border-border px-3 py-2.5 text-sm" data-testid="leave-document-needed">
                    <p className="font-medium">{documentKindsLabel} needed</p>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {documentCheck.documents.reasons.map((item) => (
                        <li key={item.text}>{item.text}</li>
                      ))}
                    </ul>
                    {sandwichCallout ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatQuantity(workingDays)} day{workingDays === 1 ? "" : "s"} include the weekend.
                      </p>
                    ) : null}
                    <p className="mt-2 text-xs">
                      {documentRequired
                        ? "Upload it, or confirm that a paper copy has been presented."
                        : `${LEAVE_MISSING_DOCUMENT_LABELS[documentCheck.documents.mode]}.${
                            documentCheck.documents.dueOn ? ` Due by ${formatDisplayDate(documentCheck.documents.dueOn)}.` : ""
                          } You can upload it now or add it to the request later.`}
                    </p>
                  </div>
                ) : null}

                {step === "details" && eventKind?.needsDocument ? (
                  <p className="text-sm" data-testid="leave-event-document">
                    For this event: {eventKind.documentKindName ?? "any supporting document"}.
                  </p>
                ) : null}

                <div>
                  {step === "details" ? (
                    <label htmlFor="attachment" className="text-sm font-medium">
                      Supporting document
                      {documentRequired
                        ? physicalDocumentReceived
                          ? " (optional if physical received)"
                          : " (required — or mark physical below)"
                        : " (optional)"}
                    </label>
                  ) : null}
                  <Input
                    id="attachment"
                    name="attachment"
                    type="file"
                    aria-label={step === "details" ? undefined : "Supporting document"}
                    accept=".pdf,.doc,.docx,image/*"
                    className="mt-2"
                    required={
                      documentRequired &&
                      !physicalDocumentReceived &&
                      step === "details"
                    }
                  />
                  {step === "details" ? (
                    <>
                      <p className="mt-1 text-xs text-muted-foreground">
                        PDF, Word, or image up to 15 MB.
                      </p>
                      {state.fieldErrors?.attachment ? (
                        <p className="mt-1 text-xs text-destructive">
                          {state.fieldErrors.attachment}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </div>

                <input
                  type="hidden"
                  name="physicalDocumentReceived"
                  value={physicalDocumentReceived ? "true" : "false"}
                />
                <input
                  type="hidden"
                  name="physicalDocumentNote"
                  value={physicalDocumentNote}
                />

                {step === "details" ? (
                  <>
                    <label className="flex items-start gap-3 rounded-xl border border-border p-3">
                      <input
                        type="checkbox"
                        checked={physicalDocumentReceived}
                        onChange={(event) =>
                          setPhysicalDocumentReceived(event.target.checked)
                        }
                        className="mt-0.5 size-4"
                      />
                      <span>
                        <span className="block text-sm font-medium">
                          {isOnBehalf ? "Paper document received" : "I have given HR the paper copy"}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {isOnBehalf
                            ? "Tick this when a paper or original document was handed in, with or without an upload. HR can also record it later on the request."
                            : "Leave this blank if you uploaded it, or will hand it in later."}
                        </span>
                      </span>
                    </label>

                    {physicalDocumentReceived ? (
                      <div>
                        <label
                          htmlFor="physicalDocumentNoteVisible"
                          className="text-sm font-medium"
                        >
                          Physical document note (optional)
                        </label>
                        <Textarea
                          id="physicalDocumentNoteVisible"
                          rows={2}
                          className="mt-2"
                          value={physicalDocumentNote}
                          onChange={(event) =>
                            setPhysicalDocumentNote(event.target.value)
                          }
                          placeholder="e.g. Medical certificate presented to HR desk"
                        />
                      </div>
                    ) : null}

                    <div>
                      <label htmlFor="reason" className="text-sm font-medium">
                        Reason
                      </label>
                      <Textarea
                        id="reason"
                        name="reason"
                        rows={3}
                        className="mt-2"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Optional reason for the absence"
                      />
                      {eventVersion ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          The people deciding this request read the reason and the comment. Keep private details in the private note.
                        </p>
                      ) : null}
                    </div>

                    {isSick ? (
                      <div className="space-y-2" data-testid="work-injury-question">
                        <label className="flex items-start gap-3">
                          <input type="checkbox" className="mt-0.5 size-4" checked={workInjury} onChange={(event) => setWorkInjury(event.target.checked)} />
                          <span>
                            <span className="block text-sm font-medium">This may have been caused by work</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">Only HR sees this, not the people deciding the request.</span>
                          </span>
                        </label>
                        {workInjury ? (
                          <div>
                            <label htmlFor="injuryDetailsText" className="text-sm font-medium">What happened (optional)</label>
                            <Textarea id="injuryDetailsText" rows={3} maxLength={2000} className="mt-2" value={injuryDetails} onChange={(event) => setInjuryDetails(event.target.value)} />
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <div>
                      <label
                        htmlFor="employeeComment"
                        className="text-sm font-medium"
                      >
                        Comment for approver
                      </label>
                      <Textarea
                        id="employeeComment"
                        name="employeeComment"
                        rows={3}
                        className="mt-2"
                        value={employeeComment}
                        onChange={(event) =>
                          setEmployeeComment(event.target.value)
                        }
                        placeholder={
                          isOnBehalf
                            ? "Optional note for the approver"
                            : "Optional note for your supervisor"
                        }
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="coverEmployeeId"
                        className="text-sm font-medium"
                      >
                        {isOnBehalf
                          ? "Who covers while they're away? (optional)"
                          : "Who covers while you're away? (optional)"}
                      </label>
                      <select
                        id="coverEmployeeId"
                        name="coverEmployeeId"
                        value={coverEmployeeId}
                        onChange={(event) => setCoverEmployeeId(event.target.value)}
                        aria-invalid={state.fieldErrors?.coverEmployeeId ? true : undefined}
                        className="mt-2 h-9 w-full rounded-[var(--radius-control)] border border-input bg-card px-3 text-sm"
                      >
                        <option value="">No one named</option>
                        {sameDepartmentCover.length > 0 ? (
                          <optgroup label="Same department">
                            {sameDepartmentCover.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {otherCover.length > 0 ? (
                          <optgroup label="Other departments">
                            {otherCover.map((option) => (
                              <option key={option.id} value={option.id}>
                                {option.name}
                                {option.departmentName ? ` · ${option.departmentName}` : ""}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                      </select>
                      {state.fieldErrors?.coverEmployeeId ? (
                        <p className="mt-1.5 text-sm text-destructive">
                          {state.fieldErrors.coverEmployeeId}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          Shown on Who&apos;s Out so the team knows who to ask.
                        </p>
                      )}
                    </div>

                    {isOnBehalf && allowHistoricalRecord ? (
                      <label className="flex items-start gap-3 rounded-xl border border-border p-3">
                        <input
                          type="checkbox"
                          checked={historicalRecord}
                          onChange={(event) =>
                            setHistoricalRecord(event.target.checked)
                          }
                          className="mt-0.5 size-4"
                        />
                        <span>
                          <span className="block text-sm font-medium">
                            Record as past approved leave
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            Skips approval and posts as taken.
                          </span>
                        </span>
                      </label>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>

            {step === "review" ? (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[0.9375rem] font-semibold text-heading">
                    Check your request
                  </h3>
                  <Button type="button" variant="link" onClick={() => goTo("dates")}>
                    Change something
                  </Button>
                </div>
                <dl className="grid gap-3 rounded-xl border border-border p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Employee</dt>
                    <dd className="mt-1 font-medium">
                      {data.employee.employeeName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Leave type</dt>
                    <dd className="mt-1 font-medium">
                      {selectedBalance?.leaveTypeName}
                    </dd>
                  </div>
                  {eventKind ? (
                    <div data-testid="leave-event-review">
                      <dt className="text-xs text-muted-foreground">For (private)</dt>
                      <dd className="mt-1 font-medium">
                        {leaveEventLine({ name: eventKind.name, relationship: eventRelationship || null, eventDate: eventDate || null })}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-xs text-muted-foreground">Dates</dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {startDate === endDate
                        ? formatDisplayDate(startDate)
                        : `${formatDisplayDate(startDate)} to ${formatDisplayDate(endDate)}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Covering</dt>
                    <dd className="mt-1 font-medium">
                      {coverOption ? coverOption.name : "No one named"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {selectedBalance?.countsCalendarDays ? "Calendar days" : "Working days"}
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {workingDays}
                    </dd>
                  </div>
                  {isPersonal && personalPreview ? (
                    <>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Personal leave left after
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {formatQuantity(personalPreview.personalAfter)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Vacation left after
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {formatQuantity(personalPreview.vacationAfter)}
                        </dd>
                      </div>
                    </>
                  ) : (
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Left after
                      </dt>
                      <dd className="mt-1 font-medium tabular-nums">
                        {balanceForecast
                          ? formatQuantity(balanceForecast.after)
                          : selectedBalance?.requiresBalance === false
                            ? "No balance used"
                            : "—"}
                      </dd>
                    </div>
                  )}
                  {reason.trim() ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">Reason</dt>
                      <dd className="mt-1 whitespace-pre-line font-medium">{reason}</dd>
                    </div>
                  ) : null}
                  {selectedBalance && (selectedBalance.documentRuleSet.rules.length > 0 || eventNeedsDocument) ? (
                    <div className="sm:col-span-2">
                      <dt className="text-xs text-muted-foreground">
                        Supporting documentation
                      </dt>
                      <dd className="mt-1 font-medium">
                        {!documentNeeded
                          ? "Not needed for these dates"
                          : physicalDocumentReceived
                            ? `${documentKindsLabel} — paper copy marked received`
                            : documentRequired
                              ? `${documentKindsLabel} — add it on the Details step (or mark the paper copy received)`
                              : `${documentKindsLabel} — can follow${
                                  documentCheck?.documents.dueOn ? `, due by ${formatDisplayDate(documentCheck.documents.dueOn)}` : ""
                                }`}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <div
                  className="space-y-3 rounded-xl border border-border p-4"
                  data-testid="leave-who-decides"
                >
                  <h3 className="text-sm font-semibold">Who decides</h3>
                {routePending && !routePreview ? (
                  <p className="text-sm text-muted-foreground">
                    Finding who decides…
                  </p>
                ) : null}
                {routePreview ? (
                  routePreview.ok ? (
                    <div className="space-y-3">
                      {routePreview.steps.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          {routePreview.terminalLabel}
                        </p>
                      ) : (
                        <ol className="space-y-2">
                          {routePreview.steps.map((item) => (
                            <li
                              key={item.sequenceNumber}
                              className="flex gap-3 text-sm"
                            >
                              <span className="font-medium tabular-nums text-muted-foreground">
                                {item.sequenceNumber}
                              </span>
                              <span>
                                <span className="font-medium">
                                  {item.stepLabel}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {item.assigneeDisplay}
                                  {item.isCapabilityPool
                                    ? " (any one of them)"
                                    : ""}
                                </span>
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                      <p className="text-xs text-muted-foreground">
                        When all have decided: {routePreview.terminalLabel}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-3 text-sm text-warning-ink">
                      <p className="font-medium">Nobody can decide this yet</p>
                      <p className="mt-1 text-xs opacity-90">
                        {routePreview.message}
                      </p>
                      {routePreview.steps.length > 0 ? (
                        <ol className="mt-2 space-y-1 text-xs">
                          {routePreview.steps.map((item) => (
                            <li key={item.sequenceNumber}>
                              {item.sequenceNumber}. {item.stepLabel} —{" "}
                              {item.assigneeDisplay}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </div>
                  )
                ) : null}
                </div>
                {/* Keep named fields present on final submit */}
                <input type="hidden" name="workInjury" value={isSick && workInjury ? "yes" : ""} />
                <input type="hidden" name="injuryDetails" value={isSick && workInjury ? injuryDetails : ""} />
                <input type="hidden" name="startDate" value={startDate} />
                <input type="hidden" name="endDate" value={endDate} />
                <input type="hidden" name="reason" value={reason} />
                <input
                  type="hidden"
                  name="shortNoticeReason"
                  value={shortNoticeAllowed ? shortNoticeReason : ""}
                />
                <input
                  type="hidden"
                  name="employeeComment"
                  value={employeeComment}
                />
                <input
                  type="hidden"
                  name="coverEmployeeId"
                  value={coverEmployeeId}
                />
                {!canSubmit ? (
                  <p className="text-sm text-destructive">
                    This can&apos;t be sent yet. Check the messages on this page.
                  </p>
                ) : null}
              </section>
            ) : (
              <>
                {/* Persist date/reason fields across steps so FormData works if user submits early */}
                {step !== "dates" ? (
                  <>
                    <input type="hidden" name="startDate" value={startDate} />
                    <input type="hidden" name="endDate" value={endDate} />
                  </>
                ) : null}
                {step !== "details" ? (
                  <>
                    <input type="hidden" name="reason" value={reason} />
                    <input
                      type="hidden"
                      name="employeeComment"
                      value={employeeComment}
                    />
                    <input
                      type="hidden"
                      name="coverEmployeeId"
                      value={coverEmployeeId}
                    />
                  </>
                ) : null}
              </>
            )}
          </>
        )}
        {bottomBar}
      </PageShell>
    </form>
  );
}

/** The year these dates fall in and its allowance, in plain words. */
function RequestYearNote({
  year,
  later,
  category,
}: {
  year: LeaveYearWindowRow;
  later: boolean;
  category: string | null;
}) {
  const allowance = Number(year.allowance);
  const carriedIn = Number(year.carriedIn);
  return (
    <div
      className="rounded-xl border border-border bg-muted/20 px-3 py-3 text-sm"
      data-testid="leave-request-year"
    >
      <p className="font-medium">
        These dates fall in {year.label.charAt(0).toLowerCase()}
        {year.label.slice(1)} ({year.start} to {year.end}).
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        That year allows {formatQuantity(allowance)}{" "}
        {allowance === 1 ? "day" : "days"}
        {carriedIn > 0 ? `, plus ${formatQuantity(carriedIn)} carried in` : ""};{" "}
        {formatQuantity(year.available)} available to book.
        {later && category === "VACATION"
          ? " Vacation you have not used by the end of the current year is added to it when the current year ends."
          : later
            ? " Each year has its own allowance."
            : ""}
      </p>
    </div>
  );
}
