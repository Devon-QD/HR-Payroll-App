"use client";

import { PAY_BASIS_PER } from "@/src/modules/payroll/lib/pay-basis";
import Link from "next/link";
import { useState } from "react";
import { Banknote, CalendarClock, History, HeartPulse } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { MoneyAmount } from "@/src/components/money-amount";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useChange } from "@/src/modules/governance/components/use-change";
import { deleteLeaveNisBenefit, prepareBackPayRun, saveBackPayDecision, saveContractSalary, saveLeaveNisBenefit, savePayrollStanding, takeBackBackPayDecision } from "@/src/modules/payroll/actions/manage-person-pay";
import type { PersonPayView } from "@/src/modules/payroll/data/get-person-pay-view";

type Contract = PersonPayView["contracts"][number];
type Month = PersonPayView["backPay"][number];
type BenefitLeave = PersonPayView["nisBenefit"][number];

const Problem = ({ text }: { text: string | null }) => (text ? <p role="alert" className="text-sm text-destructive">{text}</p> : null);
const Labelled = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="min-w-0 space-y-1 text-sm"><span className="block font-medium">{label}</span>{children}{hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}</label>
);

function SalaryForm({ employeeId, contract, close }: { employeeId: string; contract: Contract; close: () => void }) {
  const change = useChange();
  const first = contract.salary === null;
  const [form, setForm] = useState({ salary: "", from: first ? contract.start : "", approvedOn: "", reference: "" });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <form className="space-y-4 rounded-lg border border-border p-4" onSubmit={(event) => { event.preventDefault(); change.run(() => saveContractSalary({ employeeId, contractId: contract.id, ...form }), close); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labelled label={`${contract.payBasis === "DAILY" ? "Rate per day" : contract.payBasis === "HOURLY" ? "Rate per hour" : "Monthly salary"} (${contract.currency})`}><Input name="salary" inputMode="decimal" type="number" min="0.01" step="0.01" required value={form.salary} onChange={set("salary")} /></Labelled>
        {first ? (
          <div className="text-sm"><span className="block font-medium">From</span><p className="pt-2">{formatDisplayDate(contract.start)}, the start of the contract</p></div>
        ) : (
          <Labelled label="From which day?" hint="It can be in the past. Months already paid are not changed."><Input name="from" type="date" required min={contract.start} max={contract.end && contract.end < todayIsoDate() ? contract.end : todayIsoDate()} value={form.from} onChange={set("from")} /></Labelled>
        )}
        <Labelled label="Approved on (if known)"><Input name="approvedOn" type="date" max={todayIsoDate()} value={form.approvedOn} onChange={set("approvedOn")} /></Labelled>
        <Labelled label="Letter or reference (if any)"><Input name="reference" maxLength={200} value={form.reference} onChange={set("reference")} /></Labelled>
      </div>
      <Problem text={change.error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : "Save salary"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={close}>Cancel</Button>
      </div>
    </form>
  );
}

function ContractSalary({ view, contract, canManage }: { view: PersonPayView; contract: Contract; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const unknown = contract.salary === null;
  return (
    <div className="space-y-3" data-testid="contract-salary">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{contract.title}{contract.number ? ` · ${contract.number}` : ""} · from {formatDisplayDate(contract.start)}{contract.end ? ` to ${formatDisplayDate(contract.end)}` : ""}</p>
          {unknown ? <p className="mt-1 font-medium">Not known yet</p> : <MoneyAmount className="mt-1" value={contract.salary} currency={contract.currency} size="lg" />}
          {!unknown && contract.payBasis !== "SALARIED" ? <p className="text-sm text-muted-foreground">{PAY_BASIS_PER[contract.payBasis]}</p> : null}
        </div>
        {canManage && !view.own && !open ? <Button type="button" size="sm" variant={unknown ? "default" : "outline"} onClick={() => setOpen(true)}>{unknown ? "Enter salary" : "Change salary"}</Button> : null}
      </div>
      {!unknown && contract.payBasis !== "SALARIED" ? <p className="text-sm text-muted-foreground">Daily-paid and hourly-paid staff are held out of pay runs until hours entry is available.</p> : null}
      {unknown && view.standing?.paidHere !== false ? <p className="text-sm text-muted-foreground">Everything else about them works as usual. Pay runs leave them out and say so until the salary is entered.</p> : null}
      {open ? <SalaryForm employeeId={view.employeeId} contract={contract} close={() => setOpen(false)} /> : null}
      {contract.steps.length > 0 ? (
        <ol className="divide-y divide-border border-y border-border text-sm" aria-label="Salary by date">
          {contract.steps.map((step) => (
            <li key={step.id} className="space-y-1 py-2">
              <p className="flex flex-wrap justify-between gap-x-4"><span>From {formatDisplayDate(step.from)}</span><span><MoneyAmount value={step.salary} currency={contract.currency} size="sm" />{contract.payBasis !== "SALARIED" ? <span className="text-xs text-muted-foreground"> {PAY_BASIS_PER[contract.payBasis]}</span> : null}</span></p>
              {step.carried ? <p className="text-xs text-muted-foreground">What the contract said before the first change.</p> : null}
              {step.approvedOn || step.reference ? <p className="text-xs text-muted-foreground">{[step.approvedOn ? `Approved ${formatDisplayDate(step.approvedOn)}` : null, step.reference].filter(Boolean).join(" · ")}</p> : null}
              <WhoDidWhat steps={step.did} />
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function Standing({ view, canManage }: { view: PersonPayView; canManage: boolean }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const away = view.standing?.paidHere === false;
  if (!away && (!canManage || view.own)) return null;
  return (
    <div className="space-y-2 border-t border-border pt-3 text-sm" data-testid="payroll-standing">
      {away ? (
        <>
          <p><span className="font-medium">Not paid through this payroll.</span> {view.standing?.note}</p>
          <WhoDidWhat steps={view.standing?.did ?? []} />
          {canManage && !view.own ? <Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => savePayrollStanding({ employeeId: view.employeeId, paidHere: true, note: "" }))}>Pay them here again</Button> : null}
        </>
      ) : open ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); change.run(() => savePayrollStanding({ employeeId: view.employeeId, paidHere: false, note }), () => { setOpen(false); setNote(""); }); }}>
          <Labelled label="Why are they not paid here?"><Input className="w-72 max-w-full" required maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Paid by head office" /></Labelled>
          <Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : "Save"}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); change.clear(); }}>Cancel</Button>
        </form>
      ) : <Button type="button" size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setOpen(true)}>They are not paid through this payroll</Button>}
      <Problem text={change.error} />
    </div>
  );
}

