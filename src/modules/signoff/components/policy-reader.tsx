"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleHelp, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { useChange } from "@/src/modules/governance/components/use-change";
import { signPolicy } from "@/src/modules/signoff/actions/manage-policies";
import { askQuestion, askPersonForPolicies, decideAcknowledgement, replyToQuestion, takeBackQuestion } from "@/src/modules/signoff/actions/policy-people";
import type { PolicyCheckView, PolicyQuestionView } from "@/src/modules/signoff/data/get-sign-off";
import type { PolicyMode, QuizForReader } from "@/src/modules/signoff/lib/policy-modes";

const BUTTON: Partial<Record<PolicyMode, string>> = { READ: "I have read it", CONFIRM: "Confirm", QUIZ: "Send my answers" };

/** Everything except a typed signature: say it is read, confirm, acknowledge, answer. Sits below the document. */
export function AcknowledgeForm({ policyId, version, mode, statement, quiz, passMark }: { policyId: string; version: number; mode: PolicyMode; statement: string; quiz: QuizForReader; passMark: number | null }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [run, pending] = useToastFormAction(signPolicy, { status: "idle" as const, message: "" } as Awaited<ReturnType<typeof signPolicy>>, () => router.refresh());
  const oneClick = mode === "READ";
  return (
    <form onSubmit={run} className="space-y-4 rounded-lg border border-border p-4" data-testid="acknowledge-form">
      <input type="hidden" name="id" value={policyId} />
      <input type="hidden" name="version" value={version} />
      {quiz.map((q, i) => (
        <fieldset key={i} className="space-y-1.5">
          <legend className="text-sm font-medium">{i + 1}. {q.text}</legend>
          {q.options.map((option, o) => (
            <label key={o} className="flex items-start gap-2 text-sm"><input type="radio" name={`answer_${i}`} value={o} required className="mt-0.5 size-4 accent-primary" />{option}</label>
          ))}
        </fieldset>
      ))}
      {quiz.length ? <p className="text-xs text-muted-foreground">You need {passMark ?? quiz.length} of {quiz.length} right. You can try again.</p> : null}
      {oneClick ? <><input type="hidden" name="agree" value="on" /><p className="text-sm">{statement}</p></> : (
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" name="agree" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" data-testid="acknowledge-agree" />
          <span>{statement}</span>
        </label>
      )}
      <Button type="submit" disabled={pending || (!oneClick && !agreed)} data-testid="acknowledge-submit"><ShieldCheck />{pending ? "Saving…" : (BUTTON[mode] ?? "Acknowledge")}</Button>
    </form>
  );
}

/** Ask what something means instead of agreeing to it. */
export function AskQuestion({ policyId, contactName }: { policyId: string; contactName: string | null }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (!open) return <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="ask-question"><CircleHelp />Something is not clear</Button>;
  return (
    <div className="w-full space-y-2 rounded-lg border border-border p-3">
      <label className="block text-sm font-medium">What would you like explained?<Textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="mt-1.5" /></label>
      <p className="text-xs text-muted-foreground">Goes to {contactName ?? "HR"}. You finish the policy after you have the answer.</p>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={change.pending || text.trim().length < 3} onClick={() => change.run(() => askQuestion(policyId, text), () => { setOpen(false); setText(""); })}>Send question</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
    </div>
  );
}

function Question({ q }: { q: PolicyQuestionView }) {
  const change = useChange();
  const [text, setText] = useState("");
  return (
    <li className="space-y-2 px-3 py-3 text-sm" data-testid="policy-question">
      <p className="text-xs text-muted-foreground">{q.mine ? "You" : q.name} · version {q.version} · {formatDisplayDate(q.at)}</p>
      <p className="whitespace-pre-wrap">{q.text}</p>
      {q.answer ? <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-2.5"><span className="block text-xs text-muted-foreground">{q.answeredBy ?? "Answer"}</span>{q.answer}</p> : null}
      {q.canAnswer ? (
        <div className="space-y-2">
          <Textarea aria-label={`Answer ${q.name}`} rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="button" size="sm" disabled={change.pending || text.trim().length < 2} onClick={() => change.run(() => replyToQuestion(q.id, text))}>Send answer</Button>
        </div>
      ) : q.status === "OPEN" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">Waiting for an answer</Badge>
          {q.mine ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => takeBackQuestion(q.id))}>I no longer need an answer</Button> : null}
        </div>
      ) : null}
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
    </li>
  );
}

export function QuestionList({ questions }: { questions: PolicyQuestionView[] }) {
  return <ul className="divide-y divide-border rounded-lg border border-border">{questions.map((q) => <Question key={q.id} q={q} />)}</ul>;
}

function Check({ check }: { check: PolicyCheckView }) {
  const change = useChange();
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  return (
    <li className="space-y-2 px-3 py-3 text-sm" data-testid="policy-check">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="font-medium text-heading">{check.name}</p><p className="text-xs text-muted-foreground">Acknowledged version {check.version} on {formatDisplayDate(check.at)}</p></div>
        {returning ? null : (
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setReturning(true)}>Send back</Button>
            <Button type="button" size="sm" disabled={change.pending} onClick={() => change.run(() => decideAcknowledgement(check.signatureId, true, ""))}>Confirm</Button>
          </div>
        )}
      </div>
      {returning ? (
        <div className="space-y-2">
          <Textarea aria-label="Why it is sent back" placeholder="What should they look at again?" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={change.pending || note.trim().length < 3} onClick={() => change.run(() => decideAcknowledgement(check.signatureId, false, note))}>Send back</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setReturning(false)}>Cancel</Button>
          </div>
        </div>
      ) : null}
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
    </li>
  );
}

export function CheckList({ checks }: { checks: PolicyCheckView[] }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">Confirm once you are satisfied they know what it asks of them.</p>
      <ul className="divide-y divide-border rounded-lg border border-border">{checks.map((c) => <Check key={c.signatureId} check={c} />)}</ul>
    </div>
  );
}

/** On an employee's page: ask this one person for chosen policies. */
export function AskPersonForPolicies({ employeeId, policies, today }: { employeeId: string; policies: { id: string; title: string }[]; today: string }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [due, setDue] = useState("");
  if (policies.length === 0) return null;
  if (!open) return <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Ask for another policy</Button>;
  return (
    <div className="space-y-3">
      <div className="grid gap-1.5 sm:grid-cols-2">
        {policies.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={ids.includes(p.id)} onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((i) => i !== p.id))} />{p.title}</label>)}
      </div>
      <label className="block max-w-52 text-sm">Finish by (optional)<input type="date" min={today} value={due} onChange={(e) => setDue(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-input bg-card px-3 text-sm" /></label>
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={change.pending || ids.length === 0} onClick={() => change.run(() => askPersonForPolicies(employeeId, ids, due), () => { setOpen(false); setIds([]); })}>Ask them</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
    </div>
  );
}
