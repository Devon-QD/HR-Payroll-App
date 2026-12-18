"use client";

import { useActionState, useState } from "react";
import { Check, ClipboardCheck, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  cancelCount,
  decideCount,
  saveCount,
  startCount,
  type CountFormState,
} from "@/src/modules/consumables/actions/manage-counts";
import { ColourDot } from "@/src/modules/consumables/components/consumables-ui";
import type { CountDetail } from "@/src/modules/consumables/data/get-counts";
import { COUNT_REASONS, countDifference } from "@/src/modules/consumables/lib/count-rules";

const initial: CountFormState = { status: "idle", message: "" };

function useCountAction(action: (s: CountFormState, f: FormData) => Promise<CountFormState>) {
  return useActionState(async (prev: CountFormState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, initial);
}

export function StartCountForm({ stores }: { stores: { locationId: string; name: string }[] }) {
  const [, formAction, pending] = useCountAction(startCount);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div>
        <label htmlFor="count-store" className="mb-1 block text-[0.8125rem] font-medium">
          Count a store
        </label>
        <select id="count-store" name="locationId" className="h-9 min-w-56 rounded-md border border-input bg-card px-3 text-sm" defaultValue={stores[0]?.locationId}>
          {stores.map((s) => (
            <option key={s.locationId} value={s.locationId}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" disabled={pending || stores.length === 0}>
        <ClipboardCheck data-icon="inline-start" />
        {pending ? "Starting…" : "Start count"}
      </Button>
    </form>
  );
}

/** The count sheet: type what is on the shelf; differences need a reason. Shelf order, so it can be done walking round. */
export function CountSheet({ count, canEdit }: { count: CountDetail; canEdit: boolean }) {
  const [values, setValues] = useState<Record<string, { counted: string; reason: string }>>(() =>
    Object.fromEntries(count.lines.map((l) => [l.id, { counted: l.counted === null ? "" : String(l.counted), reason: l.reason ?? "" }])),
  );
  const [showExpected, setShowExpected] = useState(true);
  const [, formAction, pending] = useCountAction(saveCount);
  const editable = canEdit && count.status === "OPEN";
  const done = Object.values(values).filter((v) => v.counted !== "").length;
  const sorted = [...count.lines].sort((a, b) => (a.shelf ?? "~").localeCompare(b.shelf ?? "~") || a.name.localeCompare(b.name));

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="countId" value={count.id} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">
          {done} of {count.lines.length} counted
        </span>
        {editable ? (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showExpected} onChange={(e) => setShowExpected(e.target.checked)} /> Show what the system expects
          </label>
        ) : null}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left font-medium">Shelf</th>
              <th className="px-3 py-2 text-left font-medium">Item</th>
              {showExpected || !editable ? <th className="px-3 py-2 text-right font-medium">Expected</th> : null}
              <th className="px-3 py-2 text-right font-medium">Counted</th>
              <th className="px-3 py-2 text-right font-medium">Difference</th>
              <th className="px-3 py-2 text-left font-medium">Reason</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((line) => {
              const v = values[line.id];
              const counted = v.counted === "" ? null : Number(v.counted);
              const diff = countDifference(line.expected, counted);
              return (
                <tr key={line.id} className={cn("border-b border-border last:border-0", diff !== 0 && "bg-warning-bg/40")}>
                  <td className="px-3 py-2 text-muted-foreground">{line.shelf ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <ColourDot colour={line.colour} />
                      {line.name}
                    </span>
                    <span className="text-xs text-muted-foreground">{[line.partNumber, line.category].filter(Boolean).join(" · ")}</span>
                  </td>
                  {showExpected || !editable ? <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{line.expected}</td> : null}
                  <td className="px-3 py-2 text-right">
                    {editable ? (
                      <input
                        name={`counted.${line.id}`}
                        aria-label={`Counted ${line.name}`}
                        inputMode="numeric"
                        className="h-8 w-20 rounded-md border border-input bg-card px-2 text-right tabular-nums"
                        value={v.counted}
                        onChange={(e) => setValues((c) => ({ ...c, [line.id]: { ...v, counted: e.target.value.replace(/\D/g, "") } }))}
                      />
                    ) : (
                      <span className="tabular-nums">{line.counted ?? "—"}</span>
                    )}
                  </td>
                  <td className={cn("px-3 py-2 text-right font-semibold tabular-nums", diff > 0 && "text-success", diff < 0 && "text-destructive")}>
                    {counted === null ? "" : diff === 0 ? "✓" : diff > 0 ? `+${diff}` : diff}
                  </td>
                  <td className="px-3 py-2">
                    {editable ? (
                      diff !== 0 ? (
                        <select
                          name={`reason.${line.id}`}
                          aria-label={`Reason for ${line.name}`}
                          className={cn("h-8 rounded-md border border-input bg-card px-2", !v.reason && "border-warning")}
                          value={v.reason}
                          onChange={(e) => setValues((c) => ({ ...c, [line.id]: { ...v, reason: e.target.value } }))}
                        >
                          <option value="">Why?</option>
                          {COUNT_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input type="hidden" name={`reason.${line.id}`} value="" />
                      )
                    ) : (
                      <span className="text-muted-foreground">{line.reason ?? ""}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editable ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
            Save progress
          </Button>
          <Button type="submit" name="intent" value="submit" disabled={pending || done < count.lines.length}>
            Send for approval
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function DecideCountForm({ countId, corrections }: { countId: string; corrections: number }) {
  const [, formAction, pending] = useCountAction(decideCount);
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="countId" value={countId} />
      <p className="text-sm text-muted-foreground">
        {corrections
          ? `Approving corrects ${corrections} line${corrections === 1 ? "" : "s"} to what was counted.`
          : "Everything matched; approving just closes the count."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approve" variant="success" disabled={pending}>
          <Check data-icon="inline-start" />
          Approve
        </Button>
        <Button type="submit" name="decision" value="return" variant="outline" disabled={pending}>
          <Undo2 data-icon="inline-start" />
          Send back to check
        </Button>
      </div>
    </form>
  );
}

export function CancelCountButton({ countId }: { countId: string }) {
  const [, formAction, pending] = useCountAction(cancelCount);
  return (
    <form action={formAction}>
      <input type="hidden" name="countId" value={countId} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        Cancel count
      </Button>
    </form>
  );
}
