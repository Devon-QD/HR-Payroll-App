"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_QUESTIONS, MODE_HELP, MODE_LABEL, parseMode, POLICY_MODES, type PolicyMode, type QuizQuestion } from "@/src/modules/signoff/lib/policy-modes";

const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
const BLANK: QuizQuestion = { text: "", options: ["", ""], answer: 0 };

/** What this version asks of people, with its questions when it has them. */
export function PolicyRulesFields({ current }: { current?: { mode: PolicyMode; quiz: QuizQuestion[]; passMark: number | null; verifyBy: string | null } }) {
  const [mode, setMode] = useState<PolicyMode>(current?.mode ?? "SIGN");
  const [quiz, setQuiz] = useState<QuizQuestion[]>(current?.quiz.length ? current.quiz : [BLANK]);
  const [pass, setPass] = useState<number | null>(current?.passMark ?? null);
  const change = (at: number, next: Partial<QuizQuestion>) => setQuiz(quiz.map((q, i) => (i === at ? { ...q, ...next } : q)));
  const needed = Math.min(pass ?? quiz.length, quiz.length);

  return (
    <>
      <label className="block text-sm font-medium">
        What people are asked to do
        <select name="mode" className={SELECT} value={mode} onChange={(e) => setMode(parseMode(e.target.value))}>
          {POLICY_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
        </select>
        <span className="mt-1 block text-xs font-normal text-muted-foreground">{MODE_HELP[mode]}</span>
      </label>
      {mode === "VERIFY" ? (
        <label className="block text-sm font-medium">
          Who checks
          <select name="verifyBy" className={SELECT} defaultValue={current?.verifyBy ?? "MANAGER"}>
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
      <label className="block text-sm font-medium">
        Applies from <span className="font-normal text-muted-foreground">(optional)</span>
        <Input type="date" name="effectiveOn" className="mt-1.5" />
      </label>
    </>
  );
}
