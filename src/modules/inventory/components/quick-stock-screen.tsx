"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Minus, Plus, Printer, Search, Trash2, UserRound, Users, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Link from "@/src/components/app/link";
import { postMovement } from "@/src/modules/inventory/actions/post-movements";
import { StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { selectClass } from "@/src/modules/inventory/components/settings-forms";
import type { MovementAssetOption, MovementItemOption } from "@/src/modules/inventory/data/get-movements";
import type { QuickStockOptions } from "@/src/modules/inventory/data/get-quick-stock";
import { quantityLabel, stockStatus, STATUS_ORDER } from "@/src/modules/inventory/lib/levels";
import { machineCheck, machineDetail, machinesByItem, quickRecipient, quickSearch, type QuickMachine } from "@/src/modules/inventory/lib/quick-stock";
import { inkColour, unitWord } from "@/src/modules/reports/lib/stock-consumption-detail";
import { cn } from "@/lib/utils";

type Mode = "issue" | "receive";
type Line = { key: number; itemId: string; quantity: string; unitCost: string; batchNumber: string; expiresOn: string };
type Machine = MovementAssetOption & QuickMachine;
type Hit =
  | { kind: "item"; id: string }
  | { kind: "machine"; id: string }
  | { kind: "person"; id: string }
  | { kind: "department"; id: string };

const n = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** "9 units" for items counted each, else "2 boxes". */
function amount(quantity: number, unit: { name: string; plural: string | null }): string {
  if (unitWord(unit.name) !== "units") return quantityLabel(quantity, unit);
  return `${quantity.toLocaleString("en-TT", { maximumFractionDigits: 3 })} ${Math.abs(quantity) === 1 ? "unit" : "units"}`;
}

function availableAt(item: MovementItemOption, locationId: string): number {
  return item.stock.filter((s) => s.locationId === locationId).reduce((sum, s) => sum + s.available, 0);
}
function totalStock(item: MovementItemOption): number {
  return item.stock.reduce((sum, s) => sum + s.available, 0);
}
/** First-expiring batch with stock at the place (first expiry, first out). */
function firstBatch(item: MovementItemOption, locationId: string): string | null {
  if (!item.tracksBatches) return null;
  for (const b of item.batches) if (item.stock.some((s) => s.locationId === locationId && s.batchId === b.id && s.available > 0)) return b.id;
  return null;
}

function Ink({ colour, className }: { colour: string | null; className?: string }) {
  const ink = colour ? inkColour(colour) : null;
  if (!ink) return null;
  return <span aria-hidden className={cn("inline-block size-3 shrink-0 rounded-full border border-black/15", className)} style={{ background: ink }} />;
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-b-2 border-border bg-card px-1 font-mono text-[0.6875rem] text-muted-foreground">{children}</kbd>;
}

/**
 * Quick Issue / Receive, like a till: one search box over model numbers,
 * items, machines, people and departments; a ticket on the right; Ctrl+Enter
 * posts it. An item that goes into machines asks for the exact machine
 * (AST number), which is recorded with the issue. Posts through the same
 * movement action as the full Issue and Receive forms.
 */
export function QuickStockScreen({
  options,
  today,
  canIssue,
  canReceive,
  showCost,
  initialMode,
}: {
  options: QuickStockOptions;
  today: string;
  canIssue: boolean;
  canReceive: boolean;
  showCost: boolean;
  initialMode: Mode;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [linesBy, setLinesBy] = useState<Record<Mode, Line[]>>({ issue: [], receive: [] });
  const lines = linesBy[mode];
  const nextKey = useRef(1);
  const defaultPlace = options.locations.find((l) => l.isDefault)?.id ?? options.locations[0]?.id ?? "";
  const [from, setFrom] = useState(defaultPlace);
  const [into, setInto] = useState(defaultPlace);
  const [machineId, setMachineId] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [noMachine, setNoMachine] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [reference, setReference] = useState("");
  const [formKey, setFormKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);

  const itemsById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const machines = options.assets as Machine[];
  const machine = machines.find((m) => m.id === machineId) ?? null;
  const byItem = useMemo(() => machinesByItem(machines), [machines]);
  const departmentName = (id: string | null) => options.departments.find((d) => d.id === id)?.label ?? null;
  const person = options.employees.find((e) => e.id === personId) ?? null;

  const issuing = mode === "issue";
  const results = useMemo(
    () =>
      quickSearch(query, { items: options.items, machines: issuing ? machines : [], people: issuing ? options.employees : [], departments: issuing ? options.departments : [] }, { chosenMachine: issuing ? machine : null }),
    [query, options.items, options.employees, options.departments, machines, machine, issuing],
  );
  const hits: Hit[] = [
    ...results.items.map((i) => ({ kind: "item" as const, id: i.id })),
    ...results.machines.map((m) => ({ kind: "machine" as const, id: m.id })),
    ...results.people.map((p) => ({ kind: "person" as const, id: p.id })),
    ...results.departments.map((d) => ({ kind: "department" as const, id: d.id })),
  ];
  const hitIndex = (kind: Hit["kind"], id: string) => hits.findIndex((h) => h.kind === kind && h.id === id);

  // With nothing typed: what fits the chosen machine, else what goes out most (issue) or needs restocking (receive).
  const idleItems: MovementItemOption[] = query.trim()
    ? []
    : issuing
      ? machine && machine.fits.length
        ? machine.fits.map((id) => itemsById.get(id)).filter((i): i is MovementItemOption => Boolean(i))
        : options.popular.map((p) => itemsById.get(p.itemId)).filter((i): i is MovementItemOption => Boolean(i))
      : options.items
          .filter((i) => i.levels && STATUS_ORDER.indexOf(stockStatus(totalStock(i), i.levels)) <= STATUS_ORDER.indexOf("reorder"))
          .slice(0, 8);
  const idleTitle = issuing ? (machine && machine.fits.length ? `What goes into ${machine.assetNumber}` : "Given out most in the last 30 days") : "Needs restocking";

  function setLines(update: (current: Line[]) => Line[]) {
    setError(null);
    setLinesBy((all) => ({ ...all, [mode]: update(all[mode]) }));
  }

  function addItem(item: MovementItemOption) {
    setLines((current) => {
      const same = current.find((l) => l.itemId === item.id);
      if (same) return current.map((l) => (l === same ? { ...l, quantity: String(n(l.quantity) + 1) } : l));
      const price = options.lastBought[item.id]?.price;
      return [...current, { key: nextKey.current++, itemId: item.id, quantity: "1", unitCost: price != null ? String(Math.round(price * 100) / 100) : "", batchNumber: "", expiresOn: "" }];
    });
    if (mode === "receive" && !supplierId) {
      const s = item.preferredSupplierId ?? options.lastBought[item.id]?.supplierId;
      if (s && options.suppliers.some((x) => x.id === s)) setSupplierId(s);
    }
    clearSearch();
  }

  function chooseMachine(m: Machine) {
    setMachineId(m.id);
    setNoMachine(false);
    setError(null);
    if (m.departmentId) setDepartmentId(m.departmentId);
    clearSearch();
  }
  function choosePerson(id: string) {
    setPersonId(id);
    setError(null);
    const p = options.employees.find((e) => e.id === id);
    if (p?.departmentId && !machine?.departmentId) setDepartmentId(p.departmentId);
    clearSearch();
  }
  function chooseDepartment(id: string) {
    setDepartmentId(id);
    setError(null);
    clearSearch();
  }
  function clearSearch() {
    setQuery("");
    setHighlight(0);
    searchRef.current?.focus();
  }

  function pick(hit: Hit | undefined) {
    if (!hit) return;
    if (hit.kind === "item") return addItem(itemsById.get(hit.id)!);
    if (hit.kind === "machine") return chooseMachine(machines.find((m) => m.id === hit.id)!);
    if (hit.kind === "person") return choosePerson(hit.id);
    return chooseDepartment(hit.id);
  }

  function pickFromEnter() {
    const q = query.trim().toLowerCase();
    if (!q) return;
    // A scanned barcode or exact code goes straight on the ticket.
    const exact = options.items.find((i) => i.barcode?.toLowerCase() === q || i.sku.toLowerCase() === q || i.packs.some((p) => p.barcode?.toLowerCase() === q));
    if (exact) return addItem(exact);
    const asset = machines.find((m) => m.assetNumber.toLowerCase() === q);
    if (asset) return chooseMachine(asset);
    pick(hits[Math.min(highlight, hits.length - 1)]);
  }

  function switchMode(next: Mode) {
    if (next === mode || (next === "issue" ? !canIssue : !canReceive)) return;
    setMode(next);
    setError(null);
    clearSearch();
  }

  const lineItemIds = lines.map((l) => l.itemId);
  const check = machineCheck(lineItemIds, byItem, machine);
  const needsMachine = issuing && check.needsMachine && !noMachine;
  // The machines that take every fitted item on the ticket, then the rest that take any.
  const fittedIds = lineItemIds.filter((id) => (byItem.get(id)?.length ?? 0) > 0);
  const scored = new Map<string, { m: Machine; hits: number }>();
  for (const id of fittedIds) for (const m of (byItem.get(id) ?? []) as Machine[]) scored.set(m.id, { m, hits: (scored.get(m.id)?.hits ?? 0) + 1 });
  const candidateMachines = [...scored.values()].sort((a, b) => b.hits - a.hits || a.m.assetNumber.localeCompare(b.m.assetNumber)).map((s) => s.m);

  const shortLines = issuing
    ? lines.filter((l) => {
        const item = itemsById.get(l.itemId);
        return item ? n(l.quantity) > availableAt(item, from) : false;
      })
    : [];
  const units = lines.reduce((sum, l) => sum + n(l.quantity), 0);
  const value = lines.reduce((sum, l) => sum + n(l.quantity) * n(l.unitCost), 0);
  const recipient = issuing ? quickRecipient({ machineId: machine?.id ?? null, personId, departmentId }) : null;
  const blocker =
    lines.length === 0
      ? "Add an item first."
      : lines.some((l) => n(l.quantity) <= 0)
        ? "Every line needs a quantity."
        : issuing && needsMachine
          ? "Choose the exact machine it goes into."
          : issuing && !recipient
            ? "Choose who or what it is for."
            : shortLines.length
              ? "Not enough in stock for every line."
              : !issuing && lines.some((l) => itemsById.get(l.itemId)?.tracksBatches && !l.batchNumber.trim())
                ? "Give the batch or lot number."
                : !issuing && lines.some((l) => itemsById.get(l.itemId)?.tracksExpiry && l.batchNumber.trim() && !l.expiresOn)
                  ? "Give the expiry date."
                  : null;

  function submit() {
    if (blocker || pending) {
      if (blocker) setError(blocker);
      return;
    }
    const form = new FormData();
    form.set("kind", mode);
    form.set("formKey", formKey);
    form.set("occurredOn", today);
    form.set(
      "lines",
      JSON.stringify(
        lines.map((l) => {
          const item = itemsById.get(l.itemId)!;
          return {
            itemId: l.itemId,
            unitId: item.baseUnit.id,
            quantity: l.quantity,
            unitCost: !issuing && l.unitCost ? l.unitCost : null,
            batchNumber: !issuing && l.batchNumber ? l.batchNumber.trim() : null,
            expiresOn: !issuing && l.expiresOn ? l.expiresOn : null,
            batchId: issuing ? firstBatch(item, from) : null,
          };
        }),
      ),
    );
    if (issuing && recipient) {
      form.set("fromLocationId", from);
      form.set("recipientType", recipient.recipientType);
      if (recipient.recipientId) form.set("recipientId", recipient.recipientId);
      if (recipient.forEmployeeId) form.set("forEmployeeId", recipient.forEmployeeId);
      if (recipient.departmentId) form.set("departmentId", recipient.departmentId);
    } else {
      form.set("toLocationId", into);
      if (supplierId) form.set("supplierId", supplierId);
      if (reference.trim()) form.set("reference", reference.trim());
    }
    setError(null);
    startTransition(async () => {
      const result = await postMovement({ status: "idle", message: "" }, form);
      if (result.status !== "success") {
        setError(result.message);
        toast.error(result.message);
        return;
      }
      const goTo = result.redirectTo;
      toast.success(result.message, goTo ? { action: { label: "Open", onClick: () => router.push(goTo) } } : undefined);
      setLines(() => []);
      setMachineId(null);
      setPersonId(null);
      setDepartmentId(null);
      setNoMachine(false);
      setReference("");
      setFormKey(crypto.randomUUID());
      clearSearch();
      router.refresh();
    });
  }

  // Keys: / searches, F2 switches Issue and Receive, Ctrl+Enter posts the ticket.
  const submitRef = useRef(submit);
  const switchRef = useRef(switchMode);
  useEffect(() => {
    submitRef.current = submit;
    switchRef.current = switchMode;
  });
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (e.key === "F2") {
        e.preventDefault();
        switchRef.current(mode === "issue" ? "receive" : "issue");
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        submitRef.current();
      } else if (e.key === "/" && !typing) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  if (options.locations.length === 0) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        Choose the store rooms that hold stock first, in{" "}
        <Link href="/assets/inventory/settings/stock-locations" className="text-primary hover:underline">
          Inventory settings
        </Link>
        .
      </p>
    );
  }

  const itemTile = (item: MovementItemOption, index: number) => {
    const here = issuing ? availableAt(item, from) : totalStock(item);
    const status = stockStatus(totalStock(item), item.levels);
    const goesInto = byItem.get(item.id) ?? [];
    const models = [...new Set(goesInto.map((m) => m.model).filter(Boolean))];
    const onTicket = lines.find((l) => l.itemId === item.id);
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => addItem(item)}
        onMouseEnter={() => index >= 0 && setHighlight(index)}
        data-testid="quick-item"
        className={cn(
          "flex min-w-0 flex-col gap-0.5 rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary",
          index >= 0 && index === highlight && "border-primary ring-2 ring-primary/20",
          machine?.fits.includes(item.id) && "bg-primary/5",
        )}
      >
        <span className="flex items-center gap-2 font-semibold">
          <Ink colour={item.colour} />
          <span className="truncate">{item.name}</span>
        </span>
        <span className="truncate text-xs text-muted-foreground">{[item.colour, item.model ? `model ${item.model}` : item.sku].filter(Boolean).join(" · ")}</span>
        {models.length ? (
          <span className="truncate text-xs text-muted-foreground">
            Goes into {goesInto.length === 1 ? goesInto[0].assetNumber : `${goesInto.length} machines`} · {models.slice(0, 2).join(", ")}
          </span>
        ) : (
          <span className="truncate text-xs text-muted-foreground">{item.categoryPath}</span>
        )}
        <span className="mt-1 flex items-center justify-between gap-2 text-sm">
          {onTicket ? <span className="text-xs font-medium text-primary">{onTicket.quantity} on ticket</span> : <span />}
          <span className={cn("font-semibold tabular-nums", (status === "out" || status === "critical" || status === "reorder") && "text-amber-700 dark:text-amber-400")}>
            {amount(here, item.baseUnit)} <span className="font-normal text-muted-foreground">{issuing ? "here" : "in stock"}</span>
          </span>
        </span>
      </button>
    );
  };

  const machineRow = (m: Machine, index = -1, testid = "quick-machine") => (
    <button
      key={m.id}
      type="button"
      onClick={() => chooseMachine(m)}
      onMouseEnter={() => index >= 0 && setHighlight(index)}
      data-testid={testid}
      className={cn(
        "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60",
        index >= 0 && index === highlight && "bg-primary/5 ring-1 ring-primary/30 ring-inset",
        machineId === m.id && "bg-primary/10",
      )}
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Printer className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {m.assetNumber}
          {m.model ? ` · ${m.model}` : ""}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{machineDetail(m, departmentName(m.departmentId)) || "No place recorded"}</span>
      </span>
    </button>
  );

  return (
    <div className="grid gap-4" data-testid="quick-stock">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-muted p-1" role="tablist" aria-label="Issue or receive">
          {(["issue", "receive"] as const)
            .filter((m) => (m === "issue" ? canIssue : canReceive))
            .map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={cn("rounded-lg px-4 py-1.5 text-sm font-semibold text-muted-foreground", mode === m && "bg-card text-foreground shadow-sm")}
              >
                {m === "issue" ? "Issue out" : "Receive in"}
              </button>
            ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {canIssue && canReceive ? (
            <>
              Switch with <Kbd>F2</Kbd> ·{" "}
            </>
          ) : null}
          Search with <Kbd>/</Kbd> · Post with <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd>
        </p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <div className="relative">
            <label htmlFor="quick-search" className="sr-only">
              {issuing ? "Search model, item, machine, person or department" : "Search model or item"}
            </label>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="quick-search"
              ref={searchRef}
              value={query}
              autoFocus
              autoComplete="off"
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  pickFromEnter();
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlight((h) => Math.min(h + 1, Math.max(hits.length - 1, 0)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlight((h) => Math.max(h - 1, 0));
                } else if (e.key === "Escape") {
                  setQuery("");
                }
              }}
              placeholder={issuing ? "Type a model number, item, AST number, person or department" : "Scan or type a model number or item"}
              className="h-14 rounded-xl border-2 border-primary/60 pl-12 text-lg focus-visible:border-primary"
            />
          </div>

          {query.trim() ? (
            hits.length === 0 ? (
              <p className="mt-4 rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Nothing matches “{query.trim()}”.</p>
            ) : (
              <div className="mt-3 grid gap-4" data-testid="quick-results">
                {results.items.length ? (
                  <section>
                    <h3 className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">Items · Enter adds the highlighted one</h3>
                    <div className="grid gap-2 sm:grid-cols-2">{results.items.map((i) => itemTile(i, hitIndex("item", i.id)))}</div>
                  </section>
                ) : null}
                {results.machines.length ? (
                  <section>
                    <h3 className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">Machines · picking one fills in where it goes</h3>
                    <div className="divide-y overflow-hidden rounded-xl border bg-card">{results.machines.map((m) => machineRow(m as Machine, hitIndex("machine", m.id)))}</div>
                  </section>
                ) : null}
                {results.people.length || results.departments.length ? (
                  <section>
                    <h3 className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">People and departments</h3>
                    <div className="divide-y overflow-hidden rounded-xl border bg-card">
                      {results.people.map((p) => {
                        const index = hitIndex("person", p.id);
                        return (
                          <button key={p.id} type="button" onClick={() => choosePerson(p.id)} onMouseEnter={() => setHighlight(index)} data-testid="quick-person" className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60", index === highlight && "bg-primary/5 ring-1 ring-primary/30 ring-inset")}>
                            <UserRound aria-hidden className="size-4 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate font-medium">{p.label}</span>
                            <span className="truncate text-xs text-muted-foreground">{departmentName(p.departmentId)}</span>
                          </button>
                        );
                      })}
                      {results.departments.map((d) => {
                        const index = hitIndex("department", d.id);
                        return (
                          <button key={d.id} type="button" onClick={() => chooseDepartment(d.id)} onMouseEnter={() => setHighlight(index)} data-testid="quick-department" className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60", index === highlight && "bg-primary/5 ring-1 ring-primary/30 ring-inset")}>
                            <Users aria-hidden className="size-4 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate font-medium">{d.label}</span>
                            <span className="text-xs text-muted-foreground">Department</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : null}
              </div>
            )
          ) : idleItems.length ? (
            <section className="mt-4">
              <h3 className="mb-2 text-xs font-bold tracking-wide text-muted-foreground uppercase">{idleTitle}</h3>
              <div className="grid gap-2 sm:grid-cols-2">{idleItems.map((i) => itemTile(i, -1))}</div>
            </section>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
              {issuing ? "Type a model number such as 230A, an AST number, a person or a department." : "Scan or type what has arrived."}
            </p>
          )}
        </div>

        <aside className="grid gap-3 rounded-2xl border bg-card p-4 shadow-card lg:sticky lg:top-4" aria-label={issuing ? "This issue" : "This delivery"} data-testid="quick-ticket">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{issuing ? "This issue" : "This delivery"}</h2>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              {issuing ? "From" : "Into"}
              <select aria-label={issuing ? "Issue from" : "Put into"} value={issuing ? from : into} onChange={(e) => (issuing ? setFrom(e.target.value) : setInto(e.target.value))} className={cn(selectClass, "h-8 w-44 text-xs")}>
                {options.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.path}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {issuing ? (
            <div className="grid gap-2 rounded-xl bg-muted/60 p-3" data-testid="quick-going-to">
              <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">Going to</p>
              {machine ? (
                <Chip icon={<Printer className="size-3.5" />} label={`${machine.assetNumber}${machine.model ? ` · ${machine.model}` : ""}`} note={machine.place ?? undefined} onClear={() => setMachineId(null)} testid="quick-chosen-machine" />
              ) : null}
              {person ? <Chip icon={<UserRound className="size-3.5" />} label={person.label} note={machine ? "it's for" : undefined} onClear={() => setPersonId(null)} testid="quick-chosen-person" /> : null}
              {departmentId ? <Chip icon={<Users className="size-3.5" />} label={departmentName(departmentId) ?? "Department"} note={machine?.departmentId === departmentId ? "from the machine" : undefined} onClear={() => setDepartmentId(null)} testid="quick-chosen-department" /> : null}
              {!machine && !person && !departmentId ? <p className="text-sm text-muted-foreground">Search for a machine, person or department.</p> : null}

              {needsMachine ? (
                <div className="grid gap-1.5" data-testid="quick-which-machine">
                  <p className="text-sm font-semibold">Which machine is it going into?</p>
                  <div className="max-h-64 divide-y overflow-auto rounded-lg border bg-card">
                    {candidateMachines.map((m) => machineRow(m, -1, "quick-machine-choice"))}
                  </div>
                  <button type="button" onClick={() => {
                      setNoMachine(true);
                      setError(null);
                    }} className="justify-self-start text-xs text-primary hover:underline">
                    Not going into a machine
                  </button>
                </div>
              ) : null}
              {machine && check.notFitting.length ? (
                <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs">
                  Not recorded as fitting {machine.assetNumber}: {check.notFitting.map((id) => itemsById.get(id)?.name).join(", ")}.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-2 rounded-xl bg-muted/60 p-3">
              <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">From</p>
              <select aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={selectClass}>
                <option value="">No supplier</option>
                {options.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Input aria-label="Invoice or delivery note number" placeholder="Invoice or delivery note number (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
          )}

          {lines.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-5 text-center text-sm text-muted-foreground">Nothing on the ticket yet.</p>
          ) : (
            <ul className="divide-y divide-dashed" data-testid="quick-lines">
              {lines.map((line) => {
                const item = itemsById.get(line.itemId);
                if (!item) return null;
                const qty = n(line.quantity);
                const total = totalStock(item);
                const after = issuing ? total - qty : total + qty;
                const here = availableAt(item, from);
                const before = stockStatus(total, item.levels);
                const next = stockStatus(after, item.levels);
                const worse = issuing && STATUS_ORDER.indexOf(next) < STATUS_ORDER.indexOf(before);
                const short = issuing && qty > here;
                const set = (patch: Partial<Line>) => setLines((current) => current.map((l) => (l.key === line.key ? { ...l, ...patch } : l)));
                return (
                  <li key={line.key} className="grid gap-1.5 py-2.5" data-testid="quick-line">
                    <div className="flex items-center gap-2">
                      <Ink colour={item.colour} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">
                          {item.name}
                          {item.colour ? `, ${item.colour}` : ""}
                        </span>
                        <span className={cn("block truncate text-xs text-muted-foreground", short && "font-medium text-destructive")}>
                          {short ? `Only ${amount(Math.max(here, 0), item.baseUnit)} here` : `${amount(total, item.baseUnit)} → ${amount(after, item.baseUnit)} after`}
                        </span>
                      </span>
                      <span className="inline-flex items-center overflow-hidden rounded-lg border">
                        <button type="button" aria-label={`One fewer ${item.name}`} onClick={() => set({ quantity: String(Math.max(qty - 1, 1)) })} className="px-2 py-1 text-muted-foreground hover:bg-muted">
                          <Minus className="size-3.5" />
                        </button>
                        <input
                          aria-label={`Quantity of ${item.name}`}
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(e) => set({ quantity: e.target.value })}
                          className="w-12 border-x bg-transparent py-1 text-center text-sm font-semibold tabular-nums outline-none"
                        />
                        <button type="button" aria-label={`One more ${item.name}`} onClick={() => set({ quantity: String(qty + 1) })} className="px-2 py-1 text-muted-foreground hover:bg-muted">
                          <Plus className="size-3.5" />
                        </button>
                      </span>
                      <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive">
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                    {worse && !short ? (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        Afterwards <StockStatusBadge status={next} />
                      </p>
                    ) : null}
                    {!issuing && (showCost || item.tracksBatches || item.tracksExpiry) ? (
                      <div className="flex flex-wrap gap-2">
                        {showCost ? <Input aria-label={`Cost each, ${item.name}`} placeholder="Cost each" inputMode="decimal" value={line.unitCost} onChange={(e) => set({ unitCost: e.target.value })} className="h-8 w-28 text-xs" /> : null}
                        {item.tracksBatches || item.tracksExpiry ? <Input aria-label={`Batch or lot, ${item.name}`} placeholder="Batch or lot" value={line.batchNumber} onChange={(e) => set({ batchNumber: e.target.value })} className="h-8 w-28 text-xs" /> : null}
                        {item.tracksExpiry ? <Input aria-label={`Expires, ${item.name}`} type="date" value={line.expiresOn} onChange={(e) => set({ expiresOn: e.target.value })} className="h-8 w-36 text-xs" /> : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {lines.length ? (
            <p className="flex justify-between text-sm font-semibold">
              <span>
                {lines.length} {lines.length === 1 ? "line" : "lines"}
              </span>
              <span className="tabular-nums">
                {units.toLocaleString("en-TT")} {units === 1 ? "unit" : "units"}
                {!issuing && showCost && value > 0 ? ` · TTD ${value.toLocaleString("en-TT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""}
              </span>
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="quick-error">
              {error}
            </p>
          ) : null}
          <Button type="button" size="lg" className="h-12 text-base" onClick={submit} disabled={pending || lines.length === 0} data-testid="quick-post">
            {pending ? "Posting…" : `${issuing ? "Issue" : "Receive"} ${units > 0 ? `${units.toLocaleString("en-TT")} ${units === 1 ? "unit" : "units"}` : ""}`.trim()}
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            For a project, a place or batches by hand, use the full{" "}
            <Link href={issuing ? "/assets/inventory/issue" : "/assets/inventory/receive"} className="text-primary hover:underline">
              {issuing ? "Issue stock" : "Receive stock"} form
            </Link>
            .
          </p>
        </aside>
      </div>
    </div>
  );
}

function Chip({ icon, label, note, onClear, testid }: { icon: React.ReactNode; label: string; note?: string; onClear: () => void; testid: string }) {
  return (
    <span className="flex items-center gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-sm" data-testid={testid}>
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate font-semibold">
        {label}
        {note ? <span className="ml-1.5 font-normal text-muted-foreground">{note}</span> : null}
      </span>
      <button type="button" aria-label={`Clear ${label}`} onClick={onClear} className="rounded p-0.5 text-muted-foreground hover:bg-muted">
        <X className="size-3.5" />
      </button>
    </span>
  );
}