const OUTCOME: Record<string, string> = { PAID_OUTSIDE: "Paid outside the app", NOT_OWED: "Nothing owed", NEXT_PAYSLIP: "On the next regular payslip" };

function BackPayRow({ view, month, canManage, currency }: { view: PersonPayView; month: Month; canManage: boolean; currency: string }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ outcome: "PAID_OUTSIDE", amount: "", paidOn: "", note: "" });
  const { verdict, amount, decision } = month;
  const whenPaid = amount?.ok === true && amount.whenPaid === true;
  const owedNet = amount?.ok !== true ? 0 : amount.whenPaid ? amount.gross : amount.net;
  const tooMuch = amount?.ok === true && owedNet < 0;
  const ready = amount?.ok === true && owedNet > 0;
  const waitingForPayslip = decision?.outcome === "NEXT_PAYSLIP" && !decision.paidRun;
  const mayAct = canManage && !view.own && (verdict.state === "OWED" || verdict.state === "BY_HAND");
  const run = "run" in verdict ? verdict.run : null;
  const badge = waitingForPayslip ? "On the next payslip" : { OWED: tooMuch ? "Paid too much" : "To settle", BY_HAND: "By hand", IN_RUN: "On a draft run", PAID: "Settled", DECIDED: "Settled", HELD: "Not paid", NOTHING: "" }[verdict.state];
  return (
    <li className="space-y-2 py-3 text-sm" data-testid="back-pay-month">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-medium">{month.name} <Badge variant={verdict.state === "OWED" || verdict.state === "BY_HAND" ? "warning" : verdict.state === "PAID" || verdict.state === "DECIDED" ? "success" : "outline"} className="ml-1">{badge}</Badge></p>
        {amount?.ok && amount.whenPaid ? <p className="tabular-nums">{formatMoney(Math.abs(amount.gross), { currency })} {tooMuch ? "over" : "before deductions"} <span className="text-muted-foreground">(taxed when paid)</span></p>
          : amount?.ok ? <p className="tabular-nums">{formatMoney(Math.abs(amount.net), { currency })} {tooMuch ? "over" : "net"} <span className="text-muted-foreground">({formatMoney(Math.abs(amount.gross), { currency })} before deductions)</span></p> : null}
      </div>
      <p className="text-muted-foreground">
        {verdict.state === "OWED" ? (verdict.kind === "MISSED" ? `They were not on ${verdict.source.number}.` : `The salary changed after ${verdict.source.number} was posted.`)
          : verdict.state === "HELD" ? verdict.reason
          : decision?.outcome === "NEXT_PAYSLIP" ? `${decision.paidRun ? `Paid as back pay on ${decision.paidRun.number}` : "Goes on the next regular payslip"}${decision.amount !== null ? `, ${formatMoney(decision.amount, { currency })} before deductions` : ""}. ${decision.note}`
          : decision ? `${OUTCOME[decision.outcome] ?? decision.outcome}${decision.amount !== null ? `, ${formatMoney(decision.amount, { currency })}` : ""}${decision.paidOn ? ` on ${formatDisplayDate(decision.paidOn)}` : ""}. ${decision.note}`
          : "reason" in verdict ? verdict.reason : null}
        {run ? <> <Link href={`/payroll/runs/${run.id}`} className="font-medium text-primary underline-offset-2 hover:underline">Open {run.number}</Link></> : null}
      </p>
      {amount && !amount.ok ? <p className="text-muted-foreground">The amount can&apos;t be worked out yet. {amount.reason}</p> : null}
      {tooMuch ? <p className="text-muted-foreground">Nothing is taken back automatically. Agree with them how it is put right, then record it here.</p> : null}
      {!view.worksHere && verdict.state === "OWED" ? <p className="text-muted-foreground">They no longer work here, so a run can&apos;t be prepared for them. Settle it by hand and record it here.</p> : null}
      {decision ? <div className="flex flex-wrap items-center gap-3"><WhoDidWhat steps={decision.did} />{canManage && !view.own && !decision.paidRun ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => takeBackBackPayDecision({ employeeId: view.employeeId, decisionId: decision.id }))}>Take back</Button> : null}</div> : null}
      {mayAct && !open ? (
        <div className="flex flex-wrap gap-2">
          {ready && view.worksHere ? <Button type="button" size="sm" disabled={change.pending} onClick={() => change.run(() => prepareBackPayRun({ employeeId: view.employeeId, periodId: month.periodId }))}>{change.pending ? "Preparing…" : whenPaid ? "Add to the next payslip" : "Prepare a draft run"}</Button> : null}
          <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Settled another way</Button>
        </div>
      ) : null}
      {open && mayAct ? (
        <form className="space-y-3 rounded-lg border border-border p-4" onSubmit={(event) => { event.preventDefault(); change.run(() => saveBackPayDecision({ employeeId: view.employeeId, periodId: month.periodId, ...form }), () => setOpen(false)); }}>
          <fieldset className="space-y-1"><legend className="mb-1 font-medium">What happened?</legend>
            {(["PAID_OUTSIDE", "NOT_OWED"] as const).map((value) => <label key={value} className="flex items-center gap-2"><input type="radio" name={`outcome-${month.periodId}`} className="size-4" checked={form.outcome === value} onChange={() => setForm({ ...form, outcome: value })} />{value === "PAID_OUTSIDE" ? "It was paid outside the app" : "Nothing is owed for this month"}</label>)}
          </fieldset>
          {form.outcome === "PAID_OUTSIDE" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Labelled label="Amount (if known)"><Input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></Labelled>
              <Labelled label="Paid on (if known)"><Input type="date" max={todayIsoDate()} value={form.paidOn} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} /></Labelled>
            </div>
          ) : null}
          <Labelled label="How do you know?"><Input required maxLength={500} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Labelled>
          {form.outcome === "PAID_OUTSIDE" ? <p className="text-xs text-muted-foreground">This records it but does not add it to their year. Put the pay and tax in <a href="#opening-ytd" className="font-medium text-primary underline">Opening balances</a> so their TD4 is right.</p> : null}
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : "Save"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); change.clear(); }}>Cancel</Button></div>
        </form>
      ) : null}
      <Problem text={change.error} />
    </li>
  );
}

