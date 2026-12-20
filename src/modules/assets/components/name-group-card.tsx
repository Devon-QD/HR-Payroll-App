"use client";

import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { applyNameSpelling, keepNamesApart, type TidyNamesState } from "@/src/modules/assets/actions/tidy-model-names";
import type { NameGroup } from "@/src/modules/assets/lib/name-groups";
import { modelKey, tidyName } from "@/src/modules/assets/lib/model-names";
import { normalizeModel } from "@/src/modules/inventory/lib/fits";

const idle: TidyNamesState = { status: "idle", message: "" };

/** Toasts come from the result: a tidied group leaves the refreshed page before an effect could run. */
function useTidyAction(action: (s: TidyNamesState, f: FormData) => Promise<TidyNamesState>) {
  return useKeepValuesFormAction(async (previous: TidyNamesState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, idle);
}

/**
 * One name written several ways: pick the spelling to keep (or type a
 * better one), tick the spellings that are really this name, and apply.
 * Spellings that are certainly the same name start ticked; ones that only
 * look alike start unticked, because "M404" and "M405" are two printers.
 */
export function NameGroupCard({ group }: { group: NameGroup }) {
  // Radio group name: the signature holds separators a form field name can't carry.
  const radioName = `keep-${useId()}`;
  const [keep, setKeep] = useState(group.spellings[0].value);
  const [custom, setCustom] = useState("");
  const target = tidyName(custom) ?? keep;
  const keyOf = useMemo(
    () => (value: string) => (group.field === "modelName" ? modelKey(value, group.makeLabel) : normalizeModel(value)),
    [group.field, group.makeLabel],
  );
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(group.spellings.filter((s) => keyOf(s.value) === keyOf(group.spellings[0].value)).map((s) => s.value)),
  );
  const [, applyAction, applying] = useTidyAction(applyNameSpelling);
  const [, apartAction, parting] = useTidyAction(keepNamesApart);

  const changing = group.spellings.filter((s) => ticked.has(s.value) && s.value !== target);
  const assets = changing.reduce((n, s) => n + s.count, 0);
  const what = group.field === "manufacturer" ? "make" : "model";
  const show = (value: string) => (value === value.trim() && !/\s{2}/.test(value) ? value : `"${value}"`);

  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid="name-group" data-kind={group.kind}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {group.makeLabel ? <span className="text-muted-foreground">{group.makeLabel} · </span> : null}
          {group.spellings[0].value}
        </h3>
        <span className={`text-xs ${group.kind === "same" ? "text-muted-foreground" : "text-warning-ink"}`}>
          {group.kind === "same" ? "Same name, written differently" : "Look alike: check before joining"} · {group.total} assets
        </span>
      </header>

      <form onSubmit={applyAction} className="space-y-3">
        <input type="hidden" name="field" value={group.field} />
        <input type="hidden" name="keep" value={keep} />
        {group.field === "modelName" ? <input type="hidden" name="makes" value={JSON.stringify(group.makes)} /> : null}
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-24 pb-1 font-normal">Keep</th>
              <th className="pb-1 font-normal">Spelling</th>
              <th className="w-24 pb-1 text-right font-normal">Assets</th>
              <th className="w-28 pb-1 text-right font-normal">Change it</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {group.spellings.map((s) => {
              const kept = !tidyName(custom) && s.value === keep;
              return (
                <tr key={s.value} data-testid="name-spelling">
                  <td className="py-1.5">
                    <input
                      type="radio"
                      name={radioName}
                      checked={kept}
                      onChange={() => {
                        setKeep(s.value);
                        setCustom("");
                      }}
                      aria-label={`Keep ${s.value}`}
                      className="size-4"
                    />
                  </td>
                  <td className="py-1.5 font-mono text-xs">{show(s.value)}</td>
                  <td className="py-1.5 text-right tabular-nums">{s.count}</td>
                  <td className="py-1.5 text-right">
                    {s.value === target ? (
                      <span className="text-xs text-muted-foreground">Kept</span>
                    ) : (
                      <input
                        type="checkbox"
                        name="change"
                        value={s.value}
                        checked={ticked.has(s.value)}
                        onChange={(event) => {
                          const next = new Set(ticked);
                          if (event.target.checked) next.add(s.value);
                          else next.delete(s.value);
                          setTicked(next);
                        }}
                        aria-label={`Change ${s.value}`}
                        className="size-4"
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <label className="grid gap-1 text-xs text-muted-foreground sm:max-w-sm">
          Or write the {what} a better way
          <Input
            name="customSpelling"
            value={custom}
            onChange={(event) => {
              setCustom(event.target.value);
              // A spelling typed here replaces the one picked, so that one changes too.
              if (tidyName(event.target.value) && !ticked.has(keep)) setTicked(new Set([...ticked, keep]));
            }}
            placeholder={`e.g. ${group.spellings[0].value}`}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={applying || changing.length === 0} data-testid="name-apply">
            {applying ? "Saving…" : changing.length === 0 ? "Tick a spelling to change" : `Write ${assets} asset${assets === 1 ? "" : "s"} as "${target}"`}
          </Button>
          <span className="text-xs text-muted-foreground">Each asset&apos;s history records the old spelling. Toner and stock fits follow.</span>
        </div>
      </form>

      {group.kind === "close" ? (
        <form onSubmit={apartAction}>
          <input type="hidden" name="signature" value={group.signature} />
          <Button type="submit" size="sm" variant="outline" disabled={parting} data-testid="name-keep-apart">
            {parting ? "Saving…" : "These are different names"}
          </Button>
        </form>
      ) : null}
    </article>
  );
}
