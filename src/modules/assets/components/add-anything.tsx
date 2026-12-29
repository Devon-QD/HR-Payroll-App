"use client";

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Tag, Package, PackagePlus, Search } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { checkAssets, sendAssets } from "@/src/modules/assets/actions/asset-list";
import type { AddOptions } from "@/src/modules/assets/data/get-add-choices";
import { equipmentRows, searchAdd, shelfAfter, type AddChoice, type EquipmentChoice, type ItemChoice, type SuppliesChoice } from "@/src/modules/assets/lib/add-anything";
import { postMovement } from "@/src/modules/inventory/actions/post-movements";

const selectClass = "mt-1 flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground";
const labelClass = "block min-w-0 text-xs text-muted-foreground";

const HOW = {
  equipment: { text: "Each gets its own record", tone: "bg-primary/10 text-primary" },
  SELF_SERVE: { text: "Staff take it, you count", tone: "bg-success-bg text-success" },
  RECORDED: { text: "Record who gets it", tone: "bg-info-bg text-foreground" },
} as const;
const howOf = (choice: AddChoice) => (choice.type === "equipment" ? HOW.equipment : HOW[choice.style]);

function Mark({ choice }: { choice: AddChoice }) {
  const Icon = choice.type === "equipment" ? Tag : choice.type === "item" ? Package : PackagePlus;
  return (
    <span className="nx-icon-badge size-9 shrink-0" data-tone="default" aria-hidden>
      <Icon className="size-4" />
    </span>
  );
}

const under = (choice: AddChoice) =>
  [choice.type === "supplies" ? "New item of this kind" : choice.type === "equipment" && !choice.model ? "Equipment" : choice.kind, choice.register].filter(Boolean).join(" · ");

