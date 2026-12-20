"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Banknote, FileText, Gavel, ListChecks, Plus, Trash2, Waypoints } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { addSickCaseDocument, decideSickCase, deleteSickCaseDocument, withdrawSickCaseDecision } from "@/src/modules/hr/actions/sick-case";
import type { SickCaseView as View } from "@/src/modules/hr/data/get-sick-case";

const span = (from: string, to: string) => (from === to ? formatDisplayDate(from) : `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`);
const DECISION_STATUS: Record<string, { label: string; variant: "success" | "warning" | "secondary" | "destructive" }> = {
  PENDING: { label: "Waiting for approval", variant: "warning" },
  APPLIED: { label: "Decided", variant: "success" },
  REJECTED: { label: "Not approved", variant: "destructive" },
  RETURNED: { label: "Sent back", variant: "warning" },
  CANCELLED: { label: "Withdrawn", variant: "secondary" },
};
const KIND: Record<string, string> = { CLASSIFY: "Within the policy", EXCEPTION: "Exception (outside the policy)", OUTSIDE: "Outside authority" };
const SELECT = "flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

type Row = { from: string; to: string; payClassId: string; stageNumber: number | null };

export function SickCaseView({ sickCase }: { sickCase: View }) {
  return (
    <div className="max-w-4xl space-y-4">
      <CalmCard icon={Waypoints} title="Extended days and their pay" meta={<span className="text-xs text-muted-foreground">First day {formatDisplayDate(sickCase.firstDay)}</span>}>
        <div className="space-y-3 text-sm" data-testid="sick-case-periods">
          {sickCase.decided.length === 0 && sickCase.undecided.length === 0 ? <p className="text-muted-foreground">No extended days in this case now.</p> : null}
          <ul className="space-y-1">
            {[...sickCase.decided.map((p) => ({ ...p, decided: true as const })), ...sickCase.undecided.map((p) => ({ ...p, decided: false as const }))]
              .sort((a, b) => a.from.localeCompare(b.from))
              .map((p) => (
                <li key={`${p.decided ? "d" : "u"}-${p.from}`} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{span(p.from, p.to)}</span>
                  {p.decided ? (
                    <Badge variant="success">
                      {p.payClassName} ({p.payPercent}%)
                    </Badge>
                  ) : (
                    <Badge variant="warning">Not decided · pay held</Badge>
                  )}
                </li>
              ))}
          </ul>
          <p className="text-xs text-muted-foreground">Payslips hold back the whole day until it is decided, then the part its pay class does not pay. Days decided after they were paid are settled on the next regular payslip.</p>
        </div>
      </CalmCard>

      <PayCard sickCase={sickCase} />

      {sickCase.workflow?.act ? (
        <CalmCard icon={Gavel} title="Decision waiting for you">
          <PendingSummary sickCase={sickCase} />
          <div className="border-t border-border pt-3">
            <DecisionForm act={sickCase.workflow.act} />
          </div>
        </CalmCard>
      ) : null}

      {sickCase.medical ? <DecideCard sickCase={sickCase} /> : null}

      {sickCase.workflow ? <GovernedRequestSection workflow={sickCase.workflow} people={[]} title="Approval route" /> : null}

      <CalmCard icon={ListChecks} title="Requests in this case">
        <ul className="space-y-1 text-sm">
          {sickCase.requests.map((r) => (
            <li key={r.id} className="flex flex-wrap gap-2">
              <Link href={`/people/leave/${r.id}`} className="font-medium underline-offset-4 hover:underline">
                {r.requestNumber ?? "Leave request"}
              </Link>
              <span>{span(r.from, r.to)}</span>
              <span className="text-muted-foreground">
                {r.days} day{r.days === 1 ? "" : "s"}
                {r.extendedDays > 0 && r.extendedFrom ? `, ${r.extendedDays} extended from ${formatDisplayDate(r.extendedFrom)}` : ""} · {r.status.toLowerCase().replaceAll("_", " ")}
              </span>
            </li>
          ))}
        </ul>
      </CalmCard>

      <CalmCard icon={Gavel} title="Decisions">
        {sickCase.decisions.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : null}
        <ul className="space-y-3 text-sm" data-testid="sick-case-decisions">
          {sickCase.decisions.map((d) => (
            <li key={d.id} className="space-y-1 border-b border-border pb-3 last:border-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={DECISION_STATUS[d.status]?.variant ?? "secondary"}>{DECISION_STATUS[d.status]?.label ?? d.status}</Badge>
                <span className="text-muted-foreground">{KIND[d.kind] ?? d.kind}</span>
              </div>
              <ul className="list-disc pl-5">
                {d.periods.map((p) => (
                  <li key={p.from}>
                    {span(p.from, p.to)}: {p.payClassName}
                  </li>
                ))}
              </ul>
              {d.authorityName ? (
                <p>
                  Decided by {d.authorityName}
                  {d.authorityReference ? `, reference ${d.authorityReference}` : ""}
                  {d.authorityDecidedOn ? `, on ${formatDisplayDate(d.authorityDecidedOn)}` : ""}.
                </p>
              ) : null}
              {d.reason ? <p className="whitespace-pre-wrap text-muted-foreground">Reason: {d.reason}</p> : null}
              <p className="text-xs text-muted-foreground">
                {d.requestedBy ? `${d.kind === "OUTSIDE" ? "Recorded" : "Asked for"} by ${d.requestedBy}, ` : ""}
                {formatDisplayDateTime(d.createdAt)}
              </p>
              {d.status === "PENDING" && sickCase.medical ? <WithdrawButton decisionId={d.id} caseId={sickCase.id} /> : null}
            </li>
          ))}
        </ul>
      </CalmCard>

      {sickCase.medical ? <DocumentsCard sickCase={sickCase} /> : null}
    </div>
  );
}

