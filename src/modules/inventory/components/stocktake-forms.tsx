"use client";

import { useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardCheck, RefreshCw, ScanBarcode, Send, Undo2, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SetupProgress } from "@/src/modules/admin/components/setup-progress";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { addFoundItem, decideCount, saveCountSheet, startCount } from "@/src/modules/inventory/actions/manage-stocktakes";
import { FieldError, hintClass, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { VARIANCE_REASON_LABELS, VARIANCE_REASONS } from "@/src/modules/inventory/lib/stocktakes";
import { afterChecks } from "@/src/lib/use-keep-values-form-action";

// ─── Start ──────────────────────────────────────────────────────────────────

export function StartCountForm({ defaultTitle, places, categories, ticked = [] }: { ticked?: string[]; defaultTitle: string; places: { id: string; label: string }[]; categories: { id: string; label: string; depth: number }[] }) {
  const [state, formAction, pending] = useInventoryAction(startCount);
  return (
    <form onSubmit={formAction} className="space-y-4" data-testid="start-count">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="count-title" className={labelClass}>
            Name
          </label>
          <Input id="count-title" name="title" defaultValue={defaultTitle} required />
          <FieldError state={state} name="title" />
        </div>
        <label className="flex items-start gap-2 self-end text-sm">
          <input type="checkbox" name="blind" className="mt-0.5" />
          <span>
            Blind count
            <span className={`${hintClass} block`}>Counters don&apos;t see what the system expects until they finish.</span>
          </span>
        </label>
      </div>
      <fieldset>
        <legend className={labelClass}>Places to count</legend>
        <p className={`${hintClass} mb-2`}>None ticked: every place that holds stock.</p>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {places.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="locationIds" value={p.id} />
              {p.label}
            </label>
          ))}
        </div>
      </fieldset>
      {categories.length ? (
        <details open={ticked.length > 0}>
          <summary className="cursor-pointer text-sm font-medium text-primary">Only some categories</summary>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm" style={{ paddingLeft: `${c.depth * 1}rem` }}>
                <input type="checkbox" name="categoryIds" value={c.id} defaultChecked={ticked.includes(c.id)} />
                {c.label}
              </label>
            ))}
          </div>
          <p className={hintClass}>A category includes its subcategories.</p>
        </details>
      ) : null}
      <div>
        <label htmlFor="count-notes" className={labelClass}>
          Notes
        </label>
        <Textarea id="count-notes" name="notes" rows={2} placeholder="optional" />
      </div>
      <Button type="submit" disabled={pending}>
        <ClipboardCheck data-icon="inline-start" />
        {pending ? "Starting…" : "Start the count"}
      </Button>
    </form>
  );
}

// ─── Count sheet ────────────────────────────────────────────────────────────

type SheetLine = {
  id: string;
  expected: number;
  counted: number | null;
  reason: string | null;
  note: string | null;
  addedDuringCount: boolean;
  countedBy: string | null;
  item: { id: string; name: string; sku: string; barcodes: string[]; unit: { name: string; plural: string | null }; allowsFraction: boolean; selfServe: boolean };
  place: string;
  batch: { number: string; expiresOn: string | null } | null;
};

type Draft = { counted: string; reason: string; note: string };

const fmt = (milli: number | null) => (milli === null ? "" : String(milli / 1000));
const toMilliText = (value: string): number | null => {
  const v = value.replace(/,/g, "").trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
};

/**
 * The count: scan a barcode (or type a code) to jump to its line, enter what
 * is on the shelf, explain any difference, save as you go, then send it for
 * approval. Blind counts hide the expected figure until "Show differences".
 */