function NisBenefitRow({ view, leave, canManage, currency }: { view: PersonPayView; leave: BenefitLeave; canManage: boolean; currency: string }) {
  const change = useChange();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ amount: leave.amount?.toString() ?? "", note: leave.note ?? "" });
  const mayAct = canManage && !view.own && !leave.takenOn;
  const span = leave.start === leave.end ? formatDisplayDate(leave.start) : `${formatDisplayDate(leave.start)} to ${formatDisplayDate(leave.end)}`;
  const amountText = leave.amount !== null ? formatMoney(leave.amount, { currency }) : "";
  return (
    <li className="space-y-2 py-3 text-sm" data-testid="nis-benefit-leave">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-medium">{leave.leaveType} <span className="font-normal text-muted-foreground">{span}</span>{leave.takenOn ? <Badge variant="success" className="ml-2">{leave.topsUp ? "Settled" : "Taken off"}</Badge> : leave.amount !== null ? <Badge variant="outline" className="ml-2">On the next payslip</Badge> : null}</p>
        <p className="tabular-nums">{leave.amount !== null ? formatMoney(leave.amount, { currency }) : <span className="text-muted-foreground">Not recorded</span>}</p>
      </div>
      {leave.takenOn ? <p className="text-muted-foreground">{leave.topsUp ? "Made up to full pay on" : "Taken off on"} <Link href={`/payroll/runs/${leave.takenOn.id}`} className="font-medium text-primary underline-offset-2 hover:underline">{leave.takenOn.number}</Link>.</p>
        : leave.amount !== null ? <p className="text-muted-foreground">{leave.topsUp ? "The next regular payslip after the leave ends adds what is still missing from full pay. Nothing is added when NIS and the leave pay already come to full pay." : "Comes off the next regular payslip after the leave ends."}</p> : null}
      {leave.note ? <p className="text-muted-foreground">{leave.note}</p> : null}
      {leave.did.length > 0 ? <WhoDidWhat steps={leave.did} /> : null}
      {mayAct && !open ? (
        <div className="flex flex-wrap gap-2">
          {leave.amount === null ? (
            <Button type="button" size="sm" onClick={() => setOpen(true)}>Record the NIS benefit</Button>
          ) : (
            // One ⋯ menu: Change first, Delete last → the shared Delete window (v0.215.0).
            <RowDeleteMenu
              label={`More for the NIS benefit for ${leave.leaveType}`}
              hasOtherItems
              title={`Delete the NIS benefit of ${amountText} for ${leave.leaveType} (${span})?`}
              detail={leave.topsUp ? "The leave will no longer be made up to full pay on the next payslip." : "It will no longer come off the next payslip."}
              onConfirm={() => deleteLeaveNisBenefit({ employeeId: view.employeeId, leaveRequestId: leave.leaveRequestId })}
            >
              <DropdownMenuItem onClick={() => setOpen(true)}>Change</DropdownMenuItem>
            </RowDeleteMenu>
          )}
        </div>
      ) : null}
      {open && mayAct ? (
        <form className="space-y-3 rounded-lg border border-border p-4" onSubmit={(event) => { event.preventDefault(); change.run(() => saveLeaveNisBenefit({ employeeId: view.employeeId, leaveRequestId: leave.leaveRequestId, ...form }), () => setOpen(false)); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Labelled label={`What NIS paid them for this leave (${currency})`}><Input name="amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></Labelled>
            <Labelled label="Note (if any)" hint="For example the NIS claim number."><Input name="note" maxLength={300} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Labelled>
          </div>
          <div className="flex gap-2"><Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : "Save"}</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); change.clear(); }}>Cancel</Button></div>
        </form>
      ) : null}
      <Problem text={change.error} />
    </li>
  );
}

