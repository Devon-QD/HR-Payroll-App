"use client";

import { useState, useTransition } from "react";
import { Lightbulb, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { applyRegisterSuggestions } from "@/src/modules/assets/actions/save-register-kinds";
import type { RegisterKindsView } from "@/src/modules/assets/data/get-register-kinds";
import { kindsOfRegister, type RegisterKind, type RegisterKindLine, type RegisterKindsInput, type RegisterSuggestion } from "@/src/modules/assets/lib/register-kinds";
import { COUNT_EVERY, COUNT_KIND_LABELS, COUNT_KINDS, everyText, type CountKind } from "@/src/modules/assets/lib/count-due";
import { ISSUE_STYLE_LABELS, ISSUE_STYLES, type IssueStyle } from "@/src/modules/inventory/lib/issue-style";

const OWN_RECORD = "Each has its own record";
const HOW: Record<IssueStyle, string> = { SELF_SERVE: "Staff take it, you count", RECORDED: "Record who gets it" };
const selectClass = "flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm";

const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

function HowPill({ kind }: { kind: RegisterKindLine }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
        !kind.style ? "bg-primary/10 text-primary" : kind.style === "SELF_SERVE" ? "bg-success-bg text-success" : "bg-info-bg text-foreground",
      )}
    >
      {kind.style ? (kind.mixed ? "Different for some" : HOW[kind.style]) : OWN_RECORD}
    </span>
  );
}

const detail = (kind: RegisterKindLine) =>
  [many(kind.total, kind.style ? "item" : "asset"), ...(kind.inside ? [`${many(kind.inside, "kind")} inside`] : [])].join(" · ");

