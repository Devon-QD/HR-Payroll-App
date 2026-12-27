"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Lock, MessageSquareWarning, PenLine, RotateCcw, Send, ShieldCheck, Trash2, UserCog, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useAutosave, type AutosaveResult } from "@/src/lib/use-autosave";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import { AutosaveNote } from "@/src/components/app/autosave-note";
import { AppraisalRouteBar } from "@/src/modules/appraisals/components/appraisal-route-bar";
import { appraisalRoute } from "@/src/modules/appraisals/lib/appraisal-route";
import {
  answerAppraisalQuery,
  approveAppraisalAsGm,
  cancelAppraisal,
  changeAppraisalSupervisor,
  deleteAppraisal,
  finaliseAppraisal,
  respondToAppraisal,
  reviewAppraisalAsHr,
  saveAppraisalRatings,
  signAppraisal,
  type AppraisalFormState,
} from "@/src/modules/appraisals/actions/appraisal-actions";
import { AppraisalBandBadge } from "@/src/modules/appraisals/components/appraisal-badges";
import { workOnAppraisal } from "@/src/modules/appraisals/actions/governed-actions";
import { Appeals, FollowUps, PlanForm, Reviews, Revisions, SendBack, StageFields, StageForm, StageNote } from "@/src/modules/appraisals/components/governed-parts";
import type { AppraisalDetail, CriterionView } from "@/src/modules/appraisals/data/get-appraisals";
import { EMPLOYEE_ACKNOWLEDGEMENT, SUPERVISOR_DECLARATION } from "@/src/modules/appraisals/lib/appraisal-flow";
import {
  isFinalRating,
  overallScore,
  RATING_MAX,
  RATING_MIN,
  suggestedFinalRating,
  type RatingLabel,
} from "@/src/modules/appraisals/lib/appraisal-scoring";

const idle: AppraisalFormState = { status: "idle", message: "" };

type Action = (previous: AppraisalFormState, formData: FormData) => Promise<AppraisalFormState>;

/** A step form: keeps typed values on refusal, toasts, refreshes on success. */
function useStep(action: Action) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(action, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router]);
  return { state, onSubmit, pending };
}

/** The same save as Save draft, without the message. */
function draftSaver(action: Action) {
  return async (data: FormData): Promise<AutosaveResult> => {
    data.set("intent", "save");
    const result = await action(idle, data);
    return result.status === "success" && result.updatedAt ? { ok: true, updatedAt: result.updatedAt } : { ok: false, message: result.message };
  };
}
const saveRatingsDraft = draftSaver(saveAppraisalRatings);
const saveFinalsDraft = draftSaver(finaliseAppraisal);
const saveWorkDraft = draftSaver(workOnAppraisal);

/** A long step form: saves its draft as you go, and warns if something typed is not stored yet. */
function useDraftStep(action: Action, saveDraft: (data: FormData) => Promise<AutosaveResult>) {
  const step = useStep(action);
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const autosave = useAutosave(formElement, saveDraft, step.pending);
  // A new object after each full save, by hand or by itself.
  const saved = useMemo(() => ({ state: step.state, key: autosave.cleanKey }), [step.state, autosave.cleanKey]);
  const unsavedDialog = useUnsavedFormWarning(formElement, step.state.status === "success" || (step.state.status === "idle" && autosave.cleanKey > 0) ? saved : null);
  return { ...step, onSubmit: autosave.waitFor(step.onSubmit), setFormElement, unsavedDialog, autosave };
}

function Hidden({ detail, savedAt }: { detail: AppraisalDetail; savedAt?: string | null }) {
  return (
    <>
      <input type="hidden" name="appraisalId" value={detail.id} />
      {/* The page may still hold the version from before the last draft save. */}
      <input type="hidden" name="updatedAt" value={savedAt && savedAt > detail.updatedAt ? savedAt : detail.updatedAt} />
      <StageFields detail={detail} />
    </>
  );
}

