"use client";

import { useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteStarterKit, saveStarterKit } from "@/src/modules/inventory/actions/manage-kits";
import { ConfirmDeleteButton, FieldError, hintClass, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import type { StarterKit } from "@/src/modules/inventory/data/get-starter-kits";

type Choices = { items: { id: string; name: string; unit: string }[]; categories: { id: string; name: string }[] };
type Line = { key: string; kind: "item" | "asset"; id: string; quantity: string };

const linesOf = (kit?: StarterKit): Line[] => [
  ...(kit?.equipment ?? []).map((e) => ({ key: `asset:${e.categoryId}`, kind: "asset" as const, id: e.categoryId, quantity: String(e.quantity) })),
  ...(kit?.items ?? []).map((i) => ({ key: `item:${i.itemId}`, kind: "item" as const, id: i.itemId, quantity: String(i.quantity) })),
];

export function StarterKitForm({ kit, choices, onDone }: { kit?: StarterKit; choices: Choices; onDone?: () => void }) {
  const [lines, setLines] = useState<Line[]>(() => linesOf(kit));
  const [state, formAction, pending] = useInventoryAction(
    saveStarterKit,
    () => {
      if (!kit) setLines([]);
      onDone?.();
    },
    !kit,
  );
  const id = kit?.id ?? "new";
  const nameOf = (line: Line) => (line.kind === "item" ? choices.items : choices.categories).find((c) => c.id === line.id)?.name ?? "No longer used";
  const add = (value: string) => {
    const [kind, entry] = value.split(":") as [Line["kind"], string];
    if (entry && !lines.some((line) => line.key === value)) setLines([...lines, { key: value, kind, id: entry, quantity: "1" }]);
  };
  const free = (kind: Line["kind"], entry: string) => !lines.some((line) => line.key === `${kind}:${entry}`);
  return (
    <form onSubmit={formAction} className="grid gap-3" data-testid="kit-form">
      {kit ? <input type="hidden" name="id" value={kit.id} /> : null}
      <input type="hidden" name="lines" value={JSON.stringify(lines.map(({ kind, id: entry, quantity }) => ({ kind, id: entry, quantity })))} />
      <div>
        <label className={labelClass} htmlFor={`kit-name-${id}`}>
          Name
        </label>
        <Input id={`kit-name-${id}`} name="name" defaultValue={kit?.name ?? ""} required maxLength={80} placeholder="e.g. New office staff" />
        <FieldError state={state} name="name" />
      </div>
      {lines.length ? (
        <ul className="divide-y divide-border rounded-lg border border-border px-3">
          {lines.map((line) => (
            <li key={line.key} className="flex items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium">{nameOf(line)}</span>
                <span className="block text-xs text-muted-foreground">{line.kind === "asset" ? "Chosen from the shelf when it is given out" : choices.items.find((i) => i.id === line.id)?.unit}</span>
              </span>
              <Input
                aria-label={`How many ${nameOf(line)}`}
                inputMode="decimal"
                className="h-9 w-16 text-center"
                value={line.quantity}
                onChange={(event) => setLines(lines.map((l) => (l.key === line.key ? { ...l, quantity: event.target.value } : l)))}
              />
              <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${nameOf(line)}`} onClick={() => setLines(lines.filter((l) => l.key !== line.key))}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <label className={labelClass} htmlFor={`kit-add-${id}`}>
          Add to the kit
        </label>
        <select id={`kit-add-${id}`} className={selectClass} value="" onChange={(event) => add(event.target.value)}>
          <option value="">Choose…</option>
          <optgroup label="Equipment">
            {choices.categories.filter((c) => free("asset", c.id)).map((c) => (
              <option key={c.id} value={`asset:${c.id}`}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Supplies">
            {choices.items.filter((i) => free("item", i.id)).map((i) => (
              <option key={i.id} value={`item:${i.id}`}>
                {i.name}
              </option>
            ))}
          </optgroup>
        </select>
        <FieldError state={state} name="lines" />
        {lines.length === 0 ? <p className={hintClass}>Equipment is a kind, such as Laptops. You choose the exact one when you give it out.</p> : null}
      </div>
      <div>
        <Button type="submit" disabled={pending || lines.length === 0}>
          {pending ? "Saving…" : kit ? "Save kit" : "Add kit"}
        </Button>
      </div>
    </form>
  );
}

export function StarterKitRow({ kit, choices }: { kit: StarterKit; choices: Choices }) {
  const [open, setOpen] = useState(false);
  const parts = [...kit.equipment, ...kit.items].map((line) => `${line.quantity} × ${line.name}`);
  return (
    <div className="border-b border-border py-3 last:border-0" data-testid="kit-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-medium break-words">{kit.name}</p>
          <p className="text-xs text-muted-foreground">{parts.length ? parts.join(", ") : "Nothing in it is used any more. Edit it, or delete it."}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-label={`${open ? "Close" : "Edit"} ${kit.name}`} onClick={() => setOpen(!open)}>
            {open ? "Close" : "Edit"}
          </Button>
          <ConfirmDeleteButton action={deleteStarterKit} fields={{ id: kit.id }} label={`Delete ${kit.name}`} confirmText={`Delete ${kit.name}?`} iconOnly deletesRecord />
        </div>
      </div>
      {open ? (
        <div className="mt-3">
          <StarterKitForm kit={kit} choices={choices} onDone={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
