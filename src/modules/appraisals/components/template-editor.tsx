"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/src/components/ui/field";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import { saveAppraisalTemplate, type AppraisalFormState } from "@/src/modules/appraisals/actions/appraisal-actions";
import {
  emptyQuestion,
  emptySection,
  MAX_QUESTIONS_PER_SECTION,
  MAX_SECTIONS,
  sectionPercents,
  templateQuestionCount,
  type TemplateInput,
  type TemplateQuestionInput,
  type TemplateSectionInput,
} from "@/src/modules/appraisals/lib/appraisal-template";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const idle: AppraisalFormState = { status: "idle", message: "" };

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item!);
  return copy;
}

export function TemplateEditor({ templateId, initial, initialStatus, usedByRounds }: { templateId: string | null; initial: TemplateInput; initialStatus: string; usedByRounds: number }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveAppraisalTemplate, idle);
  const [t, setT] = useState<TemplateInput>(initial);
  const [status, setStatus] = useState(initialStatus || "DRAFT");
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement, state.status === "success" ? state : null);
  const errors = state.fieldErrors ?? {};
  const percents = sectionPercents(t.sections);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      if (!templateId && state.id) router.push(`/appraisals/templates/${state.id}`);
      else router.refresh();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router, templateId]);

  const setSection = (i: number, patch: Partial<TemplateSectionInput>) => setT((v) => ({ ...v, sections: v.sections.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));
  const setQuestion = (i: number, j: number, patch: Partial<TemplateQuestionInput>) =>
    setSection(i, { questions: t.sections[i]!.questions.map((q, k) => (k === j ? { ...q, ...patch } : q)) });

  return (
    <form ref={setFormElement} onSubmit={onSubmit} className="space-y-6" data-testid="appraisal-template-form">
      {unsavedDialog}
      {templateId ? <input type="hidden" name="templateId" value={templateId} /> : null}
      <input type="hidden" name="status" value={status} />
      <input type="hidden" name="template" value={JSON.stringify(t)} />

      {usedByRounds > 0 ? (
        <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
          {usedByRounds} round{usedByRounds === 1 ? " uses" : "s use"} this template. Changes apply to new rounds only; appraisals already sent keep the questions they were sent with.
        </p>
      ) : null}

      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <label className="block text-sm font-medium">
          Template name
          <Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} maxLength={160} className="mt-1 max-w-lg" data-testid="template-name" aria-invalid={errors.name ? true : undefined} />
          {errors.name ? <FieldError>{errors.name}</FieldError> : null}
        </label>
        <label className="block text-sm font-medium">
          Description (optional)
          <Textarea value={t.description} onChange={(e) => setT({ ...t, description: e.target.value })} rows={2} maxLength={2000} className="mt-1" />
        </label>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={t.requireCommentAtExtremes} onChange={(e) => setT({ ...t, requireCommentAtExtremes: e.target.checked })} />
            A rating of 1 or 5 needs a comment
          </label>
          <label className="flex items-center gap-2 text-sm">
            Days to appeal
            <Input type="number" min={1} max={365} inputMode="numeric" className="h-9 w-24" placeholder="None" value={t.appealDays ?? ""} onChange={(e) => setT({ ...t, appealDays: e.target.value === "" ? null : Number(e.target.value) })} aria-invalid={errors.appealDays ? true : undefined} aria-describedby="appeal-days-hint" data-testid="template-appeal-days" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border border-input bg-card px-2 text-sm" data-testid="template-status">
              <option value="DRAFT">Draft</option>
              <option value="ACTIVE">Active (can be used for rounds)</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </label>
        </div>
        <p id="appeal-days-hint" className="text-xs text-muted-foreground">After an appraisal finishes, the employee has this long to appeal. Empty means no appeals. Appeals also need their own workflow in Workflow Studio.</p>
        {errors.appealDays ? <FieldError>{errors.appealDays}</FieldError> : null}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="text-[0.9375rem] font-semibold text-heading">What each rating means</h2>
        <div className="space-y-2">
          {t.ratingLabels.map((l, i) => (
            <div key={l.value} className="grid gap-2 sm:grid-cols-[2rem_minmax(0,14rem)_minmax(0,1fr)] sm:items-center">
              <span className="text-lg font-semibold tabular-nums">{l.value}</span>
              <Input
                value={l.label}
                aria-label={`Name of rating ${l.value}`}
                maxLength={60}
                onChange={(e) => setT({ ...t, ratingLabels: t.ratingLabels.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })}
                aria-invalid={errors[`label${l.value}`] ? true : undefined}
              />
              <Input
                value={l.description}
                aria-label={`Description of rating ${l.value}`}
                maxLength={300}
                onChange={(e) => setT({ ...t, ratingLabels: t.ratingLabels.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)) })}
              />
            </div>
          ))}
        </div>
      </section>

      {t.sections.map((s, i) => (
        <section key={i} className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5" data-testid="template-section">
          <div className="flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1 text-sm font-medium">
              Section {i + 1}
              <Input value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} maxLength={160} className="mt-1" placeholder="e.g. Quality of work" aria-invalid={errors[`s${i}.title`] ? true : undefined} />
            </label>
            <label className="w-28 text-sm font-medium">
              Weight
              <Input type="number" min={0} max={100} step="0.5" value={Number.isFinite(s.weight) ? s.weight : ""} onChange={(e) => setSection(i, { weight: e.target.value === "" ? Number.NaN : Number(e.target.value) })} className="mt-1" />
            </label>
            <span className="pb-2 text-sm tabular-nums text-muted-foreground">{percents[i]}% of overall</span>
            <div className="flex gap-1 pb-1">
              <Button type="button" variant="ghost" size="icon" aria-label="Move section up" onClick={() => setT({ ...t, sections: move(t.sections, i, i - 1) })}>
                <ArrowUp />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Move section down" onClick={() => setT({ ...t, sections: move(t.sections, i, i + 1) })}>
                <ArrowDown />
              </Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove section" onClick={() => setT({ ...t, sections: t.sections.filter((_, k) => k !== i) })}>
                <Trash2 />
              </Button>
            </div>
          </div>
          {errors[`s${i}.title`] || errors[`s${i}.weight`] ? <FieldError>{errors[`s${i}.title`] ?? errors[`s${i}.weight`]}</FieldError> : null}
          <ol className="space-y-2">
            {s.questions.map((q, j) => (
              <li key={j} className="space-y-2 rounded-lg border border-border/70 p-3">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="pt-2 text-sm tabular-nums text-muted-foreground">{j + 1}.</span>
                  <Textarea value={q.prompt} onChange={(e) => setQuestion(i, j, { prompt: e.target.value })} rows={1} maxLength={1000} className="min-w-0 flex-1" placeholder="Question" aria-label={`Section ${i + 1} question ${j + 1}`} aria-invalid={errors[`s${i}.q${j}.prompt`] ? true : undefined} />
                  <Input type="number" min={0} max={100} step="0.5" value={Number.isFinite(q.weight) ? q.weight : ""} onChange={(e) => setQuestion(i, j, { weight: e.target.value === "" ? Number.NaN : Number(e.target.value) })} className="w-20" aria-label="Question weight" title="Weight within the section" />
                  <Button type="button" variant="ghost" size="icon" aria-label="Move question up" onClick={() => setSection(i, { questions: move(s.questions, j, j - 1) })}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove question" onClick={() => setSection(i, { questions: s.questions.filter((_, k) => k !== j) })}>
                    <Trash2 />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-3 pl-6">
                  <Input value={q.guidance} onChange={(e) => setQuestion(i, j, { guidance: e.target.value })} maxLength={1000} placeholder="Guidance for raters (optional)" className="min-w-0 flex-1" aria-label="Guidance" />
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={q.allowComment} onChange={(e) => setQuestion(i, j, { allowComment: e.target.checked })} />
                    Comment box
                  </label>
                </div>
                {errors[`s${i}.q${j}.prompt`] || errors[`s${i}.q${j}.weight`] ? <FieldError>{errors[`s${i}.q${j}.prompt`] ?? errors[`s${i}.q${j}.weight`]}</FieldError> : null}
              </li>
            ))}
          </ol>
          {s.questions.length < MAX_QUESTIONS_PER_SECTION ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setSection(i, { questions: [...s.questions, emptyQuestion()] })}>
              <Plus />
              Add question
            </Button>
          ) : null}
        </section>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {t.sections.length < MAX_SECTIONS ? (
          <Button type="button" variant="outline" onClick={() => setT({ ...t, sections: [...t.sections, emptySection()] })}>
            <Plus />
            Add section
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {t.sections.length} sections · {templateQuestionCount(t)} questions
          </span>
          {templateId ? <RemoveRecordButton kind="appraisalTemplate" id={templateId} name={t.name} size="default" /> : null}
          <Button type="submit" disabled={pending} data-testid="template-save">
            <Save />
            {pending ? "Saving…" : "Save template"}
          </Button>
        </div>
      </div>
      {state.status === "error" ? <FieldError>{state.message}</FieldError> : null}
    </form>
  );
}
