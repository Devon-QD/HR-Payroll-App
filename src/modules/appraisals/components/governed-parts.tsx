"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, Check, CheckCircle2, History, MessageSquareWarning, RotateCcw, Scale, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/src/components/ui/field";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import type { AppraisalFormState } from "@/src/modules/appraisals/actions/appraisal-actions";
import { appealAppraisal, finishFollowUp, withdrawAppraisalAppeal, workOnAppraisal } from "@/src/modules/appraisals/actions/governed-actions";
import type { AppraisalDetail, GovernedView } from "@/src/modules/appraisals/data/get-appraisals";
import { APPEAL_LABEL, REVISION_LABEL, type AppealStatus } from "@/src/modules/appraisals/lib/appraisal-governed";
import { formatScore } from "@/src/modules/appraisals/lib/appraisal-scoring";
import { ACTION_LABEL, type StageAction } from "@/src/modules/governance/lib/model";

const idle: AppraisalFormState = { status: "idle", message: "" };
type Act = NonNullable<GovernedView["act"]>;

function useWork(action: typeof workOnAppraisal) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(async (previous: AppraisalFormState, form: FormData) => {
    const result = await action(previous, form);
    // The form can go away with the refreshed page, so the message is shown here.
    if (result.status === "success") toast.success(result.message);
    else toast.error(result.message);
    return result;
  }, idle);
  useEffect(() => { if (state.status === "success") router.refresh(); }, [state, router]);
  return { state, onSubmit, pending };
}

function Card({ title, icon: Icon, tone, testId, children }: { title: string; icon: typeof Check; tone?: "attention"; testId?: string; children: React.ReactNode }) {
  return (
    <section className={`space-y-4 rounded-xl border bg-card p-4 sm:p-5 ${tone ? "border-primary/40 ring-1 ring-primary/15" : "border-border"}`} data-testid={testId}>
      <div className="flex items-center gap-2"><Icon className="size-4 text-muted-foreground" aria-hidden /><h2 className="text-[0.9375rem] font-semibold text-heading">{title}</h2></div>
      {children}
    </section>
  );
}

function Words({ name, label, hint, error, value, rows = 3, testId }: { name: string; label: string; hint?: string; error?: string; value?: string; rows?: number; testId?: string }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <Textarea name={name} rows={rows} maxLength={4000} defaultValue={value} className="mt-1" data-testid={testId} aria-invalid={error ? true : undefined} />
      {hint ? <span className="mt-1 block text-xs font-normal text-muted-foreground">{hint}</span> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </label>
  );
}

/** Who reads the note on a stage. */
const noteHint = (act: Act) => [act.needsNote ? "Needed to finish this stage." : null, act.privateNotes ? "Only the officers and HR read it." : act.own ? null : "The employee can read it."].filter(Boolean).join(" ");

/** Fields every governed stage form carries. */
export function StageFields({ detail }: { detail: AppraisalDetail }) {
  const act = detail.governed?.act;
  if (!act) return null;
  return (
    <>
      <input type="hidden" name="taskId" value={act.taskId} />
      {act.onBehalfOfName ? <p className="rounded-lg border border-info/40 bg-info-bg p-3 text-sm">You are doing this for {act.onBehalfOfName}{act.authorityReference ? ` under ${act.authorityReference}` : ""}. Your own name goes on the record.</p> : null}
    </>
  );
}

/** A note for the record, where the stage asks for one or it is the only place to write. */
export function StageNote({ detail, always = false }: { detail: AppraisalDetail; always?: boolean }) {
  const act = detail.governed?.act;
  if (!act || (!always && !act.needsNote)) return null;
  return <Words name="note" label="Note" hint={noteHint(act)} testId="appraisal-stage-note" />;
}

/** Back to an earlier stage, with a reason. Everything opened again is kept as an earlier version. */
export function SendBack({ detail }: { detail: AppraisalDetail }) {
  const act = detail.governed?.act;
  const { onSubmit, pending } = useWork(workOnAppraisal);
  const [open, setOpen] = useState(false);
  if (!act?.sendBackTo.length) return null;
  if (!open) return <div><Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="appraisal-send-back"><RotateCcw />Send back</Button></div>;
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="appraisal-send-back-form">
      <input type="hidden" name="appraisalId" value={detail.id} /><input type="hidden" name="taskId" value={act.taskId} /><input type="hidden" name="intent" value="back" />
      <label className="block text-sm font-medium">Send back to<select name="toStageKey" className="mt-1 block h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm">{act.sendBackTo.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select></label>
      <Words name="note" label="Reason" hint={`What is there now is kept as an earlier version. ${act.privateNotes ? "Only the officers and HR read the reason." : ""}`} testId="appraisal-send-back-reason" />
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={pending}>Send back</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
    </form>
  );
}

