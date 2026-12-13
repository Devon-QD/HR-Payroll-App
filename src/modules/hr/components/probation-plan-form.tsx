"use client";

import { useState } from "react";
import { ListChecks, Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { formatDisplayDate } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { reopenProbationReview, savePlan } from "@/src/modules/hr/actions/manage-probation-plan";
import { ReviewRecord } from "@/src/modules/hr/components/probation-review-summary";
import type { PlanPage } from "@/src/modules/hr/data/get-probation-plan";

const SELECT = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";
/** Rows need a steady key while they are typed in. */
let next = 0;
const row = <T,>(value: T) => ({ key: `r${(next += 1)}`, value });

function PlanForm({ page, close }: { page: PlanPage; close: (() => void) | null }) {
  const change = useChange();
  const { plan } = page;
  const [form, setForm] = useState({ startsOn: plan?.startsOn ?? page.startDate, reviewerUserId: plan?.reviewerUserId ?? page.suggested.reviewerUserId, secondPerson: plan?.secondPerson ?? true, notes: plan?.notes ?? "" });
  const [objectives, setObjectives] = useState(() => (plan?.objectives.length ? plan.objectives : [""]).map(row));
  const [reviews, setReviews] = useState(() => (plan ? plan.reviews.filter((r) => !r.done).map((r) => ({ id: r.id as string | null, label: r.label, dueOn: r.dueOn, needsAppraisal: r.needsAppraisal })) : page.suggested.reviews).map(row));
  const gone = plan && !page.people.some((p) => p.userId === plan.reviewerUserId);
  const setReview = (key: string, to: Partial<(typeof reviews)[number]["value"]>) => setReviews((all) => all.map((r) => (r.key === key ? { ...r, value: { ...r.value, ...to } } : r)));
  return (
    <form className="space-y-6 text-sm" onSubmit={(event) => { event.preventDefault(); change.run(() => savePlan({ contractId: page.contractId, seen: plan?.seen ?? null, ...form, objectives: objectives.map((o) => o.value), reviews: reviews.map((r) => r.value) }), () => close?.()); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1"><span className="block font-medium">Who does the reviews</span>
          <select name="reviewer" required className={SELECT} value={form.reviewerUserId} onChange={(e) => setForm({ ...form, reviewerUserId: e.target.value })}>
            <option value="">Select someone</option>
            {gone ? <option value={plan.reviewerUserId} disabled>{plan.reviewer} (no longer available)</option> : null}
            {page.people.map((p) => <option key={p.userId} value={p.userId}>{p.name}{p.position ? `, ${p.position}` : ""}</option>)}
          </select>
        </label>
        <label className="space-y-1"><span className="block font-medium">Probation began on</span><Input name="startsOn" type="date" required min={page.startDate} max={page.endsOn} value={form.startsOn} onChange={(e) => setForm({ ...form, startsOn: e.target.value })} /></label>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">What they are asked to achieve</legend>
        {objectives.map((o, i) => (
          <div key={o.key} className="flex gap-2">
            <Input aria-label={`Objective ${i + 1}`} maxLength={300} value={o.value} onChange={(e) => setObjectives((all) => all.map((x) => (x.key === o.key ? { ...x, value: e.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove objective ${i + 1}`} onClick={() => setObjectives((all) => all.filter((x) => x.key !== o.key))}><X /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setObjectives((all) => [...all, row("")])}><Plus />Add an objective</Button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">Reviews still to do</legend>
        {reviews.map((r, i) => (
          <div key={r.key} className="grid items-center gap-2 sm:grid-cols-[1fr_10rem_auto_auto]">
            <Input aria-label={`Name of review ${i + 1}`} required maxLength={120} value={r.value.label} onChange={(e) => setReview(r.key, { label: e.target.value })} />
            <Input aria-label={`Day of review ${i + 1}`} type="date" required min={form.startsOn} max={page.endsOn} value={r.value.dueOn} onChange={(e) => setReview(r.key, { dueOn: e.target.value })} />
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={r.value.needsAppraisal} onChange={(e) => setReview(r.key, { needsAppraisal: e.target.checked })} />Needs an appraisal</label>
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove review ${i + 1}`} onClick={() => setReviews((all) => all.filter((x) => x.key !== r.key))}><X /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setReviews((all) => [...all, row({ id: null, label: "Review", dueOn: "", needsAppraisal: false })])}><Plus />Add a review</Button>
      </fieldset>
      <label className="block space-y-1"><span className="block font-medium">Notes for the reviewer (if any)</span><Textarea rows={2} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4" checked={form.secondPerson} onChange={(e) => setForm({ ...form, secondPerson: e.target.checked })} /><span>Someone other than the reviewer has to record the decision</span></label>
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : plan ? "Save plan" : "Make the plan"}</Button>
        {close ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={close}>Cancel</Button> : null}
      </div>
    </form>
  );
}

function Reopen({ reviewId }: { reviewId: string }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button type="button" size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setOpen(true)}>Send it back to be done again</Button>;
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); change.run(() => reopenProbationReview({ reviewId, reason }), () => setOpen(false)); }}>
      <label className="space-y-1"><span className="block">Why?</span><Input required minLength={5} className="w-72 max-w-full" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <Button type="submit" size="sm" disabled={change.pending}>Send back</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); change.clear(); }}>Cancel</Button>
      {change.error ? <p role="alert" className="w-full text-destructive">{change.error}</p> : null}
    </form>
  );
}

export function ProbationPlanCard({ page }: { page: PlanPage }) {
  const [editing, setEditing] = useState(false);
  const { plan } = page;
  const ended = !page.live;
  if (!plan || editing) {
    return (
      <CalmCard icon={ListChecks} title={plan ? "Change the plan" : "Plan this probation"}>
        {ended ? <p className="text-sm text-muted-foreground">This probation has been decided or the contract has closed, so there is nothing to plan.</p> : (
          <div className="space-y-4">
            {plan ? null : <p className="text-sm text-muted-foreground">Optional. The dates below are only suggestions. Without a plan, HR is reminded of the last day as before.</p>}
            <PlanForm page={page} close={plan ? () => setEditing(false) : null} />
          </div>
        )}
      </CalmCard>
    );
  }
  return (
    <CalmCard icon={ListChecks} title="Plan">
      <div className="space-y-4">
        <DetailList>
          <DetailItem label="Reviewer" value={plan.reviewer} />
          <DetailItem label="Probation" value={`${formatDisplayDate(plan.startsOn)} to ${formatDisplayDate(page.endsOn)}`} />
          <DetailItem label="Decision" value={plan.secondPerson ? "By someone other than the reviewer" : "By anyone in HR"} />
          {plan.notes ? <DetailItem label="Notes" value={plan.notes} /> : null}
        </DetailList>
        {plan.objectives.length ? <div className="text-sm"><p className="font-medium">What they are asked to achieve</p><ul className="mt-1 list-disc pl-5 text-muted-foreground">{plan.objectives.map((o) => <li key={o}>{o}</li>)}</ul></div> : null}
        <ul className="divide-y divide-border border-t border-border">
          {plan.reviews.map((r) => <ReviewRecord key={r.id} review={r}>{r.done && page.live ? <Reopen reviewId={r.id} /> : null}</ReviewRecord>)}
        </ul>
        <WhoDidWhat steps={[{ action: "Planned", name: plan.made.by, at: plan.made.at }]} />
        {page.live ? <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>Change the plan</Button> : null}
      </div>
    </CalmCard>
  );
}