/** On the card: what belongs to the register and how each kind is tracked. */
export function RegisterKindsList({ registerId, kinds }: { registerId: string; kinds: RegisterKindsView }) {
  const lines = [...kindsOfRegister(registerId, kinds.equipment), ...kindsOfRegister(registerId, kinds.supplies)];
  const [first, rest] = [lines.slice(0, 5), lines.slice(5)];
  const row = (kind: RegisterKindLine) => (
    <li key={kind.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className="min-w-0 flex-1 basis-36">
        <span className="block break-words">{kind.name}</span>
        <span className="block text-xs text-muted-foreground">{detail(kind)}</span>
      </span>
      <HowPill kind={kind} />
    </li>
  );
  return (
    <section className="border-b border-border px-4 py-3 text-sm" aria-label="What belongs here" data-testid="register-kinds">
      <h3 className="font-medium text-heading">What belongs here</h3>
      <ul className="divide-y divide-border">{first.map(row)}</ul>
      {rest.length > 0 ? (
        <details>
          <summary className="cursor-pointer py-1 text-xs text-muted-foreground underline underline-offset-2">Show {rest.length} more</summary>
          <ul className="divide-y divide-border">{rest.map(row)}</ul>
        </details>
      ) : null}
    </section>
  );
}

export type KindChoice = { equipment: string[]; supplies: string[]; styles: Record<string, IssueStyle>; every: Record<CountKind, number> };

export const openKindChoice = (registerId: string, kinds: RegisterKindsView): KindChoice => ({
  equipment: kindsOfRegister(registerId, kinds.equipment).map((kind) => kind.id),
  supplies: kindsOfRegister(registerId, kinds.supplies).map((kind) => kind.id),
  styles: {},
  every: kinds.every[registerId]!,
});

/** What to save, or null when nothing about the kinds was changed. */
export function kindChanges(registerId: string, chosen: KindChoice, kinds: RegisterKindsView): RegisterKindsInput | null {
  const before = openKindChoice(registerId, kinds);
  const diff = (was: string[], now: string[]) => ({ add: now.filter((id) => !was.includes(id)), remove: was.filter((id) => !now.includes(id)) });
  const equipment = diff(before.equipment, chosen.equipment);
  const supplies = diff(before.supplies, chosen.supplies);
  const styles = Object.entries(chosen.styles)
    .filter(([id, style]) => chosen.supplies.includes(id) && kinds.supplies.find((kind) => kind.id === id)?.style !== style)
    .map(([id, style]) => ({ id, style }));
  const touched = [...equipment.add, ...equipment.remove, ...supplies.add, ...supplies.remove];
  const every = Object.fromEntries(COUNT_KINDS.filter((kind) => chosen.every[kind] !== before.every[kind]).map((kind) => [kind, chosen.every[kind]]));
  if (touched.length + styles.length + Object.keys(every).length === 0) return null;
  const all = [...kinds.equipment, ...kinds.supplies];
  return { registerId, equipment, supplies: { ...supplies, styles }, seen: Object.fromEntries(touched.map((id) => [id, all.find((kind) => kind.id === id)?.registerId ?? null])), every };
}

function KindPicker({
  title,
  help,
  addLabel,
  emptyText,
  unit,
  registerId,
  registers,
  all,
  ids,
  setIds,
  children,
}: {
  title: string;
  help: string;
  addLabel: string;
  emptyText: string;
  unit: string;
  registerId: string;
  registers: ReadonlyArray<{ id: string; name: string }>;
  all: RegisterKind[];
  ids: string[];
  setIds: (next: string[]) => void;
  children?: (kind: RegisterKind) => React.ReactNode;
}) {
  const nameOf = (id: string | null) => registers.find((register) => register.id === id)?.name ?? "another register";
  const lines = new Map(kindsOfRegister(registerId, all).map((line) => [line.id, line]));
  // A kind that already comes with a listed one is not offered again.
  const covered = (kind: RegisterKind): boolean => {
    const parent = all.find((one) => one.id === kind.parentId);
    return Boolean(parent && kind.registerId === parent.registerId && (ids.includes(parent.id) || covered(parent)));
  };
  const free = all.filter((kind) => !ids.includes(kind.id) && !covered(kind));
  const none = free.filter((kind) => !kind.registerId || kind.registerId === registerId);
  const elsewhere = free.filter((kind) => !none.includes(kind));
  const inside = (kind: RegisterKind) => {
    const parent = all.find((one) => one.id === kind.parentId);
    return parent ? `${kind.name} (${parent.name})` : kind.name;
  };
  return (
    <section>
      <h4 className="text-sm font-semibold text-heading">{title}</h4>
      {ids.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">
          {ids.map((id) => {
            const kind = all.find((one) => one.id === id);
            if (!kind) return null;
            const line = lines.get(id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2" data-testid="register-kind-line">
                <span className="min-w-0 flex-1 basis-32 text-sm">
                  <span className="block font-medium break-words">{kind.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {line ? detail(line) : kind.registerId ? `Moves here from ${nameOf(kind.registerId)}${kind.count ? `, with ${many(kind.count, unit)}` : ""}` : "New here"}
                  </span>
                </span>
                {children?.(kind)}
                <Button type="button" size="icon" variant="ghost" aria-label={`Take ${kind.name} out of this register`} onClick={() => setIds(ids.filter((other) => other !== id))}>
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <select aria-label={addLabel} className={cn(selectClass, "mt-2")} value="" onChange={(event) => (event.target.value ? setIds([...ids, event.target.value]) : undefined)}>
        <option value="">{addLabel}…</option>
        {none.length ? (
          <optgroup label="In no register">
            {none.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {inside(kind)}
              </option>
            ))}
          </optgroup>
        ) : null}
        {elsewhere.length ? (
          <optgroup label="Move from another register">
            {elsewhere.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {`${inside(kind)} · now in ${nameOf(kind.registerId)}`}
              </option>
            ))}
          </optgroup>
        ) : null}
      </select>
      <p className="mt-1.5 text-xs text-muted-foreground">{help}</p>
    </section>
  );
}

/** In the panel: choose the kinds, and how each kind of supplies is given out. */
export function RegisterKindsEditor({
  registerId,
  registers,
  kinds,
  chosen,
  setChosen,
}: {
  registerId: string;
  registers: ReadonlyArray<{ id: string; name: string }>;
  kinds: RegisterKindsView;
  chosen: KindChoice;
  setChosen: (next: KindChoice) => void;
}) {
  if (!kinds.canChangeEquipment) return null;
  return (
    <section className="space-y-4" aria-label="What belongs here" data-testid="register-kinds-editor">
      <h3 className="font-semibold text-heading">What belongs here</h3>
      <KindPicker
        title="Equipment"
        help={`${OWN_RECORD}: who has it, where it is and its history.`}
        addLabel="Add a kind of equipment"
        emptyText="No equipment"
        unit="asset"
        registerId={registerId}
        registers={registers}
        all={kinds.equipment}
        ids={chosen.equipment}
        setIds={(equipment) => setChosen({ ...chosen, equipment })}
      />
      {kinds.canChangeSupplies ? (
        <KindPicker
          title="Supplies"
          help="Counted by quantity. For pens and paper, staff just take it and a count shows what was used."
          addLabel="Add a kind of supplies"
          emptyText="No supplies"
          unit="item"
          registerId={registerId}
          registers={registers}
          all={kinds.supplies}
          ids={chosen.supplies}
          setIds={(supplies) => setChosen({ ...chosen, supplies })}
        >
          {(kind) => (
            <select
              aria-label={`How ${kind.name} is given out`}
              className={cn(selectClass, "h-9 w-auto")}
              value={chosen.styles[kind.id] ?? kind.style}
              onChange={(event) => setChosen({ ...chosen, styles: { ...chosen.styles, [kind.id]: event.target.value as IssueStyle } })}
            >
              {ISSUE_STYLES.map((style) => (
                <option key={style} value={style}>
                  {ISSUE_STYLE_LABELS[style]}
                </option>
              ))}
            </select>
          )}
        </KindPicker>
      ) : null}
      <fieldset>
        <legend className="text-sm font-semibold text-heading">How often to count</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {COUNT_KINDS.map((kind) => (
            <label key={kind} className="block text-xs text-muted-foreground">
              {COUNT_KIND_LABELS[kind]}
              <select aria-label={`How often to count ${COUNT_KIND_LABELS[kind].toLowerCase()}`} className={cn(selectClass, "mt-1 text-foreground")} value={chosen.every[kind]} onChange={(event) => setChosen({ ...chosen, every: { ...chosen.every, [kind]: Number(event.target.value) } })}>
                {COUNT_EVERY.map((months) => (
                  <option key={months} value={months}>
                    {everyText(months)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

const suggestionText = (one: RegisterSuggestion) =>
  one.type === "supplies"
    ? { title: `Put ${one.names.join(" and ")} in ${one.registerName}`, help: "Staff take it as they need, and a count shows what was used." }
    : { title: `Put these in ${one.registerName}: ${one.names.join(", ")}`, help: "They are in no register now." };

/** Gaps the page can fill. Nothing happens until the button is pressed. */
export function RegisterSuggestions({ suggestions }: { suggestions: RegisterSuggestion[] }) {
  const [off, setOff] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const keys = suggestions.map((one) => one.key).filter((key) => !off.includes(key));
  const use = () =>
    startTransition(async () => {
      const result = await applyRegisterSuggestions(keys);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });
  return (
    <section className="rounded-xl border border-warning/40 bg-warning-bg text-sm" aria-labelledby="register-suggestions" data-testid="register-suggestions">
      <header className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Lightbulb aria-hidden className="size-4 shrink-0 text-warning-ink" />
        <div className="min-w-0 flex-1 basis-48">
          <h2 id="register-suggestions" className="font-semibold text-heading">
            Finish setting up: {many(suggestions.length, "suggestion")}
          </h2>
          <p className="text-xs text-muted-foreground">Nothing changes until you press the button. Untick any you don&apos;t want.</p>
        </div>
        <Button type="button" onClick={use} disabled={pending || keys.length === 0}>
          {pending ? "Setting up…" : "Use these"}
        </Button>
      </header>
      <ul>
        {suggestions.map((one) => {
          const text = suggestionText(one);
          return (
            <li key={one.key} className="border-t border-warning/40">
              <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  className="mt-1 shrink-0"
                  checked={!off.includes(one.key)}
                  onChange={(event) => setOff(event.target.checked ? off.filter((key) => key !== one.key) : [...off, one.key])}
                />
                <span className="min-w-0">
                  <span className="block font-medium break-words">{text.title}</span>
                  <span className="block text-xs text-muted-foreground">{text.help}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
