"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CircleDollarSign,
  Send,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { checkLeaveNotice } from "@/src/modules/hr/lib/leave-rules";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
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
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { forecastLeave, type LeaveYearWindowRow } from "@/src/modules/hr/lib/leave-forecast";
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

type StepId =
  | "who"
  | "type"
  | "dates"
  | "particulars"
  | "support"
  | "route"
  | "review";

function formatQuantity(value: string | number): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function StepRail({
  steps,
  current,
}: {
  steps: { id: StepId; label: string }[];
  current: StepId;
}) {
  const currentIndex = steps.findIndex((step) => step.id === current);

  return (
    <ol className="flex flex-wrap gap-2 border-y border-border py-3">
      {steps.map((step, index) => {
        const done = index < currentIndex;
        const active = step.id === current;
        return (
          <li
            key={step.id}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs",
              active && "border-foreground bg-foreground text-background",
              done && !active && "border-success/40 text-success",
              !done && !active && "border-border text-muted-foreground",
            )}
          >
            <span className="font-medium tabular-nums">{index + 1}</span>
            <span>{step.label}</span>
            {done ? <Check className="size-3" /> : null}
          </li>
        );
      })}
    </ol>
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

  const steps = useMemo(() => {
    const base: { id: StepId; label: string }[] = [
      ...(isOnBehalf ? [{ id: "who" as const, label: "Who" }] : []),
      { id: "type", label: "Leave type" },
      { id: "dates", label: "Dates" },
      { id: "particulars", label: "Particulars" },
      { id: "support", label: "Supporting info" },
      { id: "route", label: "Authorization" },
      { id: "review", label: "Submit" },
    ];
    return base;
  }, [isOnBehalf]);

  const [step, setStep] = useState<StepId>(isOnBehalf ? "who" : "type");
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
    balanceForecast,
  } = useMemo(
    () => forecastLeave(data, leaveBalanceId, startDate, endDate),
    [data, leaveBalanceId, startDate, endDate],
  );
  const isSick = category === "SICK";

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
          }),
    [historicalRecord, data.documentContext, selectedBalance, startDate, endDate, workingDays, availableForDates],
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
    if (step !== "route" && step !== "review") {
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
        mode: data.mode,
        historicalRecord,
      }).then(setRoutePreview);
    });
  }, [
    step,
    selectedBalance,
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
  // Only the answer for the dates now shown counts.
  const ownClashMessage =
    ownClash && ownClash.key === `${startDate}|${endDate}` ? ownClash.message : null;

  const canSubmit =
    !noticeBlocks &&
    !ownClashMessage &&
    data.balances.length > 0 &&
    Boolean(selectedBalance) &&
    Boolean(startDate) &&
    Boolean(endDate) &&
    endDate >= startDate &&
    (historicalRecord || data.supervisor.canApprove);

  const stepIndex = steps.findIndex((item) => item.id === step);

  function goNext() {
    const next = steps[stepIndex + 1];
    if (next) setStep(next.id);
  }

  function goBack() {
    const prev = steps[stepIndex - 1];
    if (prev) setStep(prev.id);
  }

  function canAdvance(): boolean {
    switch (step) {
      case "who":
        return true;
      case "type":
        return Boolean(selectedBalance);
      case "dates":
        return Boolean(startDate && endDate && endDate >= startDate) && !noticeBlocks && !ownClashMessage;
      case "particulars":
        return workingDays > 0 || historicalRecord;
      case "support":
        return true;
      case "route":
        return historicalRecord || routePreview?.ok !== false;
      case "review":
        return canSubmit;
      default:
        return false;
    }
  }

  const headerTitle = isOnBehalf
    ? "Request leave for an employee"
    : "Request leave";
  const headerDescription = isOnBehalf
    ? `On behalf of ${data.employee.employeeName} · ${data.employee.employeeNumber}`
    : `${data.employee.employeeName} · ${data.employee.employeeNumber}`;

  const headerActions = (
    <FormPageActions cancelHref={cancelHref}>
      {step !== steps[0]?.id ? (
        <Button type="button" variant="outline" onClick={goBack}>
          <ArrowLeft />
          Back
        </Button>
      ) : null}
      {step !== "review" ? (
        // Distinct keys: React must never reuse the Continue <button> as the
        // Submit <button>. Reusing it flipped type="button" to "submit"
        // while the Continue click was still being handled, so the browser
        // submitted the form one step early (double-submit bug).
        <Button
          key="wizard-continue"
          type="button"
          disabled={!canAdvance()}
          onClick={goNext}
        >
          Continue
          <ArrowRight />
        </Button>
      ) : (
        <Button
          key="wizard-submit"
          type="submit"
          name="intent"
          value="submit"
          data-wizard-submit=""
          disabled={pending || !canSubmit}
        >
          <Send />
          {pending
            ? historicalRecord
              ? "Recording…"
              : "Submitting…"
            : historicalRecord
              ? "Record past leave"
              : "Submit request"}
        </Button>
      )}
    </FormPageActions>
  );

  return (
    <form
      ref={setFormElement}
      onSubmit={(event) => {
        // Only the explicit "Submit request" button on the last step may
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

      <PageShell>
        {isOnBehalf ? (
          <PeoplePageHeader
            title={headerTitle}
            description={headerDescription}
            actions={headerActions}
          />
        ) : (
          <MePageHeader
            title={headerTitle}
            description={headerDescription}
            actions={headerActions}
          />
        )}

        <StepRail steps={steps} current={step} />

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
              Your details are filled in from the returned request. Submitting
              creates a corrected request; the returned one stays on record.
            </p>
          </div>
        ) : null}

        {!data.supervisor.canApprove && !historicalRecord ? (
          <div className="border-y border-warning/40 bg-warning/10 py-4 text-sm text-warning-ink">
            <p className="font-medium">Approver not ready</p>
            <p className="mt-1 text-sm opacity-90">
              {data.supervisor.issueMessage}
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
            <p className="text-sm font-medium">No leave balances available</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {!data.currentContract
                ? isOnBehalf
                  ? "This employee needs a current employment contract first."
                  : "Create a current employment contract first."
                : "Leave entitlement rules may be missing, or balances could not be generated for this contract."}
            </p>
          </div>
        ) : (
          <>
            {step === "who" && isOnBehalf ? (
              <section className="space-y-4">
                <h2 className="text-[0.9375rem] font-semibold text-heading">
                  Requesting for
                </h2>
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

            {step === "type" ? (
              <section className="space-y-4">
                <div>
                  <h2 className="text-[0.9375rem] font-semibold text-heading">
                    Leave type
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Available days are for the current contract year (with
                    vacation rollover from earlier years when applicable).
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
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
                        onClick={() => setLeaveBalanceId(balance.id)}
                        className={cn(
                          "rounded-xl border p-4 text-left transition-colors",
                          selected
                            ? "border-foreground bg-muted/30"
                            : "border-border hover:border-foreground/40",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">
                              {balance.leaveTypeName}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {balance.leaveTypeCode} ·{" "}
                              {balance.leaveTypeCategory}
                            </p>
                          </div>
                          {selected ? (
                            <Check className="size-4 shrink-0" />
                          ) : null}
                        </div>
                        <p className="mt-3 text-lg font-semibold tabular-nums">
                          {formatQuantity(
                            personalEffective ?? balance.availableBalance,
                          )}
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            available this year
                          </span>
                        </p>
                        {balance.yearScoped && balance.entitlement != null ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Year entitlement {formatQuantity(balance.entitlement)}
                            {balance.rolledOverFromPriorYears
                              ? ` · ${formatQuantity(balance.rolledOverFromPriorYears)} rolled over`
                              : ""}
                          </p>
                        ) : null}
                        {personalEffective != null &&
                        personalEffective !== balance.availableBalance ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Limited by vacation (
                            {formatQuantity(balance.availableBalance)} personal
                            pool)
                          </p>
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
                <h2 className="text-[0.9375rem] font-semibold text-heading">
                  Dates
                </h2>
                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <label htmlFor="startDate" className="text-sm font-medium">
                      Start date
                    </label>
                    <Input
                      id="startDate"
                      name="startDate"
                      type="date"
                      value={startDate}
                      onChange={(event) => setStartDate(event.target.value)}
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
                      End date
                    </label>
                    <Input
                      id="endDate"
                      name="endDate"
                      type="date"
                      value={endDate}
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
                {selectedBalance?.yearWait ? (
                  <p
                    className="text-xs text-muted-foreground"
                    data-testid="leave-year-wait"
                  >
                    This year&apos;s {formatQuantity(selectedBalance.yearWait.lockedDays)}{" "}
                    {selectedBalance.leaveTypeName.toLowerCase()} days can be
                    taken from {formatDisplayDate(selectedBalance.yearWait.opensOn)}.
                    {Number(selectedBalance.availableBalance) -
                      selectedBalance.yearWait.lockedDays >
                    0
                      ? ` Before then, up to ${formatQuantity(
                          Number(selectedBalance.availableBalance) -
                            selectedBalance.yearWait.lockedDays,
                        )} days carried over can be taken.`
                      : ""}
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
                    Sick leave counts Mon–Fri working days. A Friday–Monday span
                    also charges the weekend (4 days).
                  </p>
                ) : null}
              </section>
            ) : null}

            {step === "particulars" ? (
              <section className="space-y-4">
                <div>
                  <h2 className="text-[0.9375rem] font-semibold text-heading">
                    Calculated particulars
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selectedBalance?.leaveTypeName} · {startDate} → {endDate}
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
                    <p className="font-medium">Sick sandwich weekend</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      This range includes Friday and Monday, so{" "}
                      {sandwichCallout.weekendCharged} weekend day(s) are
                      charged. Total chargeable days:{" "}
                      <span className="font-semibold tabular-nums text-foreground">
                        {sandwichCallout.total}
                      </span>
                      .
                    </p>
                  </div>
                ) : null}

                <HubMetricGrid columns={isPersonal ? 4 : 3}>
                  <HubMetricTile
                    label="Chargeable days"
                    value={workingDays}
                    hint={
                      isSick
                        ? "Mon–Fri + sandwich weekends"
                        : "Weekends and org holidays excluded"
                    }
                    icon={CalendarDays}
                  />
                  <HubMetricTile
                    label={
                      requestYearIsLater
                        ? isPersonal
                          ? "Personal available that year"
                          : "Available that year"
                        : isPersonal
                          ? "Personal available this year"
                          : "Available this year"
                    }
                    value={
                      isPersonal && personalPreview
                        ? formatQuantity(personalPreview.effectiveAvailable)
                        : selectedBalance
                          ? formatQuantity(availableForDates)
                          : "—"
                    }
                    hint={
                      selectedBalance
                        ? selectedBalance.leaveTypeCode
                        : "Select a leave type"
                    }
                    icon={CircleDollarSign}
                  />
                  <HubMetricTile
                    label={isPersonal ? "Personal after" : "After this request"}
                    value={
                      balanceForecast
                        ? formatQuantity(balanceForecast.after)
                        : "—"
                    }
                    hint={
                      balanceForecast?.shortfall
                        ? isSick
                          ? "Past the balance: allowed only where a sick leave policy covers you; pay for those days waits for a decision"
                          : "Forecast exceeds available balance"
                        : "Read-only forecast if submitted"
                    }
                    tone={balanceForecast?.shortfall ? "warning" : "neutral"}
                    icon={CircleDollarSign}
                  />
                  {isPersonal && personalPreview ? (
                    <HubMetricTile
                      label="Vacation after"
                      value={formatQuantity(personalPreview.vacationAfter)}
                      hint={
                        personalPreview.sliceApplies
                          ? `Also deducts ${formatQuantity(personalPreview.plan.vacationSliceQuantity ?? 0)} from vacation`
                          : "No vacation slice for these dates"
                      }
                      tone={
                        personalPreview.shortfall ? "warning" : "neutral"
                      }
                      icon={CircleDollarSign}
                    />
                  ) : null}
                </HubMetricGrid>

                {isPersonal && personalPreview ? (
                  <div className="rounded-xl border border-border px-3 py-3 text-sm">
                    <p className="font-medium">Personal ↔ vacation</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {personalPreview.sliceApplies
                        ? "Personal leave is also taken off your vacation leave. It counts once."
                        : data.personalFromVacation === "NEVER"
                          ? "Personal leave is separate from vacation leave."
                          : data.personalFromVacation === "FIRST_MONTHS"
                            ? data.personalRuleText
                            : "For these dates, personal leave is separate from vacation leave (not set on this contract year)."}
                    </p>
                    <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="text-muted-foreground">
                          Vacation available now
                        </dt>
                        <dd className="mt-0.5 font-medium tabular-nums">
                          {formatQuantity(personalPreview.vacationAvailable)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">
                          Vacation slice
                        </dt>
                        <dd className="mt-0.5 font-medium tabular-nums">
                          {personalPreview.plan.vacationSliceQuantity ?? "—"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ) : null}

                {overlapHints.length > 0 ? (
                  <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-3 text-sm">
                    <p className="font-medium">
                      Department overlap · {overlapHints.length} other request
                      {overlapHints.length === 1 ? "" : "s"}
                    </p>
                    <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {overlapHints.map((hint) => (
                        <li key={hint.id}>
                          {hint.employeeName} · {hint.leaveTypeName} ·{" "}
                          {hint.startDate}–{hint.endDate} ·{" "}
                          {hint.status.replaceAll("_", " ")}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {chargeableDays.length > 0 && chargeableDays.length <= 14 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[320px] text-xs">
                      <thead>
                        <tr className="border-b border-border text-left text-muted-foreground">
                          <th className="px-2 py-2 font-medium">Date</th>
                          <th className="px-2 py-2 text-right font-medium">
                            Charge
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
                              {day.date}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">
                              {day.quantity}
                            </td>
                            <td className="px-2 py-2 text-muted-foreground">
                              {day.isPublicHoliday
                                ? "Holiday"
                                : !day.isWorkingDay && day.quantity > 0
                                  ? "Sandwich weekend"
                                  : !day.isWorkingDay
                                    ? "Weekend"
                                    : "Working day"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Keep file input + physical attestation mounted across later steps. */}
            <div className={cn(step === "support" ? "space-y-4" : "sr-only")}>
              {step === "support" ? (
                <h2 className="text-[0.9375rem] font-semibold text-heading">
                  Supporting information
                </h2>
              ) : null}
              <div className="grid gap-5">
                {step === "support" && documentNeeded && documentCheck ? (
                  <div className="rounded-xl border border-border px-3 py-2.5 text-sm" data-testid="leave-document-needed">
                    <p className="font-medium">{documentKindsLabel} needed</p>
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {documentCheck.documents.reasons.map((item) => (
                        <li key={item.text}>{item.text}</li>
                      ))}
                    </ul>
                    {sandwichCallout ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatQuantity(workingDays)} day{workingDays === 1 ? "" : "s"} include sandwich weekend days.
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

                <div>
                  {step === "support" ? (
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
                    aria-label={step === "support" ? undefined : "Supporting document"}
                    accept=".pdf,.doc,.docx,image/*"
                    className="mt-2"
                    required={
                      documentRequired &&
                      !physicalDocumentReceived &&
                      step === "support"
                    }
                  />
                  {step === "support" ? (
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

                {step === "support" ? (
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
                          Physical supporting document received
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          Use when a paper or original document has been
                          presented instead of (or in addition to) a digital
                          upload. HR can also record this later on the request.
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
                    </div>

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

            {step === "route" ? (
              <section className="space-y-4">
                <div>
                  <h2 className="text-[0.9375rem] font-semibold text-heading">
                    Expected authorization route
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Preview of the current leave category pipeline. Assignees
                    are resolved for this employee; the approval engine is
                    unchanged.
                  </p>
                </div>
                {routePending && !routePreview ? (
                  <p className="text-sm text-muted-foreground">
                    Resolving route…
                  </p>
                ) : null}
                {routePreview ? (
                  routePreview.ok ? (
                    <div className="space-y-3 rounded-xl border border-border p-4">
                      <p className="text-sm font-medium">
                        {routePreview.pipelineKind}
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          {routePreview.pipelineCategory}
                          {routePreview.pipelineSource
                            ? ` · ${routePreview.pipelineSource}`
                            : ""}
                        </span>
                      </p>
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
                                    ? " · capability pool"
                                    : ""}
                                </span>
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Outcome: {routePreview.terminalLabel}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-3 text-sm text-warning-ink">
                      <p className="font-medium">Route not ready</p>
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
              </section>
            ) : null}

            {step === "review" ? (
              <section className="space-y-4">
                <h2 className="text-[0.9375rem] font-semibold text-heading">
                  Review & submit
                </h2>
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
                  <div>
                    <dt className="text-xs text-muted-foreground">Dates</dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {startDate} → {endDate}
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
                      Chargeable days
                    </dt>
                    <dd className="mt-1 font-medium tabular-nums">
                      {workingDays}
                    </dd>
                  </div>
                  {isPersonal && personalPreview ? (
                    <>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Personal after
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {formatQuantity(personalPreview.personalAfter)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          Vacation after
                        </dt>
                        <dd className="mt-1 font-medium tabular-nums">
                          {formatQuantity(personalPreview.vacationAfter)}
                        </dd>
                      </div>
                    </>
                  ) : (
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Balance after
                      </dt>
                      <dd className="mt-1 font-medium tabular-nums">
                        {balanceForecast
                          ? formatQuantity(balanceForecast.after)
                          : "—"}
                      </dd>
                    </div>
                  )}
                  {selectedBalance && selectedBalance.documentRuleSet.rules.length > 0 ? (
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
                              ? `${documentKindsLabel} — upload it on the Supporting info step (or mark the paper copy received)`
                              : `${documentKindsLabel} — can follow${
                                  documentCheck?.documents.dueOn ? `, due by ${formatDisplayDate(documentCheck.documents.dueOn)}` : ""
                                }`}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {/* Keep named fields present on final submit */}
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
                    Cannot submit until balances and approver requirements are
                    met.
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
                {step !== "support" ? (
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
