"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, CircleAlert, CircleCheck, HandCoins, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { FormBottomBar } from "@/src/components/layout/form-bottom-bar";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import { FieldLabel } from "@/src/components/ui/field";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import {
  addLineToFinalPay,
  approveFinalPayAction,
  chooseGratuityForFinalPay,
  chooseLoanForFinalPay,
  finishFinalPayAlreadyPaid,
  removeLineFromFinalPay,
  sendBackFinalPay,
  sendFinalPayForApproval,
  takeBackFinalPay,
  undoFinalPayApprovalAction,
} from "@/src/modules/payroll/actions/manage-final-pay";
import type { FinalPayView } from "@/src/modules/payroll/data/get-final-pay";
import { listWords, LOAN_CHOICE_LABEL, loanChoiceDetail, sentence, type FinalPayLoanChoice, type FinalPayRow, type FinalPayStep } from "@/src/modules/payroll/lib/final-pay";

const money = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const card = "rounded-xl border border-border bg-card p-4 sm:px-5 sm:py-5";
const h2 = "text-base font-semibold text-heading";

/** "Fri 15 Jan 2027". */
function longDay(iso: string): string {
  return `${new Date(`${iso}T00:00:00.000Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${formatDisplayDate(iso)}`;
}

function Steps({ steps }: { steps: FinalPayStep[] }) {
  return (
    <ol aria-label="Steps of this final pay" className="grid gap-1 rounded-xl border border-border bg-card p-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((step, index) => (
        <li key={step.title} data-state={step.state} aria-current={step.state === "now" ? "step" : undefined} className={cn("flex gap-2.5 rounded-lg p-3", step.state === "now" && "bg-primary/8")}>
          <span
            aria-hidden
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full border-2 bg-card text-[0.8125rem] font-semibold",
              step.state === "done" ? "border-success bg-success text-card" : step.state === "now" ? "border-primary text-primary" : "border-border-strong text-muted-foreground",
            )}
          >
            {step.state === "done" ? <Check className="size-4" strokeWidth={2.5} /> : index + 1}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-heading">
              {step.title}
              <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "now" ? " (now)" : " (later)"}</span>
            </span>
            <span className="block text-xs text-muted-foreground">{step.detail}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

type Option = { value: string; title: string; detail: string };

function Choice({ title, about, options, value, disabled, onPick }: { title: string; about: string; options: Option[]; value: string | null; disabled: boolean; onPick: (value: string) => void }) {
  return (
    <div role="group" aria-label={title} className="space-y-2.5">
      <div>
        <h3 className="text-[0.9375rem] font-semibold text-heading">{title}</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">{about}</p>
      </div>
      <div className={cn("grid gap-2.5", options.length === 3 ? "md:grid-cols-3" : "sm:grid-cols-2")}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={disabled}
            onClick={() => onPick(option.value)}
            className={cn(
              "flex min-h-16 flex-col gap-0.5 rounded-lg border px-3.5 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70",
              value === option.value ? "border-primary bg-primary/8 ring-1 ring-primary" : "border-border-strong bg-card hover:bg-muted/50",
            )}
          >
            <span className="text-sm font-semibold text-heading">{option.title}</span>
            <span className="text-[0.8125rem] text-muted-foreground">{option.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** What was agreed when the whole loan is taken. Kept as typed until it is saved. */
function Agreement({ firstName, saved, disabled, onSave }: { firstName: string; saved: string | null; disabled: boolean; onSave: (value: string) => void }) {
  const [value, setValue] = useState(saved ?? "");
  const id = `agreement-${firstName}`;
  const changed = value.trim() !== (saved ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onSave(value);
      }}
      className="space-y-1.5"
    >
      <FieldLabel htmlFor={id}>What was agreed with {firstName}</FieldLabel>
      <div className="flex flex-wrap gap-2">
        <Input id={id} value={value} maxLength={300} onChange={(event) => setValue(event.target.value)} placeholder="For example: signed letter, 5 Jan 2027" className="min-w-0 flex-1 basis-64" />
        {changed || !saved ? <Button type="submit" variant="outline" disabled={disabled || !value.trim()}>Save</Button> : null}
      </div>
    </form>
  );
}

function PayTable({ name, rows, total, amount, onRemove }: { name: string; rows: FinalPayRow[]; total: string; amount: number; onRemove?: (row: FinalPayRow) => (() => void) | null }) {
  return (
    <table className="w-full overflow-hidden rounded-lg border border-separate border-spacing-0 border-border text-sm">
      <thead>
        <tr className="bg-muted/60 text-[0.8125rem] text-muted-foreground">
          <th scope="col" className="px-3.5 py-2 text-left font-semibold">{name}</th>
          <th scope="col" className="px-3.5 py-2 text-right font-semibold">TTD</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const remove = onRemove?.(row);
          return (
            <tr key={row.key}>
              <th scope="row" className="border-t border-border px-3.5 py-2.5 text-left font-normal">
                <span className="flex items-center gap-2">
                  <span className="min-w-0">
                    <span className="block font-semibold text-heading">{row.name}</span>
                    {row.how ? <span className="block text-[0.8125rem] text-muted-foreground">{row.how}</span> : null}
                  </span>
                  {remove ? <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${row.name}`} onClick={remove}><Trash2 /></Button> : null}
                </span>
              </th>
              <td className="border-t border-b-0 border-border px-3.5 py-2.5 text-right align-middle tabular-nums">{row.amount == null ? "–" : money(row.amount)}</td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="bg-muted/60 font-semibold text-heading">
          <th scope="row" className="border-t border-border-strong px-3.5 py-2.5 text-left">{total}</th>
          <td className="border-t border-border-strong px-3.5 py-2.5 text-right tabular-nums">{money(amount)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

function AddLine({ caseId, open, onClose }: { caseId: string; open: boolean; onClose: () => void }) {
  const change = useChange();
  const [kind, setKind] = useState<"EARNING" | "DEDUCTION">("EARNING");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [taxable, setTaxable] = useState(true);
  const close = () => {
    setLabel("");
    setAmount("");
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !change.pending) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add pay or a deduction</DialogTitle>
          <DialogDescription>It goes on the last payslip with everything else, and the approver sees it.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            change.run(() => addLineToFinalPay(caseId, { kind, label, amount, isTaxable: taxable }), close);
          }}
        >
          <div role="group" aria-label="What to add" className="grid grid-cols-2 gap-2">
            {(["EARNING", "DEDUCTION"] as const).map((value) => (
              <Button key={value} type="button" variant={kind === value ? "default" : "outline"} aria-pressed={kind === value} onClick={() => setKind(value)}>
                {value === "EARNING" ? "Pay" : "Deduction"}
              </Button>
            ))}
          </div>
          <div><FieldLabel htmlFor="final-pay-label">What it is for</FieldLabel><Input id="final-pay-label" className="mt-1.5" maxLength={80} value={label} onChange={(event) => setLabel(event.target.value)} /></div>
          <div><FieldLabel htmlFor="final-pay-amount">Amount, TTD</FieldLabel><Input id="final-pay-amount" className="mt-1.5" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
          {kind === "EARNING" ? (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={taxable} onChange={(event) => setTaxable(event.target.checked)} />PAYE is taken on it</label>
          ) : null}
          {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={change.pending} onClick={close}>Cancel</Button>
            <Button type="submit" disabled={change.pending || !label.trim() || !amount.trim()}>{change.pending ? "Adding…" : "Add"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SendBack({ view, open, onClose }: { view: FinalPayView; open: boolean; onClose: () => void }) {
  const change = useChange();
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !change.pending) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send back to payroll</DialogTitle>
          <DialogDescription>{view.sentBy ?? "Payroll"} sees your reason and can change it and send it again.</DialogDescription>
        </DialogHeader>
        <div><FieldLabel htmlFor="final-pay-reason">What should change</FieldLabel><Textarea id="final-pay-reason" className="mt-1.5" rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></div>
        {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={change.pending} onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={change.pending || !reason.trim()} onClick={() => change.run(() => sendBackFinalPay(view.caseId, reason), onClose)}>{change.pending ? "Sending…" : "Send back"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FinalPayWorkspace({ view }: { view: FinalPayView }) {
  const change = useChange();
  const [adding, setAdding] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [verifyHref, setVerifyHref] = useState<string | null>(null);
  const { caseId, firstName, status, gratuity, rows, totals, left } = view;
  const editing = status === "DRAFT" && view.canPrepare && !view.paidOn;
  const alreadyPaid = status !== "PAID" && view.paidOn != null;
  const netLabel = view.paidOn ? "Paid" : left.length > 0 ? "So far" : `To be paid with the ${view.month} pay run`;
  const pick = (work: Parameters<typeof change.run>[0]) => { setVerifyHref(null); change.run(work); };
  const approve = () =>
    pick(async () => {
      const result = await approveFinalPayAction(caseId);
      setVerifyHref(result.verifyHref ?? null);
      return result;
    });
  // Removable: only what was added here by hand.
  const removable = (kind: "EARNING" | "DEDUCTION") => (row: FinalPayRow) => {
    const line = editing ? view.extraLines.find((extra) => extra.kind === kind && extra.label === row.name && extra.amount === row.amount) : undefined;
    return line ? () => pick(() => removeLineFromFinalPay(caseId, line.id)) : null;
  };

  const barNote = change.pending
    ? "Saving…"
    : editing
      ? left.length > 0
        ? `Choose ${listWords(left.map((name) => `the ${name}`))} first.`
        : view.problems.length > 0
          ? "Fix what is listed above first."
          : "Ready. Another payroll person approves it."
      : view.canApprove
        ? view.change ? "A figure changed after this was sent." : `${firstName} sees nothing until it is paid.`
        : status === "APPROVED"
          ? `It goes out with the ${view.month} pay run.`
          : status === "SENT"
            ? `${firstName} sees nothing until it is paid.`
            : null;

  return (
    <RecordShell
      band={
        <RecordBand
          title={`Final pay: ${view.name}`}
          subtitle={[view.about[0], view.lastDay ? `last working day ${longDay(view.lastDay)}` : "no last working day yet", view.about[1]].filter(Boolean).join(" · ")}
          icon={<HandCoins />}
          chips={<RecordBandChip label={view.chip} tone={status === "APPROVED" || status === "PAID" ? (view.change ? "danger" : "success") : "warning"} />}
          actions={
            totals ? (
              <div className="text-left sm:text-right" data-testid="final-pay-total">
                <p className="text-[0.8125rem]">{netLabel}, TTD</p>
                <p className="text-2xl font-semibold tabular-nums">{money(totals.net)}</p>
              </div>
            ) : undefined
          }
        />
      }
    >
      <Steps steps={view.steps} />

      {view.returned ? (
        <section className="rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm" role="status">
          <p className="font-semibold text-heading">{view.returned.by} sent this back</p>
          <p className="mt-0.5">{view.returned.reason}</p>
        </section>
      ) : null}

      {view.problems.length > 0 && !alreadyPaid ? (
        <section className="rounded-xl border border-warning/50 bg-warning/10 p-4 text-sm" data-testid="final-pay-problems">
          <h2 className="font-semibold text-heading">Before this can be {status === "SENT" ? "approved" : "sent"}</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5">{view.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          <Link href={`/people/employees/${view.employeeId}/contracts`} className="mt-2 inline-block font-medium text-primary underline-offset-4 hover:underline">Open their contracts</Link>
        </section>
      ) : null}

      {view.change ? (
        <section className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm" role="status" data-testid="final-pay-changed">
          <p className="font-semibold text-heading">A figure changed after this was {status === "APPROVED" ? "approved" : "sent"}</p>
          <p className="mt-0.5">{view.change}. It has to be sent and approved again.</p>
        </section>
      ) : null}

      {alreadyPaid ? (
        <section className={card}>
          <h2 className={h2}>{view.month} was already paid</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Their last month went out on pay run {view.paidOn!.runNumber}. If gratuity is still owed, pay it from the Gratuity page. If nothing more is owed, finish here and the leaving task closes.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {view.canPrepare && view.taskOpen ? <Button type="button" disabled={change.pending} onClick={() => pick(() => finishFinalPayAlreadyPaid(caseId))}>Nothing more is owed</Button> : null}
            <Button nativeButton={false} variant="outline" render={<Link href="/payroll/gratuity" />}>Open Gratuity</Button>
          </div>
        </section>
      ) : null}

      {editing ? (
        <section className={cn(card, "space-y-4")} data-testid="final-pay-choices">
          <h2 className={h2} aria-live="polite">{left.length > 0 ? `${left.length} ${left.length === 1 ? "thing" : "things"} to decide` : "Everything is decided"}</h2>
          {gratuity?.early && !gratuity.elsewhere ? (
            <Choice
              title="Gratuity"
              about={`The contract ends early${gratuity.contractEnd ? `: it runs to ${formatDisplayDate(gratuity.contractEnd)}` : ""}. Someone has to choose.`}
              value={gratuity.choice}
              disabled={change.pending}
              onPick={(value) => pick(() => chooseGratuityForFinalPay(caseId, value))}
              options={[
                {
                  value: "TIME_WORKED",
                  title: "For time worked",
                  detail: gratuity.timeWorked ? (gratuity.timeWorked.none ?? `${money(gratuity.timeWorked.gross)} before tax, ${money(gratuity.timeWorked.net)} after`) : "Can't be worked out yet",
                },
                { value: "NONE", title: "No gratuity", detail: "Nothing is paid" },
              ]}
            />
          ) : gratuity?.elsewhere ? (
            <p className="text-sm text-muted-foreground">Gratuity was already {gratuity.elsewhere === "PAID" ? "paid" : "approved"} on the Gratuity page.</p>
          ) : null}
          {view.loans.map((loan) => (
            <div key={loan.itemId} className="space-y-3 border-t border-border pt-4 first-of-type:border-t-0 first-of-type:pt-0">
              <Choice
                title={loan.name}
                about={`${money(loan.owed)} is still owed. The usual amount is ${money(loan.usual)} a month.`}
                value={loan.choice}
                disabled={change.pending}
                onPick={(value) => pick(() => chooseLoanForFinalPay(caseId, { itemId: loan.itemId, choice: value, agreement: loan.agreement ?? "" }))}
                options={(["ALL", "USUAL", "NONE"] as FinalPayLoanChoice[]).map((value) => ({ value, title: LOAN_CHOICE_LABEL[value], detail: loanChoiceDetail(value, loan, firstName) }))}
              />
              {loan.choice === "ALL" ? (
                <Agreement key={loan.agreement ?? ""} firstName={firstName} saved={loan.agreement} disabled={change.pending} onSave={(agreement) => pick(() => chooseLoanForFinalPay(caseId, { itemId: loan.itemId, choice: "ALL", agreement }))} />
              ) : null}
            </div>
          ))}
          {!gratuity && view.loans.length === 0 ? <p className="text-sm text-muted-foreground">No gratuity on this contract and no loans owed.</p> : null}
        </section>
      ) : status === "SENT" && !view.canApprove ? (
        <section className={card}>
          <h2 className={h2}>With another payroll person to approve</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sent by {view.sentBy}, {formatDisplayDateTime(view.sentAt)}. Nobody can approve their own. If a figure changes after this, it has to be approved again.
          </p>
        </section>
      ) : status === "APPROVED" ? (
        <section className={cn(card, "flex items-start gap-3")} role="status" data-testid="final-pay-approved">
          <CircleCheck className="mt-0.5 size-6 shrink-0 text-success" aria-hidden />
          <div className="text-sm"><p className="font-semibold text-heading">Approved by {view.approvedBy}</p><p className="text-muted-foreground">It goes out with the {view.month} pay run.</p></div>
        </section>
      ) : null}

      {status !== "DRAFT" && (gratuity?.early || view.loans.length > 0) && !view.paidOn ? (
        <section className={card} data-testid="final-pay-chosen">
          <h2 className={h2}>Choices {view.sentBy ?? "payroll"} made</h2>
          <dl className="mt-1 divide-y divide-border text-sm">
            {gratuity?.early ? <div className="flex justify-between gap-4 py-2.5"><dt>Gratuity</dt><dd className="font-semibold">{gratuity.choice === "NONE" ? "No gratuity" : "For time worked"}</dd></div> : null}
            {view.loans.map((loan) => (
              <div key={loan.itemId} className="flex justify-between gap-4 py-2.5">
                <dt>{loan.name}{loan.agreement ? <span className="block text-[0.8125rem] text-muted-foreground">{loan.agreement}</span> : null}</dt>
                <dd className="font-semibold">{loan.choice ? LOAN_CHOICE_LABEL[loan.choice] : "Not chosen"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {rows && totals ? (
        <section className={cn(card, "space-y-4")} data-testid="final-pay-amounts">
          <h2 className={h2}>What {firstName} is paid</h2>
          <PayTable name="Pay" rows={rows.pay} total="Before deductions" amount={totals.gross} onRemove={removable("EARNING")} />
          <PayTable name="Taken off" rows={rows.off} total="Deductions" amount={totals.deductions} onRemove={removable("DEDUCTION")} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            {editing ? <Button type="button" variant="outline" disabled={change.pending} onClick={() => setAdding(true)}>Add pay or a deduction</Button> : <span />}
            <p className="text-lg font-semibold tabular-nums text-heading">{netLabel}: {money(totals.net)}</p>
          </div>
        </section>
      ) : null}

      {view.checks.length > 0 && !alreadyPaid ? (
        <section className={card}>
          <h2 className={h2}>Also checked</h2>
          <ul className="mt-1 divide-y divide-border">
            {view.checks.map((check) => (
              <li key={check.title} className="flex gap-3 py-3 text-sm">
                {check.ok ? <CircleCheck className="mt-0.5 size-4.5 shrink-0 text-success" aria-label="Fine" /> : <CircleAlert className="mt-0.5 size-4.5 shrink-0 text-warning-ink" aria-label="To know" />}
                <span><span className="block font-semibold text-heading">{check.title}</span><span className="block text-[0.8125rem] text-muted-foreground">{check.detail}</span></span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {status === "PAID" ? (
        <section className={cn(card, "flex flex-wrap items-center justify-between gap-3")}>
          <div className="text-sm"><h2 className={h2}>Final pay statement</h2><p className="mt-0.5 text-muted-foreground">{firstName} sees it under Me, Payslips, once payslips are released.</p></div>
          <Button nativeButton={false} variant="outline" render={<Link href={`/payroll/final-pay/${caseId}/print`} />}>Open statement</Button>
        </section>
      ) : null}
      <WhoDidWhat steps={view.did} />

      {barNote !== null && !alreadyPaid && status !== "PAID" ? (
        <FormBottomBar note={change.error ? <>{change.error}{verifyHref ? <> <Link href={verifyHref} className="underline">Verify now</Link></> : null}</> : sentence(barNote)} tone={change.error ? "destructive" : "muted"}>
          {editing ? <Button type="button" size="lg" disabled={change.pending || left.length > 0 || view.problems.length > 0} onClick={() => pick(() => sendFinalPayForApproval(caseId))}>Send for approval</Button> : null}
          {view.canTakeBack && !view.canApprove && !view.canUndo ? <Button type="button" size="lg" variant="outline" disabled={change.pending} onClick={() => pick(() => takeBackFinalPay(caseId))}>Take it back to change</Button> : null}
          {view.canApprove ? (
            <>
              <Button type="button" size="lg" variant="outline" disabled={change.pending} onClick={() => setSendingBack(true)}>Send back</Button>
              <Button type="button" size="lg" className="max-sm:flex-1" disabled={change.pending || view.change != null || view.problems.length > 0} onClick={approve}>Approve</Button>
            </>
          ) : null}
          {view.canUndo ? <Button type="button" size="lg" variant="outline" className="max-sm:flex-1" disabled={change.pending} onClick={() => pick(() => undoFinalPayApprovalAction(caseId))}>Undo approval</Button> : null}
        </FormBottomBar>
      ) : change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      <AddLine caseId={caseId} open={adding} onClose={() => setAdding(false)} />
      <SendBack view={view} open={sendingBack} onClose={() => setSendingBack(false)} />
    </RecordShell>
  );
}
