"use client";

import { useState } from "react";
import { Ban, Check, CornerUpLeft, PackageCheck, Plus, Save, Send, Trash2, X } from "lucide-react";

import Link from "@/src/components/app/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  cancelRequisitionAction,
  decideRequisitionAction,
  saveLinesAction,
  submitRequisitionAction,
  type RequisitionState,
} from "@/src/modules/registry/actions/registry-requisition-actions";
import type { StockItemOption } from "@/src/modules/inventory/data/get-order-context";
import type { RequisitionLineView } from "@/src/modules/registry/services/registry-requisitions";
import { AREA, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { APPROVAL_STEP_STATUS_LABELS, REQUISITION_STATUS_LABELS, type RequisitionStatus } from "@/src/modules/registry/lib/registry-rules";

const IDLE: RequisitionState = { status: "idle", message: "" };

export type RequisitionView = {
  recordId: string;
  mode: "DIGITAL" | "REFERENCE_ONLY";
  status: RequisitionStatus;
  currency: string;
  total: string;
  requesterName: string;
  neededBy: string | null;
  supplier: string | null;
  budgetCode: string | null;
  lines: RequisitionLineView[];
  steps: { id: string; round: number; sequence: number; label: string; who: string; status: string; note: string | null; decidedBy: string | null; decided: string | null; comment: string | null }[];
  round: number;
  canDecide: boolean;
  canChange: boolean;
};

// Shared status colours (src/lib/status-tone.ts).
const STATUS_TONE: Record<RequisitionStatus, "default" | "secondary" | "success" | "destructive" | "outline" | "warning" | "info"> = {
  DRAFT: "secondary",
  SUBMITTED: "info",
  APPROVED: "success",
  REJECTED: "destructive",
  RETURNED: "warning",
  CANCELLED: "secondary",
};

type Row = { description: string; quantity: string; unit: string; unitPrice: string; inventoryItemId: string | null; isEquipment: boolean };

const BLANK: Row = { description: "", quantity: "1", unit: "", unitPrice: "", inventoryItemId: null, isEquipment: false };

function money(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "—";
}

const itemLabel = (item: StockItemOption) => `${item.name} · ${item.sku}`;

function LinesEditor({ view, stockItems }: { view: RequisitionView; stockItems: StockItemOption[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    view.lines.length
      ? view.lines.map((line) => ({ description: line.description, quantity: line.quantity, unit: line.unit ?? "", unitPrice: line.unitPrice, inventoryItemId: line.inventoryItemId, isEquipment: line.isEquipment }))
      : [BLANK],
  );
  const [state, run, pending] = useToastAction(saveLinesAction, IDLE);
  const patch = (index: number, change: Partial<Row>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const set = (index: number, key: "description" | "quantity" | "unit" | "unitPrice", value: string) => patch(index, { [key]: value });
  /** Choosing one from the list links the line to that stock item, with its unit and last price. */
  const describe = (index: number, value: string) => {
    const item = stockItems.find((i) => itemLabel(i) === value);
    if (!item) return set(index, "description", value);
    patch(index, { description: item.name, inventoryItemId: item.id, isEquipment: false, unit: item.unit, unitPrice: rows[index]!.unitPrice || item.price || "" });
  };
  const amount = (row: Row) => Number(row.quantity.replaceAll(",", "")) * Number(row.unitPrice.replaceAll(",", ""));
  const total = rows.reduce((sum, row) => sum + (amount(row) || 0), 0);
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3" data-testid="requisition-lines-form">
      <input type="hidden" name="recordId" value={view.recordId} />
      <input type="hidden" name="lines" value={JSON.stringify(rows)} />
      {stockItems.length ? (
        <>
          <datalist id="requisition-stock-items">
            {stockItems.map((item) => (
              <option key={item.id} value={itemLabel(item)} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">Start typing to choose a stock item, or describe anything else.</p>
        </>
      ) : null}
      <div className="overflow-x-auto">
        <table className="phone-cards w-full min-w-[40rem] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-8 py-1 font-medium">#</th>
              <th className="py-1 font-medium">What is needed</th>
              <th className="w-24 py-1 font-medium">Quantity</th>
              <th className="w-24 py-1 font-medium">Unit</th>
              <th className="w-32 py-1 font-medium">Unit price</th>
              <th className="w-28 py-1 text-right font-medium">Amount</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="align-top">
                <td className="py-1 pt-3 text-xs text-muted-foreground">{index + 1}</td>
                <td data-label="What is needed" className="py-1 pr-2">
                  <Input value={row.description} onChange={(e) => describe(index, e.target.value)} list={stockItems.length ? "requisition-stock-items" : undefined} autoComplete="off" maxLength={300} aria-label={`Line ${index + 1}: what is needed`} />
                  {row.inventoryItemId ? (
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" data-testid="line-stock-item">
                      Stock item. It counts as on order once approved.
                      <button type="button" className="py-1 font-medium text-primary hover:underline" onClick={() => patch(index, { inventoryItemId: null })} aria-label={`Line ${index + 1}: not a stock item`}>
                        Not a stock item
                      </button>
                    </p>
                  ) : row.description.trim() ? (
                    <label className="mt-1 flex w-fit items-center gap-2 py-1 text-xs text-muted-foreground">
                      <input type="checkbox" checked={row.isEquipment} onChange={(e) => patch(index, { isEquipment: e.target.checked })} aria-label={`Line ${index + 1}: goes on the asset register`} />
                      Equipment for the asset register
                    </label>
                  ) : null}
                </td>
                <td data-label="Quantity" className="py-1 pr-2">
                  <Input value={row.quantity} onChange={(e) => set(index, "quantity", e.target.value)} inputMode="decimal" aria-label={`Line ${index + 1}: quantity`} />
                </td>
                <td data-label="Unit" className="py-1 pr-2">
                  <Input value={row.unit} readOnly={row.inventoryItemId !== null} onChange={(e) => set(index, "unit", e.target.value)} maxLength={30} placeholder="e.g. each" aria-label={`Line ${index + 1}: unit`} />
                </td>
                <td data-label="Unit price" className="py-1 pr-2">
                  <Input value={row.unitPrice} onChange={(e) => set(index, "unitPrice", e.target.value)} inputMode="decimal" aria-label={`Line ${index + 1}: unit price`} />
                </td>
                <td data-label="Amount" className="py-1 pt-3 text-right tabular-nums">{money(amount(row))}</td>
                <td data-label="" className="py-1 text-right">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove line ${index + 1}`} onClick={() => setRows(rows.filter((_, i) => i !== index))} disabled={rows.length === 1}>
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5} className="pt-2 text-right text-sm font-medium">
                Total ({view.currency})
              </td>
              <td data-label="Amount" className="pt-2 text-right font-semibold tabular-nums" data-testid="requisition-draft-total">
                {money(total)}
              </td>
              <td data-label="" />
            </tr>
          </tfoot>
        </table>
      </div>
      {state.status === "invalid" || state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, BLANK])} disabled={rows.length >= 50}>
          <Plus />
          Add line
        </Button>
        <Button type="submit" size="sm" variant="secondary" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Save lines"}
        </Button>
      </div>
    </form>
  );
}

function SubmitButton({ recordId, resubmit }: { recordId: string; resubmit: boolean }) {
  const [, run, pending] = useToastAction(submitRequisitionAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(run)}>
      <input type="hidden" name="recordId" value={recordId} />
      <Button type="submit" size="sm" disabled={pending}>
        <Send />
        {pending ? "Submitting…" : resubmit ? "Resubmit for approval" : "Submit for approval"}
      </Button>
    </form>
  );
}

function CancelDialog({ recordId }: { recordId: string }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(cancelRequisitionAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <Ban />
        Cancel requisition
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel this requisition?</DialogTitle>
          <DialogDescription>Any approval still waiting stops. The reference keeps its number and history.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <label className={LABEL}>
            Reason
            <Textarea name="reason" rows={2} required minLength={5} maxLength={1000} className={AREA} />
          </label>
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Go back</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Cancelling…" : "Cancel requisition"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DecisionForm({ recordId }: { recordId: string }) {
  const [decision, setDecision] = useState<"APPROVE" | "RETURN" | "REJECT">("APPROVE");
  const [state, run, pending] = useToastAction(decideRequisitionAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-4" data-testid="requisition-decision">
      <input type="hidden" name="recordId" value={recordId} />
      <p className="text-sm font-medium">Waiting for your decision</p>
      <label className={LABEL}>
        Comment {decision === "APPROVE" ? <span className="font-normal text-muted-foreground">(optional)</span> : null}
        <Textarea name="comment" rows={2} maxLength={2000} className={AREA} required={decision !== "APPROVE"} />
      </label>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" name="decision" value="APPROVE" disabled={pending} onPointerDown={() => setDecision("APPROVE")} onFocus={() => setDecision("APPROVE")}>
          <Check />
          Approve
        </Button>
        <Button type="submit" size="sm" variant="outline" name="decision" value="RETURN" disabled={pending} onPointerDown={() => setDecision("RETURN")} onFocus={() => setDecision("RETURN")}>
          <CornerUpLeft />
          Return for changes
        </Button>
        <Button type="submit" size="sm" variant="destructive" name="decision" value="REJECT" disabled={pending} onPointerDown={() => setDecision("REJECT")} onFocus={() => setDecision("REJECT")}>
          <X />
          Reject
        </Button>
      </div>
    </form>
  );
}

export function RequisitionPanel({ view, stockItems = [], receiveHref = null }: { view: RequisitionView; stockItems?: StockItemOption[]; receiveHref?: string | null }) {
  const tracked = view.status === "APPROVED" && view.lines.some((line) => line.inventoryItemId || line.isEquipment);
  const editable = view.canChange && (view.status === "DRAFT" || view.status === "RETURNED");
  const rounds = [...new Set(view.steps.map((step) => step.round))].sort((a, b) => b - a);
  return (
    <div className="space-y-5" data-testid="requisition-panel">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Badge variant={STATUS_TONE[view.status]} data-testid="requisition-status">
          {REQUISITION_STATUS_LABELS[view.status]}
        </Badge>
        <span>
          <span className="text-muted-foreground">Requested by</span> {view.requesterName}
        </span>
        <span>
          <span className="text-muted-foreground">Total</span>{" "}
          <span className="font-semibold tabular-nums" data-testid="requisition-total">
            {view.currency} {view.total}
          </span>
        </span>
        {view.neededBy ? (
          <span>
            <span className="text-muted-foreground">Needed by</span> {view.neededBy}
          </span>
        ) : null}
        {view.supplier ? (
          <span>
            <span className="text-muted-foreground">Supplier</span> {view.supplier}
          </span>
        ) : null}
        {view.budgetCode ? (
          <span>
            <span className="text-muted-foreground">Budget code</span> {view.budgetCode}
          </span>
        ) : null}
      </div>

      {view.mode === "REFERENCE_ONLY" ? (
        <p className="text-sm text-muted-foreground">Number only: the paper requisition is approved outside the app.</p>
      ) : editable ? (
        <LinesEditor view={view} stockItems={stockItems} />
      ) : view.lines.length ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="phone-cards w-full min-w-[36rem] text-sm" data-testid="requisition-lines">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">What is needed</th>
                <th className="px-3 py-2 text-right font-medium">Quantity</th>
                {tracked ? <th className="px-3 py-2 text-right font-medium">Arrived</th> : null}
                <th className="px-3 py-2 text-right font-medium">Unit price</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {view.lines.map((line) => (
                <tr key={line.lineNo} className="border-b last:border-0">
                  <td className="px-3 py-2 text-xs text-muted-foreground">{line.lineNo}</td>
                  <td data-label="What is needed" className="px-3 py-2">{line.description}</td>
                  <td data-label="Quantity" className="px-3 py-2 text-right tabular-nums">
                    {line.quantity}
                    {line.unit ? ` ${line.unit}` : ""}
                  </td>
                  {tracked ? (
                    <td data-label="Arrived" className="px-3 py-2 text-right tabular-nums">
                      {line.inventoryItemId || line.isEquipment ? `${line.arrived}${line.closed ? ", rest not coming" : ""}` : "—"}
                    </td>
                  ) : null}
                  <td data-label="Unit price" className="px-3 py-2 text-right tabular-nums">{line.unitPrice}</td>
                  <td data-label="Amount" className="px-3 py-2 text-right tabular-nums">{line.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No lines.</p>
      )}

      {receiveHref ? (
        <Button size="sm" className="max-md:h-10" nativeButton={false} render={<Link href={receiveHref} />}>
          <PackageCheck />
          Receive delivery
        </Button>
      ) : null}

      {view.canChange && view.mode === "DIGITAL" && view.status !== "SUBMITTED" && view.status !== "APPROVED" && view.status !== "REJECTED" && view.status !== "CANCELLED" ? (
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton recordId={view.recordId} resubmit={view.round > 0} />
          <span className="text-xs text-muted-foreground">Save the lines first; the saved lines are what gets approved.</span>
        </div>
      ) : null}

      {view.canDecide ? <DecisionForm recordId={view.recordId} /> : null}

      {rounds.length ? (
        <div className="space-y-3" data-testid="requisition-route">
          {rounds.map((round) => (
            <div key={round} className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">{round === view.round ? "Approval route" : `Earlier submission (${round})`}</p>
              <ol className="divide-y rounded-lg border">
                {view.steps
                  .filter((step) => step.round === round)
                  .map((step) => (
                    <li key={step.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      <span className="w-5 text-xs text-muted-foreground">{step.sequence}.</span>
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{step.label}</span> <span className="text-muted-foreground">· {step.who}</span>
                        {step.note ? <span className="block text-xs text-muted-foreground">{step.note}</span> : null}
                        {step.decidedBy ? (
                          <span className="block text-xs">
                            {step.decidedBy}
                            {step.decided ? `, ${step.decided}` : ""}
                            {step.comment ? `: “${step.comment}”` : ""}
                          </span>
                        ) : null}
                      </span>
                      <Badge variant={step.status === "APPROVED" ? "success" : step.status === "PENDING" ? "secondary" : step.status === "REJECTED" ? "destructive" : "outline"}>
                        {APPROVAL_STEP_STATUS_LABELS[step.status] ?? step.status}
                      </Badge>
                    </li>
                  ))}
              </ol>
            </div>
          ))}
        </div>
      ) : null}

      {view.canChange && (view.status === "DRAFT" || view.status === "SUBMITTED" || view.status === "RETURNED") ? <CancelDialog recordId={view.recordId} /> : null}
    </div>
  );
}