/** A stage with nothing to fill in: read it, then sign. */
export function StageForm({ detail }: { detail: AppraisalDetail }) {
  const act = detail.governed!.act!;
  const { onSubmit, pending } = useWork(workOnAppraisal);
  return (
    <Card title={act.stageName} icon={ShieldCheck} tone="attention" testId="appraisal-stage-form">
      <form onSubmit={onSubmit} className="space-y-3">
        <input type="hidden" name="appraisalId" value={detail.id} /><StageFields detail={detail} />
        <StageNote detail={detail} always />
        <div className="flex justify-end"><Button type="submit" name="intent" value="submit" disabled={pending} data-testid="appraisal-stage-submit"><CheckCircle2 />{ACTION_LABEL[act.action as StageAction] ?? "Complete"}</Button></div>
      </form>
    </Card>
  );
}

export function PlanForm({ detail }: { detail: AppraisalDetail }) {
  const { state, onSubmit, pending } = useWork(workOnAppraisal);
  const errors = state.fieldErrors ?? {};
  return (
    <Card title={detail.governed!.act!.stageName} icon={CalendarCheck} tone="attention" testId="appraisal-plan-form">
      <form onSubmit={onSubmit} className="space-y-3">
        <input type="hidden" name="appraisalId" value={detail.id} /><StageFields detail={detail} />
        <Words name="developmentPlan" label="Development plan" value={detail.developmentPlan ?? ""} error={errors.developmentPlan} />
        <Words name="nextPeriodGoals" label="Goals for the next period (optional)" value={detail.nextPeriodGoals ?? ""} />
        <fieldset className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]"><legend className="mb-1 text-sm font-medium">Follow-up (optional)</legend>
          <Input name="followUpTitle" maxLength={200} placeholder="What to look at again" aria-label="What to look at again" />
          <Input type="date" name="followUpOn" aria-label="Follow-up date" aria-invalid={errors.followUpOn ? true : undefined} />
          {errors.followUpOn ? <FieldError>{errors.followUpOn}</FieldError> : null}
        </fieldset>
        <StageNote detail={detail} />
        <div className="flex justify-end"><Button type="submit" name="intent" value="submit" disabled={pending} data-testid="appraisal-plan-submit"><Check />Save the plan</Button></div>
      </form>
    </Card>
  );
}

