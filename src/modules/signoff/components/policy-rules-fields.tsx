"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PolicySteps } from "@/src/modules/signoff/components/policy-steps";
import { MAX_QUESTIONS, MODE_HELP, MODE_LABEL, nextStepLine, parseMode, POLICY_MODES, stepsFor, type PolicyMode, type QuizQuestion } from "@/src/modules/signoff/lib/policy-modes";

const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
const BLANK: QuizQuestion = { text: "", options: ["", ""], answer: 0 };

/** What this version asks of people, with its questions when it has them. */
export function PolicyRulesFields({ current }: { current?: { mode: PolicyMode; quiz: QuizQuestion[]; passMark: number | null; verifyBy: string | null } }) {
  const [mode, setMode] = useState<PolicyMode>(current?.mode ?? "SIGN");
  const [quiz, setQuiz] = useState<QuizQuestion[]>(current?.quiz.length ? current.quiz : [BLANK]);
  const [pass, setPass] = useState<number | null>(current?.passMark ?? null);
  const change = (at: number, next: Partial<QuizQuestion>) => setQuiz(quiz.map((q, i) => (i === at ? { ...q, ...next } : q)));
  const needed = Math.min(pass ?? quiz.length, quiz.length);
  const [verifyBy, setVerifyBy] = useState(current?.verifyBy ?? "MANAGER");

  return (
    <>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">What people must do after reading it</legend>
        <div className="grid gap-1.5">
          {POLICY_MODES.map((m) => (
            <label
              key={m}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm transition-colors",
                m === mode ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50",
              )}
            >
              <input type="radio" name="mode" value={m} checked={m === mode} onChange={() => setMode(parseMode(m))} className="mt-0.5 size-4 shrink-0 accent-primary" />
              <span>
                <span className="block font-medium text-heading">{MODE_LABEL[m]}</span>
                <span className="block text-xs text-muted-foreground">{MODE_HELP[m]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {mode === "VERIFY" ? (
        <label className="block text-sm font-medium">
          Who checks
          <select name="verifyBy" className={SELECT} value={verifyBy} onChange={(e) => setVerifyBy(e.target.value)}>
            <option value="MANAGER">Their manager</option>
            <option value="HR">HR</option>
          </select>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">HR can always check, and does when someone has no manager who can sign in.</span>
        </label>
      ) : null}
      {mode === "QUIZ" ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Questions</legend>
          <input type="hidden" name="quiz" value={JSON.stringify(quiz)} />
          <input type="hidden" name="passMark" value={needed} />
          {quiz.map((q, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-border p-3" data-testid="quiz-question">
              <div className="flex items-center gap-2">
                <Input aria-label={`Question ${i + 1}`} placeholder={`Question ${i + 1}`} value={q.text} maxLength={500} onChange={(e) => change(i, { text: e.target.value })} />
                {quiz.length > 1 ? <Button type="button" variant="ghost" size="icon" aria-label={`Remove question ${i + 1}`} onClick={() => setQuiz(quiz.filter((_, j) => j !== i))}><Trash2 /></Button> : null}
              </div>
              {q.options.map((option, o) => (
                <div key={o} className="flex items-center gap-2">
                  <input type="radio" className="size-4 shrink-0 accent-primary" checked={q.answer === o} onChange={() => change(i, { answer: o })} aria-label={`Answer ${o + 1} is right`} />
                  <Input aria-label={`Question ${i + 1}, answer ${o + 1}`} placeholder={`Answer ${o + 1}`} value={option} maxLength={300} onChange={(e) => change(i, { options: q.options.map((x, j) => (j === o ? e.target.value : x)) })} />
                  {q.options.length > 2 ? (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove answer ${o + 1}`} onClick={() => change(i, { options: q.options.filter((_, j) => j !== o), answer: q.answer === o ? 0 : q.answer > o ? q.answer - 1 : q.answer })}><Trash2 /></Button>
                  ) : null}
                </div>
              ))}
              {q.options.length < 6 ? <Button type="button" variant="ghost" size="sm" onClick={() => change(i, { options: [...q.options, ""] })}><Plus />Add an answer</Button> : null}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Mark the right answer to each. People are told their score, never which answers were wrong.</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {quiz.length < MAX_QUESTIONS ? <Button type="button" variant="outline" size="sm" onClick={() => setQuiz([...quiz, BLANK])}><Plus />Add a question</Button> : null}
            <label className="flex items-center gap-2 text-sm">
              Must get right
              <select className="h-9 rounded-lg border border-input bg-card px-2 text-sm" value={needed} onChange={(e) => setPass(Number(e.target.value))}>
                {quiz.map((_, i) => <option key={i} value={i + 1}>{i + 1} of {quiz.length}</option>)}
              </select>
            </label>
          </div>
        </fieldset>
      ) : null}
      <div className="space-y-2 rounded-lg border border-dashed border-border bg-muted/30 p-3" data-testid="policy-steps-preview">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">What staff will see</p>
        <PolicySteps steps={stepsFor(mode, { questions: quiz.length, passMark: needed, verifyBy })} />
        <p className="text-xs text-muted-foreground">
          {mode === "INFO" ? "They are told about it in the app. Nobody is chased." : `They are told in the app: “${nextStepLine(mode)}” Until they finish, it stays on their to-do list.`}
        </p>
      </div>
      <label className="block text-sm font-medium">
        Applies from <span className="font-normal text-muted-foreground">(optional)</span>
        <Input type="date" name="effectiveOn" className="mt-1.5" />
      </label>
    </>
  );
}