function Panel({ title, icon: Icon, children, testId, tone }: { title: string; icon?: typeof Send; children: React.ReactNode; testId?: string; tone?: "attention" }) {
  return (
    <section
      className={`space-y-4 rounded-xl border bg-card p-4 sm:p-5 ${tone === "attention" ? "border-primary/40 ring-1 ring-primary/15" : "border-border"}`}
      data-testid={testId}
    >
      <div className="flex items-center gap-2">
        {Icon ? <Icon className="size-4 text-muted-foreground" /> : null}
        <h2 className="text-[0.9375rem] font-semibold text-heading">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function sectionsOf(criteria: CriterionView[]): { title: string; items: CriterionView[] }[] {
  const out: { title: string; items: CriterionView[] }[] = [];
  for (const c of criteria) {
    const last = out[out.length - 1];
    if (last && last.title === c.section) last.items.push(c);
    else out.push({ title: c.section, items: [c] });
  }
  return out;
}

const fmt = (v: number | null, places = 0) => (v == null ? "—" : places ? v.toFixed(places) : String(v));

// ---------------------------------------------------------------------------
// Rating (employee self-rating or supervisor rating), blind
// ---------------------------------------------------------------------------

type Draft = Record<string, { rating: number | null; comment: string }>;

function RatingForm({ detail, side }: { detail: AppraisalDetail; side: "employee" | "supervisor" | "reviewer" }) {
  const { state, onSubmit, pending, setFormElement, unsavedDialog, autosave } = useDraftStep(detail.governed ? workOnAppraisal : saveAppraisalRatings, detail.governed ? saveWorkDraft : saveRatingsDraft);
  const mine = detail.governed?.myReview;
  const [draft, setDraft] = useState<Draft>(() =>
    Object.fromEntries(
      detail.criteria.map((c) => [
        c.id,
        side === "reviewer" ? { rating: mine?.ratings[c.id]?.rating ?? null, comment: mine?.ratings[c.id]?.comment ?? "" } : side === "employee" ? { rating: c.employeeRating, comment: c.employeeComment ?? "" } : { rating: c.supervisorRating, comment: c.supervisorComment ?? "" },
      ]),
    ),
  );
  const payload = JSON.stringify(Object.fromEntries(Object.entries(draft).map(([id, v]) => [id, { rating: v.rating, comment: v.comment }])));
  const answered = Object.values(draft).filter((v) => v.rating != null).length;
  const due = side === "employee" ? detail.selfDueDate : detail.supervisorDueDate;
  return (
    <Panel title={side === "employee" ? "Rate yourself" : `Rate ${detail.employee.name}`} icon={PenLine} testId="appraisal-rating-form" tone="attention">
      <p className="text-sm text-muted-foreground">
        {side === "employee"
          ? "Your supervisor rates you separately. Neither of you sees the other's ratings until both have submitted."
          : side === "reviewer"
            ? "Rate from what you know. You see nobody else's ratings until you submit, and the employee does not see yours."
          : detail.governed && !detail.governed.hasSelf ? "The employee does not rate themselves in this appraisal."
          : "The employee rates themselves separately. Neither of you sees the other's ratings until both have submitted."}
        {due ? ` Due ${formatDisplayDate(due)}.` : ""}
        {detail.requireCommentAtExtremes ? " A rating of 1 or 5 needs a comment." : ""}
      </p>
      <form ref={setFormElement} onSubmit={onSubmit} className="space-y-6">
        {unsavedDialog}
        <Hidden detail={detail} savedAt={autosave.updatedAt} />
        <input type="hidden" name="side" value={side} />
        <input type="hidden" name="ratings" value={payload} />
        {sectionsOf(detail.criteria).map((section) => (
          <fieldset key={section.title} className="space-y-4">
            <legend className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</legend>
            {section.items.map((c, index) => {
              const value = draft[c.id] ?? { rating: null, comment: "" };
              const extreme = value.rating === RATING_MIN || value.rating === RATING_MAX;
              const showComment = c.allowComment || (detail.requireCommentAtExtremes && extreme);
              const error = state.fieldErrors?.[c.id];
              return (
                <div key={c.id} className="space-y-2 rounded-lg border border-border/70 p-3" data-testid="appraisal-question">
                  <p className="text-sm font-medium">
                    {index + 1}. {c.prompt}
                  </p>
                  {c.guidance ? <p className="text-xs text-muted-foreground">{c.guidance}</p> : null}
                  <RatingPicker
                    name={`rate-${c.id}`}
                    labels={detail.ratingLabels}
                    value={value.rating}
                    onChange={(rating) => setDraft((d) => ({ ...d, [c.id]: { ...value, rating } }))}
                  />
                  {showComment ? (
                    <label className="block text-xs font-medium text-muted-foreground">
                      Comment{detail.requireCommentAtExtremes && extreme ? " (required for a 1 or 5)" : " (optional)"}
                      <Textarea
                        className="mt-1"
                        rows={2}
                        maxLength={4000}
                        value={value.comment}
                        aria-label={`Comment for ${c.prompt}`}
                        onChange={(e) => setDraft((d) => ({ ...d, [c.id]: { ...value, comment: e.target.value } }))}
                      />
                    </label>
                  ) : null}
                  {error ? <FieldError>{error}</FieldError> : null}
                </div>
              );
            })}
          </fieldset>
        ))}
        {side === "reviewer" ? <TextBlock name="comment" label="Overall comment (optional)" defaultValue={mine?.comment ?? ""} /> : null}
        <StageNote detail={detail} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-sm text-muted-foreground">
            {answered} of {detail.criteria.length} answered · <AutosaveNote status={autosave.status} />
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
              Save draft
            </Button>
            <Button type="submit" name="intent" value="submit" disabled={pending} data-testid="appraisal-submit-ratings">
              <Send />
              Submit ratings
            </Button>
          </div>
        </div>
      </form>
    </Panel>
  );
}

function RatingPicker({ name, labels, value, onChange }: { name: string; labels: RatingLabel[]; value: number | null; onChange: (v: number) => void }) {
  const selected = labels.find((l) => l.value === value);
  return (
    <div className="space-y-1">
      <div role="radiogroup" className="flex flex-wrap gap-2">
        {labels.map((l) => (
          <label
            key={l.value}
            title={l.description}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
              value === l.value ? "border-primary bg-tint text-primary" : "border-border hover:bg-muted"
            }`}
          >
            <input type="radio" className="sr-only" name={name} value={l.value} checked={value === l.value} onChange={() => onChange(l.value)} aria-label={`${l.value} ${l.label}`} />
            <span className="font-semibold tabular-nums">{l.value}</span>
            <span className="hidden sm:inline">{l.label}</span>
          </label>
        ))}
      </div>
      {selected ? <p className="text-xs text-muted-foreground">{selected.description}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Side by side (read-only) and the finals editor
// ---------------------------------------------------------------------------

/** The 70/30 formula value for a question, once both ratings are in. */
function formulaRating(c: CriterionView): number | null {
  return c.suggestedRating ?? (c.supervisorRating != null && c.employeeRating != null ? suggestedFinalRating(c.supervisorRating, c.employeeRating) : null);
}

/** True when a final rating differs from the 70/30 formula (compared at one decimal). */
function isAdjusted(final: number | null, formula: number | null): boolean {
  return final != null && formula != null && Math.abs(final - formula) >= 0.05;
}

function RatingCell({ heading, value, labels }: { heading: string; value: number | null; labels: RatingLabel[] }) {
  const label = labels.find((l) => l.value === value);
  return (
    <td data-label={heading} className="px-2 py-2 text-center tabular-nums" title={label ? `${label.value} · ${label.label}` : undefined}>
      {fmt(value)}
    </td>
  );
}

function PersonHeader({ name, role }: { name: string; role: string }) {
  return (
    <th className="px-2 py-2 text-center font-medium normal-case tracking-normal">
      <span className="block text-foreground">{name}</span>
      <span className="block text-xs font-normal uppercase tracking-wide text-muted-foreground">{role}</span>
    </th>
  );
}

function ComparisonTable({ detail, finals, onFinal }: { detail: AppraisalDetail; finals?: Record<string, string>; onFinal?: (id: string, v: string) => void }) {
  const v = detail.visibility;
  const editing = Boolean(finals && onFinal);
  const showFinal = v.finalRatings || editing;
  const flagged = detail.criteria.filter((c) => c.gapFlagged).length;
  const employeeName = detail.employee.name;
  const supervisorName = detail.supervisor?.name ?? "Supervisor";
  const adjusted = editing ? 0 : detail.criteria.filter((c) => isAdjusted(c.finalRating, formulaRating(c))).length;
  return (
    <div className="space-y-2">
      {flagged > 0 ? (
        <p className="flex items-center gap-2 text-sm text-warning-ink" data-testid="appraisal-gap-count">
          <AlertTriangle className="size-4" />
          {flagged} question{flagged === 1 ? "" : "s"} with a gap of 2 or more: talk these through.
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="phone-cards w-full min-w-[36rem] text-sm" data-testid="appraisal-comparison">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Question</th>
              {v.employeeRatings ? <PersonHeader name={employeeName} role="Self-rating" /> : null}
              {v.supervisorRatings ? <PersonHeader name={supervisorName} role="Supervisor" /> : null}
              {showFinal ? <PersonHeader name="Final" role={editing ? "You set" : "Agreed"} /> : null}
            </tr>
          </thead>
          {sectionsOf(detail.criteria).map((section) => (
            <tbody key={section.title}>
              <tr>
                <td colSpan={4} className="pt-4 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {section.title}
                </td>
              </tr>
              {section.items.map((c) => {
                const formula = formulaRating(c);
                const finalValue = finals?.[c.id];
                const finalNumber = finalValue === undefined || finalValue === "" ? null : Number(finalValue);
                const finalError = finalNumber != null && !isFinalRating(finalNumber);
                return (
                  <tr key={c.id} className={`border-b border-border/60 align-top ${c.gapFlagged ? "bg-warning-bg/50" : ""}`} data-gap={c.gapFlagged ? "1" : undefined}>
                    <td className="py-2 pr-3">
                      <p className="font-medium">{c.prompt}</p>
                      {c.employeeComment ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          <span className="font-medium">{employeeName}:</span> {c.employeeComment}
                        </p>
                      ) : null}
                      {c.supervisorComment ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          <span className="font-medium">{supervisorName}:</span> {c.supervisorComment}
                        </p>
                      ) : null}
                      {c.gapFlagged ? (
                        <Badge variant="warning" className="mt-1">
                          Gap of {Math.abs((c.supervisorRating ?? 0) - (c.employeeRating ?? 0))}
                        </Badge>
                      ) : null}
                    </td>
                    {v.employeeRatings ? <RatingCell heading={employeeName} value={c.employeeRating} labels={detail.ratingLabels} /> : null}
                    {v.supervisorRatings ? <RatingCell heading={supervisorName} value={c.supervisorRating} labels={detail.ratingLabels} /> : null}
                    {showFinal ? (
                      <td data-label="Final" className="px-2 py-2 text-center tabular-nums">
                        {finals && onFinal ? (
                          <div className="flex flex-col items-center gap-1">
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="0.1"
                              min={RATING_MIN}
                              max={RATING_MAX}
                              value={finalValue ?? ""}
                              onChange={(e) => onFinal(c.id, e.target.value)}
                              aria-label={`Final rating for ${c.prompt}`}
                              aria-invalid={finalError || undefined}
                              className="h-8 w-20 text-center"
                            />
                            {formula != null && isAdjusted(finalNumber, formula) ? (
                              <button
                                type="button"
                                className="text-xs text-primary underline-offset-2 hover:underline"
                                onClick={() => onFinal(c.id, formula.toFixed(1))}
                                data-testid="appraisal-final-reset"
                              >
                                Reset to {formula.toFixed(1)}
                              </button>
                            ) : formula != null ? (
                              <span className="text-xs text-muted-foreground">70/30 blend</span>
                            ) : null}
                          </div>
                        ) : (
                          <>
                            <span className="font-semibold">{fmt(c.finalRating, 1)}</span>
                            {isAdjusted(c.finalRating, formula) ? (
                              <span className="block text-xs text-info" title={`The 70/30 blend gave ${formula!.toFixed(1)}; the supervisor set ${fmt(c.finalRating, 1)}.`} data-testid="appraisal-final-adjusted">
                                {c.finalRating! > formula! ? "▲" : "▼"} from {formula!.toFixed(1)}
                              </span>
                            ) : null}
                          </>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {showFinal ? (
        <p className="text-xs text-muted-foreground" data-testid="appraisal-final-note">
          {detail.governed && !v.employeeRatings ? "" : detail.governed && !detail.governed.hasSelf ? "Final ratings start from the supervisor's. " : <>Final ratings start as a blend: 70% {supervisorName}&apos;s rating and 30% {employeeName}&apos;s self-rating.</>}
          {editing
            ? " Change any of them after you have talked it through."
            : adjusted > 0
              ? ` The supervisor changed ${adjusted} of them; the arrow shows the blend it replaced.`
              : " None were changed."}
        </p>
      ) : null}
    </div>
  );
}

function initialFinals(detail: AppraisalDetail): Record<string, string> {
  return Object.fromEntries(
    detail.criteria.map((c) => {
      const value = c.finalRating ?? formulaRating(c);
      return [c.id, value == null ? "" : value.toFixed(1)];
    }),
  );
}

function liveOverall(detail: AppraisalDetail, finals: Record<string, string>) {
  return overallScore(
    detail.criteria.map((c) => {
      const raw = finals[c.id];
      const n = raw === undefined || raw === "" ? null : Number(raw);
      return { id: c.id, section: c.section, sectionWeight: c.sectionWeight, weight: c.weight, finalRating: n != null && isFinalRating(n) ? n : null };
    }),
  );
}

function finalsPayload(finals: Record<string, string>): string {
  return JSON.stringify(Object.fromEntries(Object.entries(finals).map(([id, v]) => [id, v === "" ? null : Number(v)])));
}

function FinaliseForm({ detail }: { detail: AppraisalDetail }) {
  const { state, onSubmit, pending, setFormElement, unsavedDialog, autosave } = useDraftStep(detail.governed ? workOnAppraisal : finaliseAppraisal, detail.governed ? saveWorkDraft : saveFinalsDraft);
  const act = detail.governed?.act;
  // Only the supervisor writes the supervisor's part.
  const writes = !act || act.asSupervisor;
  const [finals, setFinals] = useState(() => initialFinals(detail));
  const overall = useMemo(() => liveOverall(detail, finals), [detail, finals]);
  const errorCount = Object.keys(state.fieldErrors ?? {}).filter((k) => detail.criteria.some((c) => c.id === k)).length;
  return (
    <Panel title={act?.stageName ?? "Set the final ratings"} icon={ShieldCheck} testId="appraisal-finalise-form" tone="attention">
      <p className="text-sm text-muted-foreground">
        Each final rating is pre-filled with a blend of 70% your rating and 30% {detail.employee.name}&apos;s. Change any of them (1.0 to 5.0) after you have talked it through; the record shows which ones you changed. Questions with a gap of 2 or more are highlighted.
      </p>
      <form ref={setFormElement} onSubmit={onSubmit} className="space-y-4">
        {unsavedDialog}
        <Hidden detail={detail} savedAt={autosave.updatedAt} />
        <input type="hidden" name="finals" value={finalsPayload(finals)} />
        <ComparisonTable detail={{ ...detail, visibility: { ...detail.visibility, finalRatings: true } }} finals={finals} onFinal={(id, v) => setFinals((f) => ({ ...f, [id]: v }))} />
        {errorCount ? <FieldError>{errorCount} final rating(s) need fixing: 1.0 to 5.0, one decimal.</FieldError> : null}
        <div className="flex items-center gap-3 rounded-lg bg-muted/40 p-3 text-sm">
          <span className="text-muted-foreground">Overall (weighted)</span>
          <AppraisalBandBadge overall={overall} />
        </div>
        {writes ? (
          <>
        <TextBlock name="supervisorComments" label="Overall comments" defaultValue={detail.supervisorComments ?? ""} error={state.fieldErrors?.supervisorComments} />
        <TextBlock name="developmentPlan" label="Development plan (optional)" defaultValue={detail.developmentPlan ?? ""} />
        <TextBlock name="nextPeriodGoals" label="Goals for the next period (optional)" defaultValue={detail.nextPeriodGoals ?? ""} />
          </>
        ) : null}
        <StageNote detail={detail} always={!writes} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <p className="mr-auto text-sm"><AutosaveNote status={autosave.status} /></p>
          <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
            Save draft
          </Button>
          <Button type="submit" name="intent" value="submit" disabled={pending} data-testid="appraisal-finalise-submit">
            <Send />
            {act ? "Submit the final ratings" : `Send to ${detail.employee.name}`}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function TextBlock({ name, label, defaultValue, error, required, testId }: { name: string; label: string; defaultValue?: string; error?: string; required?: boolean; testId?: string }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <Textarea name={name} defaultValue={defaultValue} rows={3} maxLength={4000} required={required} className="mt-1" data-testid={testId} aria-invalid={error ? true : undefined} />
      {error ? <FieldError>{error}</FieldError> : null}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Employee review: accept, or one query
// ---------------------------------------------------------------------------

function ReviewForms({ detail }: { detail: AppraisalDetail }) {
  const governed = detail.governed != null;
  const accept = useStep(governed ? workOnAppraisal : respondToAppraisal);
  const query = useStep(governed ? workOnAppraisal : respondToAppraisal);
  const [querying, setQuerying] = useState(false);
  const canQuery = governed || detail.actions.includes("QUERY");
  return (
    <Panel title="Review your final ratings" icon={CheckCircle2} testId="appraisal-review-forms" tone="attention">
      <p className="text-sm text-muted-foreground">
        {governed ? "Accept the ratings, or say that you disagree and why. What you write stays on the record with the ratings you disagreed with." : "Accept the ratings to go on to signing, or raise one query if you think something is wrong."}
        {governed ? "" : canQuery ? " You can raise only one query, so put everything in it." : " You have already raised your query."}
      </p>
      {!querying ? (
        <div className="flex flex-wrap gap-2">
          <form onSubmit={accept.onSubmit}>
            <Hidden detail={detail} />
            <input type="hidden" name="decision" value="ACCEPT" />
            <input type="hidden" name="response" value="ACCEPT" />
            <Button type="submit" disabled={accept.pending} data-testid="appraisal-accept">
              <CheckCircle2 />
              Accept the ratings
            </Button>
          </form>
          {canQuery ? (
            <Button type="button" variant="outline" onClick={() => setQuerying(true)} data-testid="appraisal-open-query">
              <MessageSquareWarning />
              {governed ? "Disagree" : "Raise a query"}
            </Button>
          ) : null}
        </div>
      ) : (
        <form onSubmit={query.onSubmit} className="space-y-3">
          <Hidden detail={detail} />
          <input type="hidden" name="decision" value="QUERY" />
          <input type="hidden" name="response" value="DISAGREE" />
          <StageNote detail={detail} />
          <TextBlock name="queryReason" label="What do you disagree with, and why?" required error={query.state.fieldErrors?.queryReason} testId="appraisal-query-reason" />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={query.pending} data-testid="appraisal-query-submit">
              {governed ? "Send my answer" : "Send query"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setQuerying(false)}>
              Back
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

function AnswerQueryForm({ detail }: { detail: AppraisalDetail }) {
  const { state, onSubmit, pending } = useStep(detail.governed ? workOnAppraisal : answerAppraisalQuery);
  const [outcome, setOutcome] = useState<"ADJUSTED" | "KEPT">("KEPT");
  const [finals, setFinals] = useState(() => initialFinals(detail));
  const overall = useMemo(() => liveOverall(detail, finals), [detail, finals]);
  return (
    <Panel title={detail.governed ? "Answer the disagreement" : "Answer the query"} icon={MessageSquareWarning} testId="appraisal-answer-form" tone="attention">
      <blockquote className="rounded-lg border-l-4 border-warning bg-warning-bg/40 p-3 text-sm">{detail.query?.reason}</blockquote>
      <form onSubmit={onSubmit} className="space-y-4">
        <Hidden detail={detail} />
        <input type="hidden" name="finals" value={outcome === "ADJUSTED" ? finalsPayload(finals) : detail.governed ? finalsPayload(initialFinals(detail)) : ""} />
        <div role="radiogroup" className="flex flex-wrap gap-4 text-sm">
          {(
            [
              ["KEPT", "Keep the ratings"],
              ["ADJUSTED", "Adjust the ratings"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="queryOutcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)} />
              {label}
            </label>
          ))}
        </div>
        {state.fieldErrors?.queryOutcome ? <FieldError>{state.fieldErrors.queryOutcome}</FieldError> : null}
        {outcome === "ADJUSTED" ? (
          <>
            <ComparisonTable detail={detail} finals={finals} onFinal={(id, v) => setFinals((f) => ({ ...f, [id]: v }))} />
            <div className="flex items-center gap-3 rounded-lg bg-muted/40 p-3 text-sm">
              <span className="text-muted-foreground">Overall (weighted)</span>
              <AppraisalBandBadge overall={overall} />
            </div>
          </>
        ) : null}
        <TextBlock name="queryResponse" label="Your answer to the employee" required error={state.fieldErrors?.queryResponse} testId="appraisal-query-response" />
        <StageNote detail={detail} />
        <div className="flex justify-end">
          <Button type="submit" disabled={pending} data-testid="appraisal-answer-submit">
            <Send />
            Send answer
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------

function SignForm({ detail, side }: { detail: AppraisalDetail; side: "employee" | "supervisor" }) {
  const { state, onSubmit, pending } = useStep(detail.governed ? workOnAppraisal : signAppraisal);
  const person = side === "employee" ? detail.employee : detail.supervisorSignature;
  const expected = person ? `${(person.preferredName || person.firstName).trim()} ${person.lastName.trim()}` : "";
  return (
    <Panel title={side === "employee" ? "Acknowledge and sign" : "Sign as supervisor"} icon={PenLine} testId={`appraisal-sign-${side}`} tone="attention">
      <form onSubmit={onSubmit} className="space-y-3">
        <Hidden detail={detail} />
        <input type="hidden" name="side" value={side} />
        <p className="rounded-lg bg-muted/40 p-3 text-sm">{side === "employee" ? EMPLOYEE_ACKNOWLEDGEMENT : SUPERVISOR_DECLARATION}</p>
        {side === "employee" ? <TextBlock name="employeeComments" label="Your comments (optional)" /> : null}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="agreed" className="mt-1" data-testid="appraisal-sign-agree" />
          <span>{side === "employee" ? "I have read this appraisal and acknowledge it." : "I confirm the statement above."}</span>
        </label>
        <label className="block text-sm font-medium">
          Type your full name to sign
          <Input name="typedName" autoComplete="off" placeholder={expected} className="mt-1 max-w-sm" data-testid="appraisal-sign-name" aria-invalid={state.fieldErrors?.typedName ? true : undefined} />
          {state.fieldErrors?.typedName ? <FieldError>{state.fieldErrors.typedName}</FieldError> : null}
        </label>
        <StageNote detail={detail} />
        <div className="flex justify-end">
          <Button type="submit" disabled={pending} data-testid="appraisal-sign-submit">
            <PenLine />
            Sign
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// HR review and GM approval
// ---------------------------------------------------------------------------

function DecisionForm({ detail, who }: { detail: AppraisalDetail; who: "hr" | "gm" }) {
  const { state, onSubmit, pending } = useStep(who === "hr" ? reviewAppraisalAsHr : approveAppraisalAsGm);
  return (
    <Panel title={who === "hr" ? "HR review" : "General Manager approval"} icon={ShieldCheck} testId={`appraisal-decision-${who}`} tone="attention">
      <p className="text-sm text-muted-foreground">
        {who === "hr"
          ? "Check the appraisal is complete and fair. Approving sends it to the General Manager; returning sends it back to the supervisor and clears both signatures."
          : "Approving locks the appraisal and files it on the employee's record. Returning sends it back to the supervisor and clears both signatures."}
      </p>
      <form onSubmit={onSubmit} className="space-y-3">
        <Hidden detail={detail} />
        <TextBlock name="comment" label="Comment (required to return)" error={state.fieldErrors?.comment} testId={`appraisal-decision-comment-${who}`} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" name="decision" value="RETURN" variant="outline" disabled={pending} data-testid={`appraisal-return-${who}`}>
            <RotateCcw />
            Return to supervisor
          </Button>
          <Button type="submit" name="decision" value="APPROVE" disabled={pending} data-testid={`appraisal-approve-${who}`}>
            <CheckCircle2 />
            {who === "hr" ? "Complete HR review" : "Approve"}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// HR tools
// ---------------------------------------------------------------------------

/** Permanent delete. The page goes away, so toast from the result and navigate. */
function DeleteAppraisalForm({ detail }: { detail: AppraisalDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      const result = await deleteAppraisal(idle, formData);
      if (result.status === "success") {
        toast.success(result.message);
        router.push(result.id ? `/appraisals/rounds/${result.id}` : "/appraisals");
        router.refresh();
      } else {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.message);
      }
    });
  };
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-destructive/40 p-3" data-testid="appraisal-delete-form">
      <Hidden detail={detail} />
      <p className="text-sm">
        This permanently deletes {detail.employee.name}&apos;s appraisal with all its ratings, comments and signatures. It cannot be undone. To keep a record instead, cancel it.
        {" "}To do it over, start a new round for {detail.employee.firstName} afterwards.
      </p>
      <TextBlock name="reason" label="Why is it being deleted?" required error={errors.reason} testId="appraisal-delete-reason" />
      <label className="block text-sm font-medium">
        Type DELETE to confirm
        <Input name="confirm" autoComplete="off" className="mt-1 max-w-xs" data-testid="appraisal-delete-confirm" aria-invalid={errors.confirm ? true : undefined} />
        {errors.confirm ? <FieldError>{errors.confirm}</FieldError> : null}
      </label>
      <Button type="submit" size="sm" variant="destructive" disabled={pending} data-testid="appraisal-delete-submit">
        <Trash2 />
        Delete permanently
      </Button>
    </form>
  );
}

function HrTools({ detail }: { detail: AppraisalDetail }) {
  const change = useStep(changeAppraisalSupervisor);
  const cancel = useStep(cancelAppraisal);
  const [open, setOpen] = useState<"change" | "cancel" | "delete" | null>(null);
  const canChange = detail.actions.includes("CHANGE_SUPERVISOR");
  const canCancel = detail.actions.includes("CANCEL");
  const canDelete = detail.actions.includes("DELETE");
  if (!canChange && !canCancel && !canDelete) return null;
  return (
    <Panel title="HR tools" icon={UserCog} testId="appraisal-hr-tools">
      <div className="flex flex-wrap gap-2">
        {canChange ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(open === "change" ? null : "change")}>
            <UserCog />
            Change supervisor
          </Button>
        ) : null}
        {canCancel ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(open === "cancel" ? null : "cancel")}>
            <XCircle />
            Cancel appraisal
          </Button>
        ) : null}
        {canDelete ? (
          <Button type="button" variant="outline" size="sm" className="text-destructive" onClick={() => setOpen(open === "delete" ? null : "delete")} data-testid="appraisal-open-delete">
            <Trash2 />
            Delete appraisal
          </Button>
        ) : null}
      </div>
      {open === "delete" ? <DeleteAppraisalForm detail={detail} /> : null}
      {open === "change" ? (
        <form onSubmit={change.onSubmit} className="space-y-3">
          <Hidden detail={detail} />
          <label className="block text-sm font-medium">
            New supervisor
            <select name="supervisorUserId" defaultValue="" required className="mt-1 block h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm">
              <option value="" disabled>
                Choose…
              </option>
              {detail.supervisorOptions.map((o) => (
                <option key={o.userId} value={o.userId}>
                  {o.name}
                  {o.position ? ` · ${o.position}` : ""}
                </option>
              ))}
            </select>
          </label>
          {change.state.fieldErrors?.supervisorUserId ? <FieldError>{change.state.fieldErrors.supervisorUserId}</FieldError> : null}
          <TextBlock name="reason" label="Reason" required error={change.state.fieldErrors?.reason} />
          {detail.stage === "RATING" ? <p className="text-xs text-muted-foreground">The new supervisor rates from scratch; any supervisor ratings so far are cleared.</p> : null}
          <Button type="submit" size="sm" disabled={change.pending}>
            Change supervisor
          </Button>
        </form>
      ) : null}
      {open === "cancel" ? (
        <form onSubmit={cancel.onSubmit} className="space-y-3">
          <Hidden detail={detail} />
          <TextBlock name="reason" label="Why is it being cancelled?" required error={cancel.state.fieldErrors?.reason} />
          <Button type="submit" size="sm" variant="destructive" disabled={cancel.pending}>
            Cancel appraisal
          </Button>
        </form>
      ) : null}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// The record so far
// ---------------------------------------------------------------------------

function Record({ detail }: { detail: AppraisalDetail }) {
  const entries: { label: string; body: React.ReactNode }[] = [];
  if (detail.returned) entries.push({ label: `Returned ${formatDisplayDate(detail.returned.at)}`, body: detail.returned.reason });
  if (detail.supervisorComments) entries.push({ label: "Supervisor's overall comments", body: detail.supervisorComments });
  if (detail.developmentPlan) entries.push({ label: "Development plan", body: detail.developmentPlan });
  if (detail.nextPeriodGoals) entries.push({ label: "Goals for the next period", body: detail.nextPeriodGoals });
  if (detail.query)
    entries.push({
      label: `${detail.governed ? "The employee disagreed" : "Query raised"} ${formatDisplayDate(detail.query.raisedAt)}`,
      body: (
        <>
          <p>{detail.query.reason}</p>
          {detail.query.answeredAt ? (
            <p className="mt-2 text-muted-foreground">
              Answered {formatDisplayDate(detail.query.answeredAt)} ({detail.query.outcome === "ADJUSTED" ? "ratings adjusted" : "ratings kept"}): {detail.query.response}
            </p>
          ) : null}
        </>
      ),
    });
  if (detail.employeeAcceptedAt) entries.push({ label: "Employee accepted the ratings", body: formatDisplayDate(detail.employeeAcceptedAt) });
  if (detail.employeeSigned)
    entries.push({
      label: "Employee acknowledged",
      body: (
        <>
          Signed &ldquo;{detail.employeeSigned.name}&rdquo; on {formatDisplayDate(detail.employeeSigned.at)}. Acknowledging is not the same as agreeing.
          {detail.employeeComments ? <span className="mt-1 block">Comments: {detail.employeeComments}</span> : null}
        </>
      ),
    });
  if (detail.supervisorSigned) entries.push({ label: "Supervisor signed", body: `Signed “${detail.supervisorSigned.name}” on ${formatDisplayDate(detail.supervisorSigned.at)}.` });
  if (detail.hrReview) entries.push({ label: "HR review completed", body: `${formatDisplayDate(detail.hrReview.at)}${detail.hrReview.by ? ` by ${detail.hrReview.by}` : ""}${detail.hrReview.comment ? `: ${detail.hrReview.comment}` : ""}` });
  if (detail.gmApproval) entries.push({ label: "Approved by the General Manager", body: `${formatDisplayDate(detail.gmApproval.at)}${detail.gmApproval.by ? ` by ${detail.gmApproval.by}` : ""}${detail.gmApproval.comment ? `: ${detail.gmApproval.comment}` : ""}` });
  if (detail.cancelled) entries.push({ label: `Cancelled ${formatDisplayDate(detail.cancelled.at)}`, body: detail.cancelled.reason });
  if (!entries.length) return null;
  return (
    <Panel title="Record" icon={Lock} testId="appraisal-record">
      <dl className="space-y-3 text-sm">
        {entries.map((e, i) => (
          <div key={i}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{e.label}</dt>
            <dd className="mt-0.5 whitespace-pre-wrap">{e.body}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function AppraisalWorkspace({ detail }: { detail: AppraisalDetail }) {
  const a = detail.actions;
  const governed = detail.governed;
  const part = governed?.act?.part ?? null;
  const anyVisible = detail.visibility.employeeRatings || detail.visibility.supervisorRatings;
  const rating = governed ? (part === "SELF" ? "employee" : part === "SUPERVISOR" ? "supervisor" : part === "REVIEWER" ? "reviewer" : null) : a.includes("SELF_RATE") ? "employee" : a.includes("SUPERVISOR_RATE") ? "supervisor" : null;
  // While rating, the rater's own form replaces the table.
  const showTable = anyVisible && !rating && !a.includes("FINALISE") && !a.includes("ANSWER_QUERY") && (governed ? detail.visibility.employeeRatings && detail.visibility.supervisorRatings : detail.stage !== "RATING");
  const route = governed ? null : appraisalRoute(
    {
      stage: detail.stage,
      employeeSubmitted: detail.employeeSubmittedAt != null,
      supervisorSubmitted: detail.supervisorSubmittedAt != null,
      employeeSigned: detail.employeeSigned != null,
      supervisorSigned: detail.supervisorSigned != null,
    },
    { employee: detail.employee.name, supervisor: detail.supervisor?.name ?? null },
  );
  return (
    <div className="space-y-5">
      {route ? <AppraisalRouteBar steps={route} /> : null}
      {detail.stage === "RATING" && !rating && !showTable ? (
        <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground" data-testid="appraisal-blind-note">
          Ratings are blind: they are shown side by side once both the employee and the supervisor have submitted.
        </p>
      ) : null}
      {rating ? <RatingForm detail={detail} side={rating} /> : null}
      {/* On a Workflow Studio route one stage is open to the viewer at a time. */}
      {(governed ? part === "FINALS" : a.includes("FINALISE")) ? <FinaliseForm key={governed?.act?.taskId} detail={detail} /> : null}
      {(governed ? part === "RESPOND" : a.includes("ACCEPT")) ? <ReviewForms detail={detail} /> : null}
      {(governed ? part === "ANSWER" : a.includes("ANSWER_QUERY")) ? <AnswerQueryForm detail={detail} /> : null}
      {(governed ? part === "SIGN_EMPLOYEE" : a.includes("EMPLOYEE_SIGN")) ? <SignForm detail={detail} side="employee" /> : null}
      {(governed ? part === "SIGN_SUPERVISOR" : a.includes("SUPERVISOR_SIGN")) ? <SignForm detail={detail} side="supervisor" /> : null}
      {part === "PLAN" ? <PlanForm detail={detail} /> : null}
      {part === "STAGE" ? <StageForm key={governed?.act?.taskId} detail={detail} /> : null}
      {governed ? <><SendBack key={`back-${governed.act?.taskId}`} detail={detail} /><Appeals detail={detail} /></> : null}
      {a.includes("HR_APPROVE") ? <DecisionForm detail={detail} who="hr" /> : null}
      {a.includes("GM_APPROVE") ? <DecisionForm detail={detail} who="gm" /> : null}
      {showTable ? (
        <Panel title="Ratings" testId="appraisal-ratings">
          <ComparisonTable detail={detail} />
          {detail.overall ? (
            <div className="flex items-center gap-3 rounded-lg bg-muted/40 p-3 text-sm">
              <span className="text-muted-foreground">Overall (weighted)</span>
              <AppraisalBandBadge overall={detail.overall} />
            </div>
          ) : null}
        </Panel>
      ) : null}
      <Reviews detail={detail} />
      <Record detail={detail} />
      <FollowUps detail={detail} />
      <Revisions detail={detail} />
      <HrTools detail={detail} />
      <p className="text-xs text-muted-foreground">
        {governed ? "Confidential: only the employee, the officers in its workflow and HR can see this appraisal." : "Confidential: only the employee, their supervisor, HR and the General Manager can see this appraisal."}
      </p>
    </div>
  );
}