/** What the other reviewers wrote. Not shown to the employee. */
export function Reviews({ detail }: { detail: AppraisalDetail }) {
  const list = detail.governed?.reviews ?? [];
  if (!list.length) return null;
  return (
    <Card title="Other reviewers" icon={Users} testId="appraisal-reviews">
      <p className="text-xs text-muted-foreground">The employee does not see this.</p>
      <ul className="divide-y divide-border/70">
        {list.map((r) => (
          <li key={r.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <p className="text-sm font-medium">{r.by ?? "A reviewer"} <span className="font-normal text-muted-foreground">· {r.stage} · {formatDisplayDate(r.at)}</span></p>
            {r.comment ? <p className="whitespace-pre-wrap text-sm">{r.comment}</p> : null}
            <details className="text-sm"><summary className="cursor-pointer rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40">Ratings</summary>
              <ul className="mt-2 space-y-1.5">{detail.criteria.map((c) => <li key={c.id} className="flex justify-between gap-4"><span>{c.prompt}{r.ratings[c.id]?.comment ? <span className="block text-xs text-muted-foreground">{r.ratings[c.id]!.comment}</span> : null}</span><span className="font-medium tabular-nums">{r.ratings[c.id]?.rating ?? "—"}</span></li>)}</ul>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Earlier versions, kept exactly as they were. */
export function Revisions({ detail }: { detail: AppraisalDetail }) {
  const list = detail.governed?.revisions ?? [];
  if (!list.length) return null;
  const one = (v: number | null) => (v == null ? "—" : String(v));
  return (
    <Card title="Earlier versions" icon={History} testId="appraisal-revisions">
      <ul className="space-y-3">
        {list.map((r) => (
          <li key={r.id}>
            <details className="text-sm">
              <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40"><span className="font-medium">Version {r.revision}</span>{r.score != null ? <span className="tabular-nums"> · overall {formatScore(r.score)}</span> : null}<span className="text-muted-foreground"> · {REVISION_LABEL[r.reason] ?? "Kept"} · {formatDisplayDateTime(r.at)}{r.by ? ` · ${r.by}` : ""}</span></summary>
              <div className="mt-2 space-y-2 border-l-2 border-border pl-3">
                {r.note ? <p className="whitespace-pre-wrap">{r.note}</p> : null}
                <div className="overflow-x-auto"><table className="w-full min-w-[28rem] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-medium">Question</th><th className="px-2 text-center font-medium">Employee</th><th className="px-2 text-center font-medium">Supervisor</th><th className="px-2 text-center font-medium">Final</th></tr></thead>
                  <tbody>{r.snapshot.criteria.map((c) => <tr key={c.id} className="border-t border-border/60 align-top"><td className="py-1.5 pr-2">{c.title}{c.supervisorComments ? <span className="block text-xs text-muted-foreground">Supervisor: {c.supervisorComments}</span> : null}{c.employeeComments ? <span className="block text-xs text-muted-foreground">Employee: {c.employeeComments}</span> : null}</td><td className="text-center tabular-nums">{one(c.employeeRating)}</td><td className="text-center tabular-nums">{one(c.supervisorRating)}</td><td className="text-center font-medium tabular-nums">{c.finalRating == null ? "—" : c.finalRating.toFixed(1)}</td></tr>)}</tbody></table></div>
                {r.snapshot.supervisorComments ? <p className="whitespace-pre-wrap"><span className="text-muted-foreground">Overall comments: </span>{r.snapshot.supervisorComments}</p> : null}
                {r.snapshot.response ? <p className="whitespace-pre-wrap"><span className="text-muted-foreground">{r.snapshot.response.accepted ? "The employee accepted it." : "The employee disagreed: "}</span>{r.snapshot.response.reason}{r.snapshot.response.answer ? <span className="block"><span className="text-muted-foreground">Answer: </span>{r.snapshot.response.answer}</span> : null}</p> : null}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function FollowUps({ detail }: { detail: AppraisalDetail }) {
  const list = detail.governed?.followUps ?? [];
  if (!list.length) return null;
  return <Card title="Follow-ups" icon={CalendarCheck} testId="appraisal-follow-ups"><ul className="divide-y divide-border/70">{list.map((f) => <FollowUpRow key={f.id} detail={detail} f={f} />)}</ul></Card>;
}

function FollowUpRow({ detail, f }: { detail: AppraisalDetail; f: GovernedView["followUps"][number] }) {
  const { state, onSubmit, pending } = useWork(finishFollowUp);
  const [open, setOpen] = useState(false);
  return (
    <li className="space-y-2 py-3 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-medium">{f.title}</p><p className="text-xs text-muted-foreground">{f.done ? `Done ${formatDisplayDate(f.done.at)}${f.done.by ? ` by ${f.done.by}` : ""}` : `Due ${formatDisplayDate(f.dueOn)}${f.with ? ` · with ${f.with}` : ""}`}</p>{f.done?.note ? <p className="mt-1 whitespace-pre-wrap">{f.done.note}</p> : null}</div>
        {f.mayFinish && !open ? <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><Check />Mark done</Button> : null}
      </div>
      {f.mayFinish && open ? (
        <form onSubmit={onSubmit} className="space-y-2"><input type="hidden" name="appraisalId" value={detail.id} /><input type="hidden" name="followUpId" value={f.id} />
          <Words name="doneNote" label="What came of it" rows={2} error={state.fieldErrors?.doneNote} />
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={pending}>Mark done</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------- appeals

export function Appeals({ detail }: { detail: AppraisalDetail }) {
  const appeal = detail.governed?.appeal;
  if (!appeal || (!appeal.openUntil && !appeal.list.length)) return null;
  return (
    <Card title="Appeal" icon={Scale} testId="appraisal-appeal" tone={appeal.list.some((a) => a.workflow?.act) ? "attention" : undefined}>
      {appeal.openUntil ? <AppealForm detail={detail} until={appeal.openUntil} /> : null}
      {appeal.list.map((a) => (
        <article key={a.id} className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2"><Badge variant={a.status === "PENDING" ? "info" : "secondary"}>{APPEAL_LABEL[a.status as AppealStatus] ?? a.status}</Badge><span className="text-xs text-muted-foreground">Made {formatDisplayDate(a.at)}{a.decidedAt ? ` · decided ${formatDisplayDate(a.decidedAt)}${a.decidedBy && a.status !== "WITHDRAWN" ? ` by ${a.decidedBy}` : ""}` : ""}</span></div>
          <blockquote className="whitespace-pre-wrap border-l-2 border-border pl-3">{a.reason}</blockquote>
          {a.outcome ? <p className="whitespace-pre-wrap"><span className="text-muted-foreground">Outcome: </span>{a.outcome}</p> : null}
          {a.mayWithdraw ? <WithdrawForm appealId={a.id} /> : null}
          {a.workflow?.act ? <AppealDecision detail={detail} act={a.workflow.act} proposed={a.proposed} /> : null}
        </article>
      ))}
    </Card>
  );
}

function AppealForm({ detail, until }: { detail: AppraisalDetail; until: string }) {
  const { state, onSubmit, pending } = useWork(appealAppraisal);
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">You can appeal until {formatDisplayDate(until)}. Nobody who took part in the appraisal can decide it. An appeal is decided once.</p>
      {open ? (
        <form onSubmit={onSubmit} className="space-y-3"><input type="hidden" name="appraisalId" value={detail.id} />
          <Words name="reason" label="What should be looked at again, and why?" error={state.fieldErrors?.reason} testId="appraisal-appeal-reason" />
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={pending} data-testid="appraisal-appeal-submit">Send appeal</Button><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      ) : <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="appraisal-appeal-open"><MessageSquareWarning />Appeal</Button>}
    </div>
  );
}

function WithdrawForm({ appealId }: { appealId: string }) {
  const { onSubmit, pending } = useWork(withdrawAppraisalAppeal);
  return <form onSubmit={onSubmit}><input type="hidden" name="appealId" value={appealId} /><Button type="submit" size="sm" variant="outline" disabled={pending}>Withdraw the appeal</Button></form>;
}

/** Uphold with new ratings, or keep the ratings. The finished appraisal stays on record either way. */
function AppealDecision({ detail, act, proposed }: { detail: AppraisalDetail; act: NonNullable<NonNullable<GovernedView["appeal"]["list"][number]["workflow"]>["act"]>; proposed: Record<string, number | null> | null }) {
  const { state, onSubmit, pending } = useWork(workOnAppraisal);
  const [finals, setFinals] = useState<Record<string, string>>(() => Object.fromEntries(detail.criteria.map((c) => { const v = proposed?.[c.id] ?? c.finalRating; return [c.id, v == null ? "" : v.toFixed(1)]; })));
  const changed = detail.criteria.some((c) => c.finalRating !== (finals[c.id] === "" ? null : Number(finals[c.id])));
  const deciding = act.action === "APPROVE";
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-lg border border-border p-3" data-testid="appraisal-appeal-decision">
      <input type="hidden" name="appraisalId" value={detail.id} /><input type="hidden" name="taskId" value={act.taskId} />
      <input type="hidden" name="finals" value={JSON.stringify(Object.fromEntries(Object.entries(finals).map(([k, v]) => [k, v === "" ? null : Number(v)])))} />
      <p className="font-medium">{act.stageName}</p>
      <ul className="space-y-2">{detail.criteria.map((c) => <li key={c.id} className="flex items-center justify-between gap-4"><span>{c.prompt}<span className="block text-xs text-muted-foreground">Final rating now {c.finalRating?.toFixed(1) ?? "—"}</span></span><Input type="number" step="0.1" min={1} max={5} inputMode="decimal" className="h-8 w-20 text-center" aria-label={`New rating for ${c.prompt}`} aria-invalid={state.fieldErrors?.[c.id] ? true : undefined} value={finals[c.id] ?? ""} onChange={(e) => setFinals((f) => ({ ...f, [c.id]: e.target.value }))} /></li>)}</ul>
      <Words name="note" label="Reason" hint={act.privateNotes ? "The employee reads it only if you do not uphold the appeal." : "The employee reads it."} testId="appraisal-appeal-note" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" name="intent" value="submit" disabled={pending || (deciding && !changed)} data-testid="appraisal-appeal-uphold"><Check />{deciding ? "Uphold with these ratings" : (ACTION_LABEL[act.action as StageAction] ?? "Complete")}</Button>
        {act.canReject ? <Button type="submit" size="sm" variant="outline" name="intent" value="reject" disabled={pending} data-testid="appraisal-appeal-reject">Keep the ratings</Button> : null}
        {act.canReturn ? <Button type="submit" size="sm" variant="ghost" name="intent" value="return" disabled={pending}>Return to the employee</Button> : null}
      </div>
      {deciding ? <p className="text-xs text-muted-foreground">To uphold it, change at least one rating. The finished appraisal is kept as an earlier version.</p> : null}
    </form>
  );
}