function PendingSummary({ sickCase }: { sickCase: View }) {
  const pending = sickCase.decisions.find((d) => d.status === "PENDING");
  if (!pending) return null;
  return (
    <div className="mb-3 space-y-1 text-sm">
      <p className="text-muted-foreground">{KIND[pending.kind]}</p>
      <ul className="list-disc pl-5">
        {pending.periods.map((p) => (
          <li key={p.from}>
            {span(p.from, p.to)}: {p.payClassName}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DecideCard({ sickCase }: { sickCase: View }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rows, setRows] = useState<Row[]>(sickCase.suggested.length > 0 ? sickCase.suggested : sickCase.ranges.map((r) => ({ from: r.from, to: r.to, payClassId: "", stageNumber: null })));
  const [reason, setReason] = useState("");
  const [outside, setOutside] = useState(false);
  const [authority, setAuthority] = useState({ name: "", reference: "", decidedOn: "" });
  if (sickCase.ranges.length === 0) return null;
  if (sickCase.pending) {
    return (
      <CalmCard icon={Gavel} title="Decide the pay">
        <p className="text-sm text-muted-foreground">A decision is waiting for approval. Withdraw it below to ask for a different one.</p>
      </CalmCard>
    );
  }
  const set = (index: number, patch: Partial<Row>) => setRows((all) => all.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const submit = () =>
    start(async () => {
      const result = await decideSickCase({ caseId: sickCase.id, periods: rows, reason, outside: outside ? authority : null });
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else toast.error(result.message);
    });
  return (
    <CalmCard icon={Gavel} title="Decide the pay">
      <div className="space-y-3 text-sm" data-testid="sick-case-decide">
        <p className="text-muted-foreground">
          {sickCase.undecided.length > 0 ? "Starts from the days not decided yet, with the classes the policy proposes. " : "Every extended day is decided. A new decision replaces the periods it covers. "}
          A class the policy does not give for those days makes it an exception, which needs a reason and its own workflow.
        </p>
        <div className="space-y-2">
          {rows.map((row, index) => (
            <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]" data-testid="sick-case-decide-row">
              <Input type="date" aria-label="From" value={row.from} onChange={(e) => set(index, { from: e.target.value })} />
              <Input type="date" aria-label="To" value={row.to} onChange={(e) => set(index, { to: e.target.value })} />
              <select aria-label="Pay class" className={SELECT} value={row.payClassId} onChange={(e) => set(index, { payClassId: e.target.value })}>
                <option value="">Choose a pay class</option>
                {sickCase.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.payPercent}%)
                  </option>
                ))}
              </select>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove period" disabled={rows.length === 1} onClick={() => setRows((all) => all.filter((_, i) => i !== index))}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((all) => [...all, { from: all.at(-1)?.to ?? sickCase.ranges[0]!.from, to: all.at(-1)?.to ?? sickCase.ranges[0]!.to, payClassId: "", stageNumber: null }])}>
            <Plus className="size-4" aria-hidden /> Add a period
          </Button>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} data-testid="sick-case-outside" />
          Already decided by an outside authority (for example the Chief Personnel Officer)
        </label>
        {outside ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <Input aria-label="Who decided" placeholder="Who decided" value={authority.name} onChange={(e) => setAuthority({ ...authority, name: e.target.value })} />
            <Input aria-label="Their reference" placeholder="Their reference" value={authority.reference} onChange={(e) => setAuthority({ ...authority, reference: e.target.value })} />
            <Input type="date" aria-label="Date of the decision" value={authority.decidedOn} onChange={(e) => setAuthority({ ...authority, decidedOn: e.target.value })} />
          </div>
        ) : null}
        <Textarea aria-label="Reason" placeholder="Reason (needed for an exception or an outside decision)" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
        <Button type="button" onClick={submit} disabled={pending}>
          {outside ? "Record the decision" : "Ask for this decision"}
        </Button>
      </div>
    </CalmCard>
  );
}

function WithdrawButton({ decisionId, caseId }: { decisionId: string; caseId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, dialog] = useConfirm();
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={async () => {
          if (!(await confirm({ title: "Withdraw this decision?", description: "Approvers stop seeing it. You can ask for another one.", confirmLabel: "Withdraw" }))) return;
          start(async () => {
            const result = await withdrawSickCaseDecision({ decisionId, caseId });
            if (result.ok) {
              toast.success(result.message);
              router.refresh();
            } else toast.error(result.message);
          });
        }}
      >
        Withdraw
      </Button>
      {dialog}
    </>
  );
}

