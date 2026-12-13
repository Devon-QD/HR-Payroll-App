"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useChange } from "@/src/modules/governance/components/use-change";
import { saveReview } from "@/src/modules/hr/actions/manage-probation-plan";
import type { ReviewPage } from "@/src/modules/hr/data/get-probation-plan";
import { ADVICE, OBJECTIVE_RESULTS, REVIEW_RESULTS } from "@/src/modules/hr/lib/probation-plan";

const SELECT = "flex h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm";

function Choice({ name, legend, options, value, onChange }: { name: string; legend: string; options: Record<string, string>; value: string; onChange: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {Object.entries(options).map(([code, label]) => <label key={code} className="flex items-center gap-2"><input type="radio" required name={name} value={code} checked={value === code} onChange={() => onChange(code)} />{label}</label>)}
      </div>
    </fieldset>
  );
}

export function ProbationReviewForm({ page }: { page: ReviewPage }) {
  const change = useChange();
  const [form, setForm] = useState({ result: "", comments: "", recommendation: "", reference: "", appraisalId: "" });
  const [marks, setMarks] = useState<Record<string, string>>({});
  const set = (to: Partial<typeof form>) => setForm((was) => ({ ...was, ...to }));
  return (
    <form className="space-y-6 text-sm" onSubmit={(event) => { event.preventDefault(); change.run(() => saveReview({ reviewId: page.review.id, ...form, objectives: page.objectives.map((text) => ({ text, result: marks[text] ?? "" })) })); }}>
      {page.objectives.map((text, i) => <Choice key={text} name={`objective-${i}`} legend={text} options={OBJECTIVE_RESULTS} value={marks[text] ?? ""} onChange={(v) => setMarks((m) => ({ ...m, [text]: v }))} />)}
      <Choice name="result" legend="Overall, how are they doing?" options={REVIEW_RESULTS} value={form.result} onChange={(result) => set({ result })} />
      <label className="block space-y-1"><span className="block font-medium">{form.result && form.result !== "ON_TRACK" ? "What has to improve" : "Comments (if any)"}</span><Textarea name="comments" rows={4} maxLength={4000} required={Boolean(form.result) && form.result !== "ON_TRACK"} value={form.comments} onChange={(e) => set({ comments: e.target.value })} /></label>
      {page.review.needsAppraisal || page.appraisals.length ? (
        <label className="block space-y-1"><span className="block font-medium">Appraisal {page.review.needsAppraisal ? "" : "(if any)"}</span>
          <select name="appraisal" className={SELECT} required={page.review.needsAppraisal} value={form.appraisalId} onChange={(e) => set({ appraisalId: e.target.value })}>
            <option value="">{page.appraisals.length ? "None chosen" : "They have no appraisal yet"}</option>
            {page.appraisals.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
          {page.review.needsAppraisal && !page.appraisals.length ? <span className="block text-muted-foreground">This review needs one. Ask HR to start it under Appraisals.</span> : null}
        </label>
      ) : null}
      <label className="block space-y-1"><span className="block font-medium">Your advice to HR (if any)</span>
        <select name="recommendation" className={SELECT} value={form.recommendation} onChange={(e) => set({ recommendation: e.target.value })}>
          <option value="">No advice yet</option>
          {Object.entries(ADVICE).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </label>
      <label className="block space-y-1"><span className="block font-medium">Letter or document reference (if any)</span><Input name="reference" className="max-w-md" maxLength={200} value={form.reference} onChange={(e) => set({ reference: e.target.value })} /></label>
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      <Button type="submit" disabled={change.pending}>{change.pending ? "Saving…" : "Save review"}</Button>
      <p className="text-muted-foreground">HR reads this and records the decision. The employee does not see it here.</p>
    </form>
  );
}
