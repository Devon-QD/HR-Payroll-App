import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { formatDisplayDate } from "@/src/lib/format";
import type { PlanView, ReviewView } from "@/src/modules/hr/data/get-probation-plan";
import { ADVICE, OBJECTIVE_RESULTS, REVIEW_RESULTS } from "@/src/modules/hr/lib/probation-plan";

/** One review: waiting, or what was said and by whom. */
export function ReviewRecord({ review, children }: { review: ReviewView; children?: React.ReactNode }) {
  const { done } = review;
  return (
    <li className="space-y-1.5 py-3 text-sm" data-testid="probation-review">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {review.label}
        <Badge variant={done ? (done.result === "ON_TRACK" ? "success" : "warning") : review.overdue ? "warning" : "outline"}>{done ? REVIEW_RESULTS[done.result] : review.overdue ? "Overdue" : "Not done yet"}</Badge>
        <span className="font-normal text-muted-foreground">due {formatDisplayDate(review.dueOn)}{review.needsAppraisal && !done ? ", with an appraisal" : ""}</span>
      </p>
      {done ? (
        <>
          {done.objectives.length ? <ul className="space-y-0.5 text-muted-foreground">{done.objectives.map((o) => <li key={o.text}>{o.text}: <span className="text-foreground">{OBJECTIVE_RESULTS[o.result]}</span></li>)}</ul> : null}
          {done.comments ? <p className="whitespace-pre-line">{done.comments}</p> : null}
          {done.advice || done.reference || done.appraisal ? <p className="text-muted-foreground">{[done.advice ? `Advice: ${ADVICE[done.advice].toLowerCase()}` : null, done.appraisal ? `Appraisal: ${done.appraisal.title}` : null, done.reference ? `Reference: ${done.reference}` : null].filter(Boolean).join(" · ")}</p> : null}
          <WhoDidWhat steps={[{ action: "Reviewed", name: done.by, at: done.at }]} />
        </>
      ) : null}
      {children}
    </li>
  );
}

/** Above the decision: what the planned reviews found. */
export function ProbationReviewSummary({ plan, editHref }: { plan: PlanView; editHref: string }) {
  const left = plan.reviews.filter((r) => !r.done).length;
  return (
    <section className="space-y-1" data-testid="probation-review-summary">
      <h2 className="text-[0.9375rem] font-semibold text-heading">Reviews</h2>
      <p className="text-sm text-muted-foreground">
        {left ? `${left} of ${plan.reviews.length} not done yet. You can still decide; confirming asks for the reason.` : "All planned reviews are done."}
        {plan.secondPerson ? " The person who reviewed can't record the decision." : ""} <Link href={editHref} className="font-medium text-foreground underline underline-offset-4">Open the plan</Link>
      </p>
      <ul className="divide-y divide-border">{plan.reviews.map((r) => <ReviewRecord key={r.id} review={r} />)}</ul>
    </section>
  );
}
