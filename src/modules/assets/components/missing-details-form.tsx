"use client";

import { useRef } from "react";
import { ArrowDown } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/src/components/app/link";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { fillMissingDetails, type FillState } from "@/src/modules/assets/actions/fill-missing-details";
import { DETAIL_KEYS, DETAIL_LABELS, type DetailKey } from "@/src/modules/assets/lib/must-have";

type Row = { id: string; label: string; kind: string; missing: DetailKey[]; currency: string };

const IDLE: FillState = { status: "idle", message: "" };
const selectClass = "h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm max-md:h-11";
/** These can be answered "not known", which is kept apart from blank. */
const CAN_BE_UNKNOWN: readonly DetailKey[] = ["purchaseCost", "purchaseDate", "warranty"];
/** One answer often fits every row. */
const CAN_COPY: readonly DetailKey[] = ["supplier", "purchaseCost", "purchaseDate", "warranty", "department"];

/** One row for each asset, with a box only where something is missing. */
export function MissingDetailsForm({ rows, only, suppliers, departments }: { rows: Row[]; only: DetailKey | null; suppliers: string[]; departments: { id: string; label: string }[] }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useKeepValuesFormAction(async (previous: FillState, formData: FormData) => {
    const result = await fillMissingDetails(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, IDLE);
  const columns = DETAIL_KEYS.filter((key) => (only ? key === only : rows.some((row) => row.missing.includes(key))));

  /** Puts the first answer typed in this column into every box still empty. */
  function copyDown(key: DetailKey) {
    const boxes = [...(form.current?.elements ?? [])].filter((el): el is HTMLInputElement | HTMLSelectElement => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) && el.name.startsWith("v:") && el.name.endsWith(`:${key}`));
    const first = boxes.find((box) => box.value.trim());
    if (!first) return void toast.info(`Fill in one ${DETAIL_LABELS[key].toLowerCase()} first.`);
    for (const box of boxes) {
      if (box.value.trim()) continue;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")!.set!.call(box, first.value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  return (
    <form ref={form} onSubmit={formAction} className="space-y-4" data-testid="missing-details-form">
      <UnsavedFormGuard state={state} />
      <datalist id="missing-suppliers">
        {suppliers.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Asset</th>
              {columns.map((key) => (
                <th key={key} className="px-3 py-2 font-medium">
                  <span className="flex items-center gap-1.5">
                    {DETAIL_LABELS[key]}
                    {CAN_COPY.includes(key) && rows.length > 1 ? (
                      <button type="button" onClick={() => copyDown(key)} className="inline-flex items-center gap-0.5 rounded px-1 py-1 font-medium text-primary hover:underline" aria-label={`Copy the first ${DETAIL_LABELS[key].toLowerCase()} to the empty boxes`}>
                        <ArrowDown className="size-3" aria-hidden />
                        Copy to all
                      </button>
                    ) : null}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b align-top last:border-0" data-testid="missing-row">
                <td className="px-3 py-2">
                  <Link href={`/assets/${row.id}`} className="font-medium text-heading underline-offset-4 hover:underline">
                    {row.label}
                  </Link>
                  {row.kind ? <span className="block text-xs text-muted-foreground">{row.kind}</span> : null}
                  {state.problems?.[row.id] ? (
                    <span role="alert" className="block text-xs text-destructive">
                      {state.problems[row.id]}
                    </span>
                  ) : null}
                </td>
                {columns.map((key) =>
                  row.missing.includes(key) ? (
                    <td key={key} data-label={DETAIL_LABELS[key]} className="px-3 py-2">
                      <Box row={row} detail={key} departments={departments} />
                    </td>
                  ) : (
                    // Nothing to fill in: a dash in the table, no line on a phone card.
                    <td key={key} className="px-3 py-3 text-xs text-muted-foreground before:content-['—']" />
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button type="submit" disabled={pending} className="max-md:h-11 max-md:w-full">
        {pending ? "Saving…" : "Save what I filled in"}
      </Button>
    </form>
  );
}

function Box({ row, detail, departments }: { row: Row; detail: DetailKey; departments: { id: string; label: string }[] }) {
  const name = `v:${row.id}:${detail}`;
  const label = `${DETAIL_LABELS[detail]} of ${row.label}`;
  const unknown = CAN_BE_UNKNOWN.includes(detail) ? (
    <label className="mt-1 flex w-fit items-center gap-1.5 py-1 text-xs text-muted-foreground">
      <input type="checkbox" name={`u:${row.id}:${detail}`} value="1" aria-label={`${label} is not known`} />
      Not known
    </label>
  ) : null;
  if (detail === "department") {
    return (
      <select name={name} defaultValue="" className={selectClass} aria-label={label}>
        <option value="">Choose…</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <Input
        name={name}
        aria-label={label}
        type={detail === "purchaseDate" || detail === "warranty" ? "date" : "text"}
        inputMode={detail === "purchaseCost" ? "decimal" : undefined}
        list={detail === "supplier" ? "missing-suppliers" : undefined}
        placeholder={detail === "purchaseCost" ? row.currency : undefined}
        autoComplete="off"
        className="min-w-32"
      />
      {unknown}
    </>
  );
}