/** Salary, months still owed and the dates, at the top of a person's payroll page. */
export function PersonPayCards({ view, canManage }: { view: PersonPayView; canManage: boolean }) {
  const currency = view.contracts[0]?.currency ?? "TTD";
  const waiting = view.backPay.filter((month) => month.verdict.state === "OWED" || month.verdict.state === "BY_HAND").length;
  return (
    <div className="mb-10 space-y-6">
      <CalmCard id="salary" className="scroll-mt-28" icon={Banknote} title="Salary">
        <div className="space-y-5">
          {view.contracts.length === 0 ? <p className="text-sm text-muted-foreground">There is no active contract, so there is no salary yet. HR adds the contract; its salary can be left for later.</p> : view.contracts.map((contract) => <ContractSalary key={contract.id} view={view} contract={contract} canManage={canManage} />)}
          {view.own ? <p className="text-sm text-muted-foreground">This is your own record. Somebody else has to change your salary.</p> : null}
          <Standing view={view} canManage={canManage} />
        </div>
      </CalmCard>
      {view.backPay.length > 0 ? (
        <CalmCard id="back-pay" className="scroll-mt-28" icon={History} title={<Term code="BACK_PAY">Back pay</Term>} meta={<span className="text-sm text-muted-foreground">{waiting > 0 ? `${waiting} ${waiting === 1 ? "month" : "months"} to settle` : "Nothing waiting"}</span>}>
          {waiting > 1 ? <p className="text-sm text-muted-foreground">Do the oldest month first, so each later one counts the pay and tax before it.</p> : null}
          <ul className="divide-y divide-border">{view.backPay.map((month) => <BackPayRow key={month.periodId} view={view} month={month} canManage={canManage} currency={currency} />)}</ul>
        </CalmCard>
      ) : null}
      {view.nisBenefit.length > 0 ? (
        <CalmCard id="nis-benefit" className="scroll-mt-28" icon={HeartPulse} title="NIS benefit" meta={<span className="text-sm text-muted-foreground">Leave whose type counts it in pay</span>}>
          <p className="text-sm text-muted-foreground">When NIS pays them a benefit for a leave, record it here. It is settled once, on the next payslip after the leave: taken off, or the leave made up to full pay, as the leave type says. Pay rules decide whether that is before or after tax.</p>
          <ul className="divide-y divide-border">{view.nisBenefit.map((leave) => <NisBenefitRow key={leave.leaveRequestId} view={view} leave={leave} canManage={canManage} currency={currency} />)}</ul>
        </CalmCard>
      ) : null}
      <CalmCard icon={CalendarClock} title="Dates">
        <DetailList>
          {view.dates.map((date) => <DetailItem key={date.label} label={date.label} value={date.value ? formatDisplayDate(date.value) : null} empty="Not recorded" />)}
          <DetailItem label="First paid here" value={view.firstPaid} empty="Not yet" />
        </DetailList>
      </CalmCard>
    </div>
  );
}
