"use client";

import { useState } from "react";
import { CheckCircle2, PackageCheck, PackageMinus, Plus, Send, Trash2, Undo2, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { askForStock, closeStockRequest, decideStockRequest, holdStockForRequest, issueStockRequest } from "@/src/modules/inventory/actions/manage-requests";
import { FieldError, hintClass, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { afterChecks } from "@/src/lib/use-keep-values-form-action";

// ─── Ask ─────────────────────────────────────────────────────────────────────

type ItemOption = { id: string; label: string; unit: string; available: string };
type Row = { key: number; itemId: string; quantity: string };

export function AskForStockForm({ items, places, initialItemId }: { items: ItemOption[]; places: { id: string; label: string }[]; initialItemId?: string | null }) {
  const [state, formAction, pending] = useInventoryAction(askForStock);
  const [rows, setRows] = useState<Row[]>([{ key: 1, itemId: initialItemId && items.some((i) => i.id === initialItemId) ? initialItemId : "", quantity: "1" }]);
  const [next, setNext] = useState(2);
  const update = (key: number, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const chosen = new Set(rows.map((r) => r.itemId).filter(Boolean));
  const lines = rows.filter((r) => r.itemId).map((r) => ({ itemId: r.itemId, quantity: r.quantity }));

  return (
    <form onSubmit={formAction} className="space-y-5" data-testid="ask-for-stock">
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">What you need</legend>
        {rows.map((row, index) => {
          const item = items.find((i) => i.id === row.itemId);
          return (
            <div key={row.key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-end" data-testid="ask-row">
              <div>
                <label htmlFor={`ask-item-${row.key}`} className={labelClass}>
                  Item {rows.length > 1 ? index + 1 : ""}
                </label>
                <select id={`ask-item-${row.key}`} value={row.itemId} onChange={(e) => update(row.key, { itemId: e.target.value })} className={selectClass} required={index === 0}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {items.map((i) => (
                    <option key={i.id} value={i.id} disabled={chosen.has(i.id) && i.id !== row.itemId}>
                      {i.label}
                    </option>
                  ))}
                </select>
                {item ? <p className={hintClass}>{Number(item.available) > 0 ? `${Number(item.available).toLocaleString("en-TT")} ${item.unit.toLowerCase()} available now` : "None available now: it waits for stock once approved"}</p> : null}
              </div>
              <div>
                <label htmlFor={`ask-qty-${row.key}`} className={labelClass}>
                  How many{item ? ` (${item.unit.toLowerCase()})` : ""}
                </label>
                <Input id={`ask-qty-${row.key}`} inputMode="decimal" value={row.quantity} onChange={(e) => update(row.key, { quantity: e.target.value })} aria-label={item ? `How many ${item.label}` : "How many"} />
              </div>
              {rows.length > 1 ? (
                <Button type="button" variant="ghost" size="icon" aria-label="Remove this item" onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}>
                  <Trash2 />
                </Button>
              ) : (
                <span />
              )}
            </div>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setRows((all) => [...all, { key: next, itemId: "", quantity: "1" }]);
            setNext(next + 1);
          }}
          disabled={rows.length >= 50}
        >
          <Plus data-icon="inline-start" />
          Another item
        </Button>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ask-place" className={labelClass}>
            Collect from
          </label>
          <select id="ask-place" name="locationId" defaultValue="" className={selectClass}>
            <option value="">Anywhere that has it</option>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ask-needed" className={labelClass}>
            Needed by (optional)
          </label>
          <Input id="ask-needed" name="neededBy" type="date" />
          <FieldError state={state} name="neededBy" />
        </div>
      </div>
      <div>
        <label htmlFor="ask-reason" className={labelClass}>
          What it is for (optional)
        </label>
        <Textarea id="ask-reason" name="reason" rows={2} maxLength={500} placeholder="e.g. The printer in Accounts is out of toner" />
      </div>
      <Button type="submit" disabled={pending || lines.length === 0}>
        <Send data-icon="inline-start" />
        {pending ? "Sending…" : "Send the request"}
      </Button>
    </form>
  );
}

// ─── Decide, hold, issue, withdraw, close ───────────────────────────────────

type Kind = "approve" | "decline" | "hold" | "issue" | "withdraw" | "close";
const ACTION = { approve: decideStockRequest, decline: decideStockRequest, hold: holdStockForRequest, issue: issueStockRequest, withdraw: closeStockRequest, close: closeStockRequest } as const;

function RequestButton({
  requestId,
  kind,
  label,
  icon: Icon,
  variant = "outline",
  confirm,
  needsNote,
  notePlaceholder,
}: {
  requestId: string;
  kind: Kind;
  label: string;
  icon: typeof CheckCircle2;
  variant?: "default" | "outline" | "destructive" | "ghost";
  confirm?: { title: string; description: string; tone?: "default" | "destructive" };
  needsNote?: boolean;
  notePlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useInventoryAction(ACTION[kind]);
  const confirmSubmit = useConfirmSubmit();
  if (needsNote && !open) {
    return (
      <Button type="button" variant={variant} onClick={() => setOpen(true)}>
        <Icon data-icon="inline-start" />
        {label}
      </Button>
    );
  }
  return (
    <form
      onSubmit={
        confirm
          ? afterChecks(confirmSubmit.handler({ title: confirm.title, description: confirm.description, confirmLabel: label, tone: confirm.tone ?? "default" }), formAction)
          : formAction
      }
      className={needsNote ? "flex w-full flex-wrap items-start gap-2" : undefined}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="requestId" value={requestId} />
      {kind === "approve" || kind === "decline" ? <input type="hidden" name="decision" value={kind} /> : null}
      {kind === "withdraw" || kind === "close" ? <input type="hidden" name="mode" value={kind} /> : null}
      {needsNote ? (
        <div className="min-w-64 flex-1">
          <Input name="note" autoFocus required placeholder={notePlaceholder} aria-label={notePlaceholder} />
          <FieldError state={state} name="note" />
        </div>
      ) : null}
      <Button type="submit" variant={variant} disabled={pending}>
        <Icon data-icon="inline-start" />
        {pending ? "Working…" : label}
      </Button>
      {needsNote ? (
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Back
        </Button>
      ) : null}
    </form>
  );
}

export function RequestActions({
  requestId,
  number,
  forName,
  may,
}: {
  requestId: string;
  number: string;
  forName: string;
  may: { decide: boolean; issue: boolean; hold: boolean; withdraw: boolean; close: boolean };
}) {
  if (!Object.values(may).some(Boolean)) return null;
  return (
    <div className="flex flex-wrap items-start gap-2" data-testid="request-actions">
      {may.decide ? <RequestButton requestId={requestId} kind="approve" label="Approve" icon={CheckCircle2} variant="default" /> : null}
      {may.decide ? <RequestButton requestId={requestId} kind="decline" label="Decline" icon={XCircle} needsNote notePlaceholder="Why it is declined" /> : null}
      {may.issue ? (
        <RequestButton
          requestId={requestId}
          kind="issue"
          label="Issue"
          icon={PackageMinus}
          variant="default"
          confirm={{ title: `Issue ${number} to ${forName}?`, description: "What is held for it is given out now, in one movement. Anything still waiting stays open." }}
        />
      ) : null}
      {may.hold ? <RequestButton requestId={requestId} kind="hold" label="Hold what has come in" icon={PackageCheck} /> : null}
      {may.withdraw ? (
        <RequestButton
          requestId={requestId}
          kind="withdraw"
          label="Withdraw"
          icon={Undo2}
          variant="ghost"
          confirm={{ title: `Withdraw ${number}?`, description: "Anything held for it goes back on the shelf.", tone: "destructive" }}
        />
      ) : null}
      {may.close ? <RequestButton requestId={requestId} kind="close" label="Close the rest" icon={XCircle} variant="ghost" needsNote notePlaceholder="Why the rest is closed" /> : null}
    </div>
  );
}