function DocumentsCard({ sickCase }: { sickCase: View }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, dialog] = useConfirm();
  const upload = (formData: FormData) =>
    start(async () => {
      const result = await addSickCaseDocument(formData);
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else toast.error(result.message);
    });
  return (
    <CalmCard icon={FileText} title="Documents" meta={<span className="text-xs text-muted-foreground">Medical: every view is logged</span>}>
      <div className="space-y-3 text-sm" data-testid="sick-case-documents">
        {sickCase.documents.length === 0 ? <p className="text-muted-foreground">No documents on the case yet. Documents added to each request stay on that request.</p> : null}
        <ul className="space-y-1">
          {sickCase.documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-2">
              <a href={`/people/leave/sick-cases/${sickCase.id}/documents/${doc.id}`} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
                {doc.fileName}
              </a>
              {doc.kindName ? <Badge variant="secondary">{doc.kindName}</Badge> : null}
              {doc.coversFrom ? <span className="text-muted-foreground">covers {span(doc.coversFrom, doc.coversTo ?? doc.coversFrom)}</span> : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Delete ${doc.fileName}`}
                disabled={pending}
                onClick={async () => {
                  if (!(await confirm({ title: `Delete ${doc.fileName}?`, description: "The file is removed for good.", confirmLabel: "Delete", tone: "destructive" }))) return;
                  start(async () => {
                    const result = await deleteSickCaseDocument({ documentId: doc.id });
                    if (result.ok) {
                      toast.success(result.message);
                      router.refresh();
                    } else toast.error(result.message);
                  });
                }}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        <form action={upload} className="grid gap-2 sm:grid-cols-2">
          <input type="hidden" name="caseId" value={sickCase.id} />
          <Input type="file" name="file" aria-label="File" required />
          <select name="kindId" aria-label="Document kind" className={SELECT} defaultValue="">
            <option value="">Kind of document (optional)</option>
            {sickCase.kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
          <Input type="date" name="coversFrom" aria-label="Covers from" />
          <Input type="date" name="coversTo" aria-label="Covers to" />
          <Button type="submit" size="sm" disabled={pending} className="sm:col-span-2 sm:w-fit">
            Add document
          </Button>
        </form>
      </div>
      {dialog}
    </CalmCard>
  );
}

const money = (n: number) => n.toLocaleString("en-TT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00.000Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Finance view: what posted payslips held for the case's days, and what the next payslip settles. */
function PayCard({ sickCase }: { sickCase: View }) {
  const total = sickCase.pay.reduce((sum, m) => sum + m.difference, 0);
  return (
    <CalmCard icon={Banknote} title="Pay so far">
      {sickCase.payslipLinks.length > 0 ? (
        <p className="mb-2 flex flex-wrap gap-3 text-sm" data-testid="sick-case-payslips">
          {sickCase.payslipLinks.map((link) => (
            <Link key={link.month} href={link.href} className="underline-offset-4 hover:underline">
              Payslip preview, {monthName(link.month)}
            </Link>
          ))}
        </p>
      ) : null}
      {sickCase.pay.length === 0 ? (
        <p className="text-sm text-muted-foreground">No posted payslip has held pay for these days yet.</p>
      ) : (
        <div className="space-y-2 text-sm" data-testid="sick-case-pay">
          <table className="w-full text-left">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">Month</th>
                <th className="py-1 text-right font-medium">Held on posted payslips</th>
                <th className="py-1 text-right font-medium">Should be held now</th>
                <th className="py-1 text-right font-medium">Difference</th>
              </tr>
            </thead>
            <tbody>
              {sickCase.pay.map((m) => (
                <tr key={m.month} className="border-t border-border">
                  <td className="py-1">{monthName(m.month)}</td>
                  <td className="py-1 text-right tabular-nums">{money(m.held)}</td>
                  <td className="py-1 text-right tabular-nums">{money(m.shouldHold)}</td>
                  <td className="py-1 text-right tabular-nums">{money(m.difference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={total === 0 ? "text-muted-foreground" : "font-medium"}>
            {total > 0
              ? `${money(total)} to pay back on the next regular payslip, taxed when paid.`
              : total < 0
                ? `${money(-total)} overpaid, to come off the next regular payslip.`
                : "Nothing to settle."}
          </p>
        </div>
      )}
    </CalmCard>
  );
}