export function CountSheet({ stocktakeId, lines, blind, editable }: { stocktakeId: string; lines: SheetLine[]; blind: boolean; editable: boolean }) {
  const [state, formAction, pending] = useInventoryAction(saveCountSheet);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(lines.map((l) => [l.id, { counted: fmt(l.counted), reason: l.reason ?? "", note: l.note ?? "" }])),
  );
  const [reveal, setReveal] = useState(!blind);
  const [filter, setFilter] = useState<"all" | "todo" | "diff">("all");
  const [scan, setScan] = useState("");
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const thenRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(
    () =>
      lines.map((l) => {
        const d = drafts[l.id];
        const counted = toMilliText(d.counted);
        return { line: l, draft: d, counted, diff: counted === null ? null : counted - l.expected };
      }),
    [lines, drafts],
  );
  const shown = rows.filter((r) => (filter === "todo" ? r.counted === null : filter === "diff" ? reveal && r.diff !== null && r.diff !== 0 : true));
  const done = rows.filter((r) => r.counted !== null).length;
  const changed = rows.filter((r) => fmt(r.line.counted) !== r.draft.counted || (r.line.reason ?? "") !== r.draft.reason || (r.line.note ?? "") !== r.draft.note);
  const payload = JSON.stringify(changed.map((r) => ({ lineId: r.line.id, counted: r.draft.counted, reason: r.draft.reason || null, note: r.draft.note || null })));

  const set = (id: string, patch: Partial<Draft>) => setDrafts((cur) => ({ ...cur, [id]: { ...cur[id], ...patch } }));

  function jump() {
    const q = scan.trim().toLowerCase();
    if (!q) return;
    const hits = lines.filter((l) => l.item.sku.toLowerCase() === q || l.item.barcodes.some((b) => b.toLowerCase() === q));
    const target = hits.find((l) => !toMilliText(drafts[l.id].counted)) ?? hits[0] ?? lines.find((l) => l.item.name.toLowerCase().includes(q));
    if (!target) {
      setScanMessage(`Nothing on this count matches "${scan.trim()}". If it is on the shelf, add it below.`);
      return;
    }
    setScanMessage(null);
    setFilter("all");
    setScan("");
    const el = inputs.current.get(target.id);
    el?.scrollIntoView({ block: "center" });
    el?.focus();
    el?.select();
  }

  return (
    <form onSubmit={formAction} className="space-y-3" data-testid="count-sheet">
      <input type="hidden" name="stocktakeId" value={stocktakeId} />
      <input type="hidden" name="entries" value={payload} />
      <input type="hidden" name="then" ref={thenRef} defaultValue="" />

      <div className="flex flex-wrap items-center gap-2">
        {editable ? (
          <div className="relative min-w-64 flex-1">
            <ScanBarcode className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  jump();
                }
              }}
              className="pl-9"
              aria-label="Scan or type a code to find its line"
              placeholder="Scan a barcode or type a code, then Enter"
            />
          </div>
        ) : null}
        <div className="flex gap-1 text-sm" role="group" aria-label="Show lines">
          {(
            [
              ["all", `All ${rows.length}`],
              ["todo", `To count ${rows.length - done}`],
              ...(reveal ? ([["diff", `Differences ${rows.filter((r) => r.diff !== null && r.diff !== 0).length}`]] as const) : []),
            ] as const
          ).map(([key, label]) => (
            <Button key={key} type="button" size="sm" variant={filter === key ? "default" : "outline"} onClick={() => setFilter(key as typeof filter)}>
              {label}
            </Button>
          ))}
        </div>
        {blind && !reveal ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setReveal(true)}>
            Show differences
          </Button>
        ) : null}
      </div>
      {scanMessage ? <p className="text-sm text-warning-ink">{scanMessage}</p> : null}

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="phone-cards w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 font-medium">Place</th>
              {reveal ? <th className="px-3 py-2 text-right font-medium">Expected</th> : null}
              <th className="px-3 py-2 font-medium">Counted</th>
              {reveal ? <th className="px-3 py-2 text-right font-medium">Difference</th> : null}
              {reveal ? <th className="px-3 py-2 font-medium">Why</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map(({ line, draft, diff }) => (
              <tr key={line.id} data-testid="count-line" className={diff !== null && diff !== 0 && reveal ? "bg-warning-bg/40" : undefined}>
                <td className="px-3 py-2">
                  <span className="font-medium">{line.item.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {line.item.sku}
                    {line.batch ? ` · batch ${line.batch.number}${line.batch.expiresOn ? `, exp. ${line.batch.expiresOn}` : ""}` : ""}
                    {line.addedDuringCount ? " · found during the count" : ""}
                  </span>
                </td>
                <td data-label="Place" className="px-3 py-2 text-xs">{line.place}</td>
                {reveal ? <td data-label="Expected" className="px-3 py-2 text-right tabular-nums">{quantityLabel(line.expected / 1000, line.item.unit)}</td> : null}
                <td data-label="Counted" className="px-3 py-2">
                  <Input
                    ref={(el) => {
                      if (el) inputs.current.set(line.id, el);
                      else inputs.current.delete(line.id);
                    }}
                    value={draft.counted}
                    onChange={(e) => {
                      const counted = e.target.value;
                      const now = toMilliText(counted);
                      const fewer = now !== null && now < line.expected;
                      // Things staff just take are used up between counts: no reason to choose.
                      const reason = line.item.selfServe && fewer && !draft.reason ? "USED" : draft.reason === "USED" && !fewer ? "" : draft.reason;
                      set(line.id, { counted, reason });
                    }}
                    inputMode="decimal"
                    disabled={!editable}
                    className="w-24"
                    aria-label={`Counted ${line.item.name} at ${line.place}`}
                  />
                </td>
                {reveal ? (
                  <td data-label="Difference" className={`px-3 py-2 text-right font-medium tabular-nums ${diff === null || diff === 0 ? "text-muted-foreground" : diff > 0 ? "text-success" : "text-destructive"}`}>
                    {diff === null ? "—" : diff === 0 ? "0" : `${diff > 0 ? "+" : "−"}${Math.abs(diff) / 1000}`}
                  </td>
                ) : null}
                {reveal ? (
                  <td data-label="Why" className="px-3 py-2">
                    {diff !== null && diff !== 0 ? (
                      <div className="flex flex-col gap-1">
                        <select
                          value={draft.reason}
                          onChange={(e) => set(line.id, { reason: e.target.value })}
                          disabled={!editable}
                          className={`${selectClass} min-w-48`}
                          aria-label={`Why ${line.item.name} differs`}
                        >
                          <option value="">Choose…</option>
                          {VARIANCE_REASONS.filter((r) => r !== "USED" || r === draft.reason || (line.item.selfServe && diff < 0)).map((r) => (
                            <option key={r} value={r}>
                              {VARIANCE_REASON_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        {draft.reason === "OTHER" || draft.note ? (
                          <Input value={draft.note} onChange={(e) => set(line.id, { note: e.target.value })} disabled={!editable} placeholder="Note" aria-label={`Note for ${line.item.name}`} />
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing to show here.</p> : null}
      </div>

      {editable ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={pending} onClick={() => thenRef.current && (thenRef.current.value = "")}>
            {pending ? "Saving…" : changed.length ? `Save ${changed.length} change${changed.length === 1 ? "" : "s"}` : "Save"}
          </Button>
          <Button
            type="submit"
            disabled={pending}
            onClick={(e) => {
              if (!reveal) {
                e.preventDefault();
                setReveal(true);
                setFilter("diff");
                return;
              }
              if (thenRef.current) thenRef.current.value = "submit";
            }}
          >
            <Send data-icon="inline-start" />
            {reveal ? "Save and send for approval" : "Finish counting"}
          </Button>
          <div className="min-w-40 space-y-1" data-testid="count-progress">
            <span className="text-sm text-muted-foreground">{done === rows.length ? "Everything counted" : `${done} of ${rows.length} counted`}</span>
            <SetupProgress done={done} total={rows.length} label="Counting" />
          </div>
          <FieldError state={state} name="lines" />
        </div>
      ) : null}
    </form>
  );
}

// ─── Found an item ──────────────────────────────────────────────────────────

export function AddFoundItemForm({
  stocktakeId,
  items,
  places,
}: {
  stocktakeId: string;
  items: { id: string; label: string; tracksBatches: boolean; batches: { id: string; label: string }[] }[];
  places: { id: string; label: string }[];
}) {
  const [itemId, setItemId] = useState("");
  const [state, formAction, pending] = useInventoryAction(addFoundItem, () => setItemId(""));
  const item = items.find((i) => i.id === itemId);
  return (
    <form onSubmit={formAction} className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_auto_auto_auto] sm:items-end" data-testid="add-found">
      <input type="hidden" name="stocktakeId" value={stocktakeId} />
      <div>
        <label htmlFor="found-item" className={labelClass}>
          Item found
        </label>
        <select id="found-item" name="itemId" value={itemId} onChange={(e) => setItemId(e.target.value)} className={selectClass} required>
          <option value="">Choose…</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="found-place" className={labelClass}>
          Where
        </label>
        <select id="found-place" name="locationId" className={selectClass} required defaultValue={places[0]?.id}>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      {item?.tracksBatches ? (
        <div>
          <label htmlFor="found-batch" className={labelClass}>
            Batch
          </label>
          <select id="found-batch" name="batchId" className={selectClass} required>
            <option value="">Choose…</option>
            {item.batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <span />
      )}
      <div className="w-24">
        <label htmlFor="found-count" className={labelClass}>
          Counted
        </label>
        <Input id="found-count" name="counted" inputMode="decimal" required />
        <FieldError state={state} name="counted" />
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        Add
      </Button>
    </form>
  );
}

// ─── Decisions ──────────────────────────────────────────────────────────────

function DecisionButton({
  stocktakeId,
  decision,
  label,
  icon: Icon,
  variant = "outline",
  confirm,
  needsNote,
  notePlaceholder,
}: {
  stocktakeId: string;
  decision: "approve" | "reopen" | "refresh" | "cancel";
  label: string;
  icon: typeof CheckCircle2;
  variant?: "default" | "outline" | "destructive" | "ghost";
  confirm?: { title: string; description: string; tone?: "default" | "destructive" };
  needsNote?: boolean;
  notePlaceholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useInventoryAction(decideCount);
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
      <input type="hidden" name="stocktakeId" value={stocktakeId} />
      <input type="hidden" name="decision" value={decision} />
      {needsNote ? (
        <div className="min-w-64 flex-1">
          <Input name="note" autoFocus required={decision === "cancel"} placeholder={notePlaceholder} aria-label={notePlaceholder} />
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

export function CountDecisions({
  stocktakeId,
  number,
  status,
  stale,
  canApprove,
  canCount,
  selfApproval,
  changes,
}: {
  stocktakeId: string;
  number: string;
  status: string;
  stale: number;
  canApprove: boolean;
  canCount: boolean;
  selfApproval: boolean;
  changes: number;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {status === "SUBMITTED" && canApprove ? (
        <DecisionButton
          stocktakeId={stocktakeId}
          decision="approve"
          label="Approve"
          icon={CheckCircle2}
          variant="default"
          confirm={{
            title: `Approve ${number}?`,
            description: `${changes ? `Stock is set to what was counted on ${changes} line${changes === 1 ? "" : "s"}, in one movement.` : "Everything matched; stock does not change."}${selfApproval ? " You also sent this count; your name is recorded on both." : ""}`,
          }}
        />
      ) : null}
      {stale > 0 && (canApprove || canCount) ? (
        <DecisionButton
          stocktakeId={stocktakeId}
          decision="refresh"
          label={`Count ${stale} moved line${stale === 1 ? "" : "s"} again`}
          icon={RefreshCw}
          confirm={{ title: "Count those lines again?", description: "Their expected figure becomes today's stock and their counts are cleared. The count goes back to counting." }}
        />
      ) : null}
      {status === "SUBMITTED" && (canApprove || canCount) ? (
        <DecisionButton stocktakeId={stocktakeId} decision="reopen" label="Back to counting" icon={Undo2} needsNote notePlaceholder="What to check (optional)" />
      ) : null}
      {(status === "COUNTING" || status === "SUBMITTED") && (canCount || canApprove) ? (
        <DecisionButton stocktakeId={stocktakeId} decision="cancel" label="Cancel the count" icon={XCircle} variant="ghost" needsNote notePlaceholder="Why it is being cancelled" />
      ) : null}
    </div>
  );
}