/** The picked thing, what will happen to it, and the button. */
function EntryCard({ choice, children, onSubmit, note, button, pending, error }: { choice: AddChoice; children: ReactNode; onSubmit: () => void; note: ReactNode; button: string; pending: boolean; error: string | null }) {
  const how = howOf(choice);
  return (
    <form
      className="rounded-xl border bg-card shadow-card"
      data-testid="add-entry"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <Mark choice={choice} />
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="font-semibold break-words text-heading">{choice.name}</h2>
          <p className="text-xs text-muted-foreground">{choice.register ? `Goes to ${choice.register}` : "In no register yet"}</p>
        </div>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", how.tone)}>{how.text}</span>
      </header>
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      {error ? (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <footer className="flex flex-wrap items-center gap-3 border-t px-4 py-3">
        <div className="min-w-0 flex-1 basis-56 text-sm" aria-live="polite">
          {note}
        </div>
        <Button type="submit" disabled={pending} className="max-sm:w-full">
          {pending ? "Saving…" : button}
        </Button>
      </footer>
    </form>
  );
}

function EquipmentEntryForm({ choice, options, onDone }: { choice: EquipmentChoice; options: AddOptions; onDone: () => void }) {
  const [entry, setEntry] = useState({ make: choice.make, model: choice.model, quantity: "1", serials: "", place: "", cost: "", supplier: "" });
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const set = (patch: Partial<typeof entry>) => {
    setEntry((now) => ({ ...now, ...patch }));
    setError(null);
  };
  const count = Number(entry.quantity);
  const send = () => {
    const lines = equipmentRows(choice, entry);
    if (!lines.ok) return setError(lines.message);
    startTransition(async () => {
      const checked = await checkAssets(lines.rows);
      if (!checked.ok) return setError(checked.message);
      const problems = Object.values(checked.problems).flat();
      if (problems.length) return setError([...new Set(problems)].join(" "));
      const result = await sendAssets(lines.rows, key);
      if (!result.ok) return setError(result.message);
      toast.success(result.message, { action: { label: "Open", onClick: () => router.push("/assets/attention?view=entries&submitted=1") } });
      onDone();
    });
  };
  return (
    <EntryCard
      choice={choice}
      onSubmit={send}
      pending={pending}
      error={error}
      button="Send for approval"
      note={
        <>
          <span className="block font-medium">{count === 1 ? "1 record" : Number.isInteger(count) && count > 1 ? `${count} separate records` : "How many came in?"}</span>
          <span className="block text-xs text-muted-foreground">
            Someone else approves new assets.{" "}
            <Link href={`/assets/new?kind=${encodeURIComponent(choice.id)}&make=${encodeURIComponent(entry.make)}&model=${encodeURIComponent(entry.model)}`} className="underline underline-offset-2">
              Add one with every detail
            </Link>
          </span>
        </>
      }
    >
      <label className={labelClass}>
        How many
        <Input inputMode="numeric" className="mt-1" value={entry.quantity} onChange={(event) => set({ quantity: event.target.value })} required />
      </label>
      <label className={labelClass}>
        Make
        <Input className="mt-1" list="add-makes" value={entry.make} onChange={(event) => set({ make: event.target.value })} />
        <datalist id="add-makes">
          {options.makes.map((make) => (
            <option key={make} value={make} />
          ))}
        </datalist>
      </label>
      <label className={labelClass}>
        Model or description
        <Input className="mt-1" placeholder={choice.name} value={entry.model} onChange={(event) => set({ model: event.target.value })} />
      </label>
      <label className={labelClass}>
        Where
        <select className={selectClass} value={entry.place} onChange={(event) => set({ place: event.target.value })}>
          <option value="">Not said yet</option>
          {options.places.map((place) => (
            <option key={place} value={place}>
              {place}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Cost of each (TTD)
        <Input inputMode="decimal" className="mt-1" value={entry.cost} onChange={(event) => set({ cost: event.target.value })} />
      </label>
      <label className={labelClass}>
        Supplier
        <Input className="mt-1" list="add-suppliers" value={entry.supplier} onChange={(event) => set({ supplier: event.target.value })} />
        <datalist id="add-suppliers">
          {options.suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.name} />
          ))}
        </datalist>
      </label>
      <label className={cn(labelClass, "sm:col-span-2 lg:col-span-3")}>
        Serial numbers, one to a line. Leave empty for things without one.
        <textarea rows={2} className="mt-1 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm text-foreground" value={entry.serials} onChange={(event) => set({ serials: event.target.value })} />
      </label>
    </EntryCard>
  );
}

function StockEntryForm({ choice, options, today, onDone }: { choice: ItemChoice; options: AddOptions; today: string; onDone: () => void }) {
  const price = (unitId: string) => {
    const factor = choice.units.find((unit) => unit.id === unitId)?.factor ?? 1;
    return choice.lastPrice === null || !options.showCost ? "" : String(Math.round(choice.lastPrice * factor * 100) / 100);
  };
  const [quantity, setQuantity] = useState("");
  const [unitId, setUnitId] = useState(choice.units[0]!.id);
  const [place, setPlace] = useState(options.storeRooms.find((room) => room.isDefault)?.id ?? options.storeRooms[0]?.id ?? "");
  const [cost, setCost] = useState(() => price(choice.units[0]!.id));
  const [supplierId, setSupplierId] = useState(choice.supplierId ?? "");
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const base = choice.units[0]!;
  const shelf = shelfAfter(choice, place, quantity, unitId);
  const say = (count: number) => `${count.toLocaleString("en-TT")} ${(count === 1 ? base.name : base.plural).toLowerCase()}`;
  const send = () => {
    if (!shelf) return setError("Say how many came in.");
    const form = new FormData();
    form.set("kind", "receive");
    form.set("formKey", key);
    form.set("occurredOn", today);
    form.set("toLocationId", place);
    if (supplierId) form.set("supplierId", supplierId);
    form.set("lines", JSON.stringify([{ itemId: choice.id, unitId, quantity, unitCost: cost.trim() || null }]));
    startTransition(async () => {
      const result = await postMovement({ status: "idle", message: "" }, form);
      if (result.status !== "success") return setError(result.message);
      const goTo = result.redirectTo;
      toast.success(result.message, goTo ? { action: { label: "Open", onClick: () => router.push(goTo) } } : undefined);
      router.refresh();
      onDone();
    });
  };
  if (choice.needsMore || options.storeRooms.length === 0) {
    return (
      <section className="rounded-xl border bg-card p-4 text-sm shadow-card" data-testid="add-entry">
        <h2 className="font-semibold text-heading">{choice.name}</h2>
        {choice.needsMore ? (
          <>
            <p className="mt-1 text-muted-foreground">This one also needs its batch number or expiry date.</p>
            <Button className="mt-3" nativeButton={false} render={<Link href={`/assets/inventory/receive?item=${choice.id}`} />}>
              Continue
            </Button>
          </>
        ) : (
          <p className="mt-1 text-muted-foreground">There is no store room to put it in yet. Whoever sets up stock can add one.</p>
        )}
      </section>
    );
  }
  return (
    <EntryCard
      choice={choice}
      onSubmit={send}
      pending={pending}
      error={error}
      button="Add to stock"
      note={
        <>
          <span className="block font-medium">{shelf ? `${say(shelf.now)} there now, ${say(shelf.after)} after this` : `${say(choice.onHand[place] ?? 0)} there now`}</span>
          <span className="block text-xs text-muted-foreground">{choice.style === "SELF_SERVE" ? "Staff take it as they need. The next count shows what was used." : "Record who or which machine gets each one when you give it out."}</span>
        </>
      }
    >
      <label className={labelClass}>
        How many
        <Input inputMode="decimal" className="mt-1" value={quantity} required autoFocus onChange={(event) => { setQuantity(event.target.value); setError(null); }} />
      </label>
      <label className={labelClass}>
        Counted in
        <select className={selectClass} value={unitId} onChange={(event) => { setUnitId(event.target.value); if (cost === price(unitId)) setCost(price(event.target.value)); }}>
          {choice.units.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.factor === 1 ? unit.plural : `${unit.plural} of ${unit.factor}`}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Where
        <select className={selectClass} value={place} onChange={(event) => setPlace(event.target.value)}>
          {options.storeRooms.map((room) => (
            <option key={room.id} value={room.id}>
              {room.label}
            </option>
          ))}
        </select>
      </label>
      {options.showCost ? (
        <label className={labelClass}>
          Cost of one {choice.units.find((unit) => unit.id === unitId)?.name.toLowerCase()} (TTD)
          <Input inputMode="decimal" className="mt-1" value={cost} onChange={(event) => setCost(event.target.value)} />
        </label>
      ) : null}
      <label className={labelClass}>
        Supplier
        <select className={selectClass} value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
          <option value="">Not said</option>
          {options.suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </select>
      </label>
    </EntryCard>
  );
}

function NewItemCard({ choice, typed }: { choice: SuppliesChoice; typed: string }) {
  const same = typed.trim().toLowerCase() === choice.name.toLowerCase();
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm shadow-card" data-testid="add-entry">
      <Mark choice={choice} />
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="font-semibold text-heading">A new item in {choice.name}</h2>
        <p className="text-muted-foreground">Name it once, say how it is counted and how many are on the shelf. After that it is found here by name.</p>
      </div>
      <Button nativeButton={false} render={<Link href={`/assets/inventory/items/new?category=${choice.id}${same || !typed.trim() ? "" : `&name=${encodeURIComponent(typed.trim())}`}`} />}>
        Add the item
      </Button>
    </section>
  );
}

/** "What came in?": one search over equipment and supplies, then only the boxes that kind needs. */
export function AddAnything({ options, start, registerId, today }: { options: AddOptions; start: string; registerId: string | null; today: string }) {
  const [query, setQuery] = useState(start);
  const [chosen, setPicked] = useState<AddChoice | null>(null);
  // The numbers may be read again after it was picked (something was just added): show the latest.
  const picked = useMemo(() => chosen && (options.choices.find((choice) => choice.key === chosen.key) ?? chosen), [options.choices, chosen]);
  const [round, setRound] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const found = useMemo(() => searchAdd(options.choices, query), [options.choices, query]);
  // Opened from a register, before anything is typed: its own kinds.
  const own = useMemo(() => (registerId ? options.choices.filter((choice) => choice.registerId === registerId).slice(0, 8) : []), [options.choices, registerId]);
  const shown = query.trim() ? found : own;
  const pick = (choice: AddChoice) => {
    setPicked(choice);
    setRound((now) => now + 1);
  };
  const done = () => {
    setPicked(null);
    setQuery("");
    box.current?.focus();
  };
  const typed = query.trim();
  return (
    <div className="mt-2 space-y-4" data-testid="add-anything">
      <div className="flex items-center gap-3 rounded-xl border-2 border-primary bg-card px-4 focus-within:ring-2 focus-within:ring-ring/40">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <input
          ref={box}
          autoFocus
          aria-label="What came in?"
          placeholder="What came in? Try chair, paper or toner"
          className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPicked(null);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (found[0]) pick(found[0]);
          }}
        />
      </div>

      {picked ? (
        <>
          <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(null)}>
            Choose something else
          </Button>
          {picked.type === "equipment" ? (
            <EquipmentEntryForm key={round} choice={picked} options={options} onDone={done} />
          ) : picked.type === "item" ? (
            <StockEntryForm key={round} choice={picked} options={options} today={today} onDone={done} />
          ) : (
            <NewItemCard choice={picked} typed={query} />
          )}
        </>
      ) : shown.length > 0 ? (
        <ul className="divide-y rounded-xl border bg-card shadow-card" aria-label="Found" data-testid="add-found">
          {shown.map((choice) => (
            <li key={choice.key}>
              <button type="button" onClick={() => pick(choice)} className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring">
                <Mark choice={choice} />
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block font-medium break-words">{choice.name}</span>
                  <span className="block text-xs text-muted-foreground">{under(choice)}</span>
                </span>
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", howOf(choice).tone)}>{howOf(choice).text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : typed ? (
        <section className="rounded-xl border border-dashed p-4 text-sm" data-testid="add-nothing">
          <h2 className="font-semibold text-heading">Nothing here is called &quot;{typed}&quot; yet</h2>
          <p className="mt-1 text-muted-foreground">Which is it?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {options.canEquipment ? (
              <Button variant="outline" nativeButton={false} render={<Link href={`/assets/new?model=${encodeURIComponent(typed)}`} />}>
                Equipment, with a record of its own
              </Button>
            ) : null}
            {options.canNewItem ? (
              <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/new?name=${encodeURIComponent(typed)}`} />}>
                Supplies, counted by quantity
              </Button>
            ) : null}
          </div>
        </section>
      ) : (
        <p className="px-1 text-sm text-muted-foreground">Equipment gets a record each. Supplies are added to what is on the shelf. You don&apos;t have to know which.</p>
      )}

      <nav aria-label="Other ways to add" className="flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
        <span className="text-muted-foreground">A lot at once:</span>
        {options.canEquipment ? (
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/assets/list" />}>
            Paste a list of equipment
          </Button>
        ) : null}
        {options.canNewItem ? (
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/assets/inventory/items/list" />}>
            Paste a list of supplies
          </Button>
        ) : null}
        {options.canReceive ? (
          <>
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/assets/inventory/quick?mode=receive" />}>
              Scan a delivery
            </Button>
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/assets/attention?view=orders" />}>
              From an order
            </Button>
          </>
        ) : null}
      </nav>
    </div>
  );
}
