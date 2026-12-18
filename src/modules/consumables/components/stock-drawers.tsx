"use client";

import { useActionState, useMemo, useState, type ReactElement } from "react";
import { Minus, PackageMinus, PackagePlus, Plus, ScanLine, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import {
  adjustStock,
  issueStock,
  receiveStock,
  type StockFormState,
} from "@/src/modules/consumables/actions/stock-movements";
import { ColourDot, formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import type { StockFormItem, StockFormMachine, StockFormOptions } from "@/src/modules/consumables/data/get-consumables";
import { ADJUST_REASONS, quantityLabel } from "@/src/modules/consumables/lib/consumable-rules";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-foreground";
const hintClass = "mt-1 text-xs text-muted-foreground";

const initial: StockFormState = { status: "idle", message: "" };

/** Trinidad's date today (YYYY-MM-DD), for the date fields. */
function todayTT() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
}

function weeksAgo(isoDate: string | undefined): string | null {
  if (!isoDate) return null;
  const days = Math.floor((Date.now() - Date.parse(isoDate)) / 86_400_000);
  if (days < 1) return "today";
  if (days < 14) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 90) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30.4)} months ago`;
}

/** Runs a stock action, toasts its own result (the form closes on success). */
function useStockAction(
  action: (state: StockFormState, formData: FormData) => Promise<StockFormState>,
  onDone: () => void,
) {
  return useActionState(async (previous: StockFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      onDone();
    }
    return result;
  }, initial);
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-3 py-1.5 text-[0.8125rem] text-muted-foreground transition-colors",
            value === o.value && "bg-card font-medium text-foreground shadow-sm",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stepper({ value, onChange, max, label }: { value: number; onChange: (n: number) => void; max?: number; label: string }) {
  return (
    <div className="inline-flex items-center overflow-hidden rounded-md border border-input">
      <button type="button" aria-label={`One fewer ${label}`} className="px-2.5 py-1.5 text-muted-foreground hover:bg-muted" onClick={() => onChange(Math.max(1, value - 1))}>
        <Minus className="size-3.5" />
      </button>
      <input
        aria-label={`How many ${label}`}
        inputMode="numeric"
        className="w-12 bg-transparent text-center text-sm font-semibold tabular-nums outline-none"
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ""));
          if (Number.isFinite(n) && n > 0) onChange(max ? Math.min(n, 100_000) : n);
        }}
      />
      <button type="button" aria-label={`One more ${label}`} className="px-2.5 py-1.5 text-muted-foreground hover:bg-muted" onClick={() => onChange(value + 1)}>
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

/** Finds an item by barcode, part number or name (scanner or typing). */
function findItem(items: StockFormItem[], query: string): StockFormItem | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    items.find((i) => i.barcode?.toLowerCase() === q || i.partNumber?.toLowerCase() === q) ??
    items.find((i) => i.name.toLowerCase() === q) ??
    items.find((i) => i.name.toLowerCase().includes(q) || i.partNumber?.toLowerCase().includes(q)) ??
    null
  );
}

function ItemPicker({
  items,
  exclude,
  onPick,
  placeholder = "Add an item…",
}: {
  items: StockFormItem[];
  exclude: string[];
  onPick: (item: StockFormItem) => void;
  placeholder?: string;
}) {
  const available = items.filter((i) => !exclude.includes(i.id));
  const byCategory = new Map<string, StockFormItem[]>();
  for (const item of available) byCategory.set(item.categoryName, [...(byCategory.get(item.categoryName) ?? []), item]);
  return (
    <select
      className={selectClass}
      value=""
      aria-label={placeholder}
      onChange={(e) => {
        const item = items.find((i) => i.id === e.target.value);
        if (item) onPick(item);
      }}
    >
      <option value="">{placeholder}</option>
      {[...byCategory].map(([category, list]) => (
        <optgroup key={category} label={category}>
          {list.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
              {i.partNumber ? ` (${i.partNumber})` : ""}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function ScanBox({ items, onFound }: { items: StockFormItem[]; onFound: (item: StockFormItem) => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="relative">
      <ScanLine aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="pl-9"
        placeholder="Scan a barcode or type a part number, then Enter"
        aria-label="Scan or type an item"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const item = findItem(items, value);
          if (item) {
            onFound(item);
            setValue("");
          } else {
            toast.error("No item matches that code.");
          }
        }}
      />
    </div>
  );
}

type Line = { itemId: string; quantity: number };

// ─── Issue ───────────────────────────────────────────────────────────────────

export type IssueDefaults = {
  target?: "MACHINE" | "PERSON" | "DEPARTMENT" | "NONE";
  assetId?: string;
  itemId?: string;
  locationId?: string;
  employeeId?: string;
  ticketId?: string;
  kitId?: string;
};

export function IssueDrawer({
  options,
  defaults = {},
  trigger,
  open: controlledOpen,
  onOpenChange,
  defaultOpen = false,
}: {
  options: StockFormOptions;
  defaults?: IssueDefaults;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Opens on arrival (a link from a joining list or a request). */
  defaultOpen?: boolean;
}) {
  const [innerOpen, setInnerOpen] = useState(defaultOpen);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      width="md"
      title="Issue out"
      description="Hand supplies out of a store. Stock goes down and the use is recorded against the machine, person or department."
      leading={<PackageMinus aria-hidden className="mt-1 size-5 text-primary" />}
    >
      {open ? <IssueForm options={options} defaults={defaults} onDone={() => setOpen(false)} /> : null}
    </Drawer>
  );
}

function IssueForm({ options, defaults, onDone }: { options: StockFormOptions; defaults: IssueDefaults; onDone: () => void }) {
  const defaultStore = defaults.locationId ?? options.stores.find((s) => s.isDefault)?.locationId ?? options.stores[0]?.locationId ?? "";
  const kit = defaults.kitId ? options.kits.find((k) => k.id === defaults.kitId) : null;
  const [target, setTarget] = useState<NonNullable<IssueDefaults["target"]>>(
    defaults.target ?? (defaults.assetId || options.machines.length ? "MACHINE" : "PERSON"),
  );
  const [assetId, setAssetId] = useState(defaults.assetId ?? "");
  const [machineFilter, setMachineFilter] = useState("");
  const [employeeId, setEmployeeId] = useState(defaults.employeeId ?? "");
  const [departmentId, setDepartmentId] = useState("");
  const [locationId, setLocationId] = useState(defaultStore);
  const [kitId, setKitId] = useState(kit?.id ?? "");
  const [lines, setLines] = useState<Line[]>(
    kit ? kit.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })) : defaults.itemId ? [{ itemId: defaults.itemId, quantity: 1 }] : [],
  );
  const [, formAction, pending] = useStockAction(issueStock, onDone);

  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const machine: StockFormMachine | undefined = options.machines.find((m) => m.id === assetId);
  const machineItems = machine ? machine.itemIds.map((id) => itemById.get(id)).filter((i): i is StockFormItem => Boolean(i)) : [];
  const shownMachines = options.machines.filter((m) => {
    const q = machineFilter.trim().toLowerCase();
    if (!q) return true;
    return [m.label, m.assetNumber, m.product, m.locationName, m.holderName].some((v) => v?.toLowerCase().includes(q));
  });

  const toggle = (itemId: string) =>
    setLines((current) => (current.some((l) => l.itemId === itemId) ? current.filter((l) => l.itemId !== itemId) : [...current, { itemId, quantity: 1 }]));
  const add = (item: StockFormItem) =>
    setLines((current) => (current.some((l) => l.itemId === item.id) ? current.map((l) => (l.itemId === item.id ? { ...l, quantity: l.quantity + 1 } : l)) : [...current, { itemId: item.id, quantity: 1 }]));

  const short = lines.filter((l) => (itemById.get(l.itemId)?.onHand[locationId] ?? 0) < l.quantity);
  const goingLow = lines.filter((l) => {
    const item = itemById.get(l.itemId);
    if (!item) return false;
    const after = (item.onHand[locationId] ?? 0) - l.quantity;
    return after >= 0 && (item.low[locationId] ?? 0) > 0 && after <= item.low[locationId];
  });
  const total = lines.reduce((n, l) => n + l.quantity, 0);
  const storeName = options.stores.find((s) => s.locationId === locationId)?.name ?? "this store";

  if (options.stores.length === 0) {
    return <p className="text-sm text-muted-foreground">Add a store first (Setup → Stores), then receive stock into it.</p>;
  }

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <input type="hidden" name="locationId" value={locationId} />
      {target === "MACHINE" ? <input type="hidden" name="assetId" value={assetId} /> : null}
      {target === "DEPARTMENT" ? <input type="hidden" name="departmentId" value={departmentId} /> : null}
      {defaults.ticketId ? <input type="hidden" name="ticketId" value={defaults.ticketId} /> : null}
      {kitId ? <input type="hidden" name="kitId" value={kitId} /> : null}

      <Segmented
        label="Who or what it is for"
        value={target}
        onChange={setTarget}
        options={[
          { value: "MACHINE", label: "A machine" },
          { value: "PERSON", label: "A person" },
          { value: "DEPARTMENT", label: "A department" },
          { value: "NONE", label: "General use" },
        ]}
      />

      {target === "MACHINE" ? (
        <div>
          <label className={labelClass} htmlFor="issue-machine">
            Machine
          </label>
          {options.machines.length > 6 ? (
            <Input
              className="mb-2"
              placeholder="Filter by name, asset number or place"
              aria-label="Filter machines"
              value={machineFilter}
              onChange={(e) => setMachineFilter(e.target.value)}
            />
          ) : null}
          <select
            id="issue-machine"
            className={selectClass}
            value={assetId}
            onChange={(e) => {
              setAssetId(e.target.value);
              setLines([]);
            }}
          >
            <option value="">Choose a machine…</option>
            {shownMachines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.assetNumber}
                {m.locationName ? ` · ${m.locationName}` : ""}
              </option>
            ))}
          </select>
          {options.machines.length === 0 ? (
            <p className={hintClass}>No machine has supplies linked yet. Open an item and add the printer model it fits.</p>
          ) : machine ? (
            <p className={hintClass}>
              {machine.product}
              {machine.holderName ? ` · with ${machine.holderName}` : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      {target === "PERSON" || target === "MACHINE" ? (
        <div>
          <label className={labelClass} htmlFor="issue-person">
            {target === "PERSON" ? "Person" : "Collected by (optional)"}
          </label>
          <select id="issue-person" name="employeeId" className={selectClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">{target === "PERSON" ? "Choose a person…" : "Not recorded"}</option>
            {options.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.detail ? ` · ${p.detail}` : ""}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {target === "DEPARTMENT" ? (
        <div>
          <label className={labelClass} htmlFor="issue-dept">
            Department
          </label>
          <select id="issue-dept" className={selectClass} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Choose a department…</option>
            {options.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div>
        <label className={labelClass} htmlFor="issue-store">
          From store
        </label>
        <select id="issue-store" className={selectClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          {options.stores.map((s) => (
            <option key={s.locationId} value={s.locationId}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {target === "MACHINE" && machine ? (
        <fieldset>
          <legend className={labelClass}>
            What it takes <span className="font-normal text-muted-foreground">— only supplies that fit this machine</span>
          </legend>
          {machineItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing is linked to this machine yet. Add items below.</p>
          ) : (
            <div className="grid gap-2">
              {machineItems.map((item) => {
                const selected = lines.some((l) => l.itemId === item.id);
                const have = item.onHand[locationId] ?? 0;
                const last = weeksAgo(machine.lastByItem[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggle(item.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                      selected ? "border-primary bg-tint" : "border-border hover:bg-muted/60",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn("size-4 shrink-0 rounded-full border-2", selected ? "border-[5px] border-primary" : "border-border-strong")}
                    />
                    <ColourDot colour={item.colour} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.name}</span>
                      <span className="block text-xs text-muted-foreground">{last ? `Last changed ${last}` : "Not issued to it yet"}</span>
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                        have <= 0 ? "bg-destructive-bg text-destructive" : have <= (item.low[locationId] ?? 0) ? "bg-warning-bg text-warning-ink" : "bg-success-bg text-success",
                      )}
                    >
                      {have} in store
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
      ) : null}

      <div className="space-y-2">
        <p className={labelClass}>{target === "MACHINE" && machine ? "Items to issue" : "Items"}</p>
        {lines.length === 0 ? <p className="text-sm text-muted-foreground">Nothing chosen yet.</p> : null}
        {lines.map((line) => {
          const item = itemById.get(line.itemId);
          if (!item) return null;
          const have = item.onHand[locationId] ?? 0;
          return (
            <div key={line.itemId} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
              <ColourDot colour={item.colour} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.name}</span>
                <span className={cn("block text-xs", have < line.quantity ? "text-destructive" : "text-muted-foreground")}>
                  {quantityLabel(have, item.unit)} in {storeName}
                </span>
              </span>
              <Stepper
                label={item.name}
                value={line.quantity}
                onChange={(quantity) => setLines((current) => current.map((l) => (l.itemId === line.itemId ? { ...l, quantity } : l)))}
              />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} onClick={() => toggle(line.itemId)}>
                <Trash2 />
              </Button>
            </div>
          );
        })}
        <div className="grid gap-2 sm:grid-cols-2">
          <ItemPicker items={options.items} exclude={lines.map((l) => l.itemId)} onPick={add} />
          <ScanBox items={options.items} onFound={add} />
        </div>
        {options.kits.length ? (
          <select
            className={selectClass}
            aria-label="Issue a kit"
            value={kitId}
            onChange={(e) => {
              const chosen = options.kits.find((k) => k.id === e.target.value);
              setKitId(chosen?.id ?? "");
              if (chosen) setLines(chosen.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })));
            }}
          >
            <option value="">Or issue a kit…</option>
            {options.kits.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {target === "MACHINE" ? (
          <div>
            <label className={labelClass} htmlFor="issue-meter">
              Page count now <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input id="issue-meter" name="meterReading" inputMode="numeric" placeholder="e.g. 48912" />
            <p className={hintClass}>Shows cost per page and spots early swaps.</p>
          </div>
        ) : null}
        <div>
          <label className={labelClass} htmlFor="issue-date">
            Date
          </label>
          <Input id="issue-date" name="occurredOn" type="date" defaultValue={todayTT()} max={todayTT()} />
        </div>
      </div>
      <div>
        <label className={labelClass} htmlFor="issue-note">
          Note <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea id="issue-note" name="note" rows={2} placeholder="e.g. streaks on the page" />
      </div>

      {short.length ? (
        <p role="alert" className="rounded-lg bg-destructive-bg px-3 py-2 text-sm text-destructive">
          Not enough in {storeName}: {short.map((l) => itemById.get(l.itemId)?.name).join(", ")}. Choose another store or receive more.
        </p>
      ) : goingLow.length ? (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink">
          After this, {goingLow.map((l) => itemById.get(l.itemId)?.name).join(", ")} will be at or below the low level in {storeName}. The people who manage supplies are told.
        </p>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            pending ||
            lines.length === 0 ||
            short.length > 0 ||
            (target === "MACHINE" && !assetId) ||
            (target === "PERSON" && !employeeId) ||
            (target === "DEPARTMENT" && !departmentId)
          }
        >
          {pending ? "Issuing…" : `Issue ${total || ""} item${total === 1 ? "" : "s"}`.replace("  ", " ")}
        </Button>
      </div>
    </form>
  );
}

// ─── Receive ─────────────────────────────────────────────────────────────────

export type ReceiveLine = { itemId: string; quantity: number; unitCost: string; expiresOn: string; orderLineId?: string; ordered?: number };

export type ReceiveDefaults = {
  locationId?: string;
  supplierId?: string;
  itemId?: string;
  orderId?: string;
  orderNumber?: string;
  lines?: ReceiveLine[];
};

export function ReceiveDrawer({ options, defaults = {}, trigger }: { options: StockFormOptions; defaults?: ReceiveDefaults; trigger?: ReactElement }) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      width="lg"
      title="Receive stock"
      description={defaults.orderNumber ? `Delivery for order ${defaults.orderNumber}.` : "Book a delivery into a store. Prices feed the average cost and price history."}
      leading={<PackagePlus aria-hidden className="mt-1 size-5 text-primary" />}
    >
      {open ? <ReceiveForm options={options} defaults={defaults} onDone={() => setOpen(false)} /> : null}
    </Drawer>
  );
}

function ReceiveForm({ options, defaults, onDone }: { options: StockFormOptions; defaults: ReceiveDefaults; onDone: () => void }) {
  const itemById = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const newLine = (item: StockFormItem): ReceiveLine => ({
    itemId: item.id,
    quantity: 1,
    unitCost: item.preferredPrice !== null ? item.preferredPrice.toFixed(2) : item.unitCost !== null ? item.unitCost.toFixed(2) : "",
    expiresOn: "",
  });
  const first = defaults.itemId ? itemById.get(defaults.itemId) : undefined;
  const [lines, setLines] = useState<ReceiveLine[]>(defaults.lines ?? (first ? [newLine(first)] : []));
  const [supplierId, setSupplierId] = useState(defaults.supplierId ?? first?.preferredSupplierId ?? "");
  const [locationId, setLocationId] = useState(
    defaults.locationId ?? options.stores.find((s) => s.isDefault)?.locationId ?? options.stores[0]?.locationId ?? "",
  );
  const [, formAction, pending] = useStockAction(receiveStock, onDone);

  const add = (item: StockFormItem) => {
    if (!supplierId && item.preferredSupplierId) setSupplierId(item.preferredSupplierId);
    setLines((current) =>
      current.some((l) => l.itemId === item.id && !l.orderLineId)
        ? current.map((l) => (l.itemId === item.id && !l.orderLineId ? { ...l, quantity: l.quantity + 1 } : l))
        : [...current, newLine(item)],
    );
  };
  const update = (index: number, patch: Partial<ReceiveLine>) =>
    setLines((current) => current.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const total = lines.reduce((sum, l) => sum + (Number(l.unitCost) || 0) * l.quantity, 0);
  const units = lines.reduce((n, l) => n + l.quantity, 0);
  const shortLines = lines.filter((l) => l.ordered !== undefined && l.quantity < l.ordered);

  if (options.stores.length === 0) {
    return <p className="text-sm text-muted-foreground">Add a store first (Setup → Stores).</p>;
  }

  return (
    <form action={formAction} className="space-y-5">
      <input
        type="hidden"
        name="lines"
        value={JSON.stringify(lines.filter((l) => l.quantity > 0).map(({ ordered: _ordered, ...l }) => l))}
      />
      {defaults.orderId ? <input type="hidden" name="orderId" value={defaults.orderId} /> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="rcv-supplier">
            Supplier
          </label>
          <select id="rcv-supplier" name="supplierId" className={selectClass} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} disabled={Boolean(defaults.orderId)}>
            <option value="">Not recorded</option>
            {options.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {defaults.orderId ? <input type="hidden" name="supplierId" value={supplierId} /> : null}
        </div>
        <div>
          <label className={labelClass} htmlFor="rcv-ref">
            Invoice or delivery note
          </label>
          <Input id="rcv-ref" name="reference" placeholder="e.g. INV-88241" />
        </div>
        <div>
          <label className={labelClass} htmlFor="rcv-store">
            Into store
          </label>
          <select id="rcv-store" name="locationId" className={selectClass} value={locationId} onChange={(e) => setLocationId(e.target.value)} disabled={Boolean(defaults.orderId)}>
            {options.stores.map((s) => (
              <option key={s.locationId} value={s.locationId}>
                {s.name}
              </option>
            ))}
          </select>
          {defaults.orderId ? <input type="hidden" name="locationId" value={locationId} /> : null}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Item</th>
              {defaults.orderId ? <th className="px-3 py-2 text-right font-medium">Ordered</th> : null}
              <th className="px-3 py-2 text-right font-medium">Received</th>
              <th className="px-3 py-2 text-right font-medium">Unit cost</th>
              <th className="px-3 py-2 text-left font-medium">Expires</th>
              <th className="px-3 py-2 text-right font-medium">Line</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                  Add items below, or scan them.
                </td>
              </tr>
            ) : null}
            {lines.map((line, index) => {
              const item = itemById.get(line.itemId);
              if (!item) return null;
              return (
                <tr key={`${line.itemId}-${line.orderLineId ?? index}`} className="border-t border-border">
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium">
                      <ColourDot colour={item.colour} />
                      {item.name}
                    </span>
                  </td>
                  {defaults.orderId ? <td className="px-3 py-2 text-right tabular-nums">{line.ordered ?? "—"}</td> : null}
                  <td className="px-3 py-2 text-right">
                    <Input
                      aria-label={`Received ${item.name}`}
                      inputMode="numeric"
                      className="ml-auto h-8 w-20 text-right tabular-nums"
                      value={line.quantity}
                      onChange={(e) => update(index, { quantity: Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0) })}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Input
                      aria-label={`Unit cost of ${item.name}`}
                      inputMode="decimal"
                      className="ml-auto h-8 w-24 text-right tabular-nums"
                      value={line.unitCost}
                      placeholder="0.00"
                      onChange={(e) => update(index, { unitCost: e.target.value })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {item.tracksExpiry ? (
                      <Input aria-label={`Expiry of ${item.name}`} type="date" className="h-8 w-36" value={line.expiresOn} onChange={(e) => update(index, { expiresOn: e.target.value })} />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMoney((Number(line.unitCost) || 0) * line.quantity)}</td>
                  <td className="px-1">
                    {line.orderLineId ? null : (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${item.name}`} onClick={() => setLines((c) => c.filter((_, i) => i !== index))}>
                        <Trash2 />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {lines.length ? (
            <tfoot>
              <tr className="border-t border-border font-semibold">
                <td className="px-3 py-2" colSpan={defaults.orderId ? 5 : 4}>
                  Total
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(total)}</td>
                <td />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {shortLines.length ? (
        <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink">
          Short delivery: {shortLines.map((l) => `${itemById.get(l.itemId)?.name} (${(l.ordered ?? 0) - l.quantity} still to come)`).join(", ")}. It stays on order until it arrives or is cancelled.
        </p>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <ScanBox items={options.items} onFound={add} />
        <ItemPicker items={options.items} exclude={[]} onPick={add} />
      </div>
      <div className="sm:w-1/2">
        <label className={labelClass} htmlFor="rcv-date">
          Date received
        </label>
        <Input id="rcv-date" name="occurredOn" type="date" defaultValue={todayTT()} max={todayTT()} />
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || units === 0}>
          {pending ? "Saving…" : `Receive ${units} item${units === 1 ? "" : "s"}`}
        </Button>
      </div>
    </form>
  );
}

// ─── Adjust / write off / move / take back ───────────────────────────────────

type AdjustKind = "ADJUST" | "WRITE_OFF" | "TRANSFER" | "RETURN";

export function AdjustDrawer({
  options,
  itemId,
  locationId,
  kind = "ADJUST",
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  options: StockFormOptions;
  itemId?: string;
  locationId?: string;
  kind?: AdjustKind;
  trigger?: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (next: boolean) => {
    setInnerOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title="Change stock"
      description="Correct a count, write off, move between stores or take something back."
      leading={<SlidersHorizontal aria-hidden className="mt-1 size-5 text-primary" />}
    >
      {open ? <AdjustForm options={options} itemId={itemId} locationId={locationId} kind={kind} onDone={() => setOpen(false)} /> : null}
    </Drawer>
  );
}

function AdjustForm({
  options,
  itemId: defaultItem,
  locationId: defaultStore,
  kind: defaultKind,
  onDone,
}: {
  options: StockFormOptions;
  itemId?: string;
  locationId?: string;
  kind: AdjustKind;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<AdjustKind>(defaultKind);
  const [itemId, setItemId] = useState(defaultItem ?? "");
  const [locationId, setLocationId] = useState(defaultStore ?? options.stores.find((s) => s.isDefault)?.locationId ?? options.stores[0]?.locationId ?? "");
  const [direction, setDirection] = useState<"up" | "down">("down");
  const [quantity, setQuantity] = useState(1);
  const [, formAction, pending] = useStockAction(adjustStock, onDone);
  const item = options.items.find((i) => i.id === itemId);
  const have = item?.onHand[locationId] ?? 0;
  const outgoing = kind === "WRITE_OFF" || kind === "TRANSFER" || (kind === "ADJUST" && direction === "down");
  const after = outgoing ? have - quantity : have + quantity;

  return (
    <form action={formAction} className="space-y-5">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="quantity" value={quantity} />
      <Segmented
        label="What happened"
        value={kind}
        onChange={setKind}
        options={[
          { value: "ADJUST", label: "Correct the count" },
          { value: "WRITE_OFF", label: "Write off" },
          { value: "TRANSFER", label: "Move store" },
          { value: "RETURN", label: "Take back" },
        ]}
      />
      <div>
        <label className={labelClass} htmlFor="adj-item">
          Item
        </label>
        <select id="adj-item" name="itemId" className={selectClass} value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">Choose an item…</option>
          {options.items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="adj-store">
            {kind === "TRANSFER" ? "From store" : kind === "RETURN" ? "Back into store" : "Store"}
          </label>
          <select id="adj-store" name="locationId" className={selectClass} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {options.stores.map((s) => (
              <option key={s.locationId} value={s.locationId}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {kind === "TRANSFER" ? (
          <div>
            <label className={labelClass} htmlFor="adj-to">
              To store
            </label>
            <select id="adj-to" name="toLocationId" className={selectClass} defaultValue="">
              <option value="">Choose…</option>
              {options.stores
                .filter((s) => s.locationId !== locationId)
                .map((s) => (
                  <option key={s.locationId} value={s.locationId}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>
        ) : null}
      </div>
      {kind === "ADJUST" ? (
        <Segmented
          label="Up or down"
          value={direction}
          onChange={setDirection}
          options={[
            { value: "down", label: "Fewer on the shelf" },
            { value: "up", label: "More on the shelf" },
          ]}
        />
      ) : null}
      {kind === "RETURN" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="adj-machine">
              From machine
            </label>
            <select id="adj-machine" name="assetId" className={selectClass} defaultValue="">
              <option value="">Not a machine</option>
              {options.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} · {m.assetNumber}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="adj-person">
              From person
            </label>
            <select id="adj-person" name="employeeId" className={selectClass} defaultValue="">
              <option value="">Not recorded</option>
              {options.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <p className={labelClass}>How many</p>
          <Stepper label={item?.name ?? "items"} value={quantity} onChange={setQuantity} />
        </div>
        {item ? (
          <p className="text-sm text-muted-foreground">
            {have} now → <span className={cn("font-semibold", after < 0 ? "text-destructive" : "text-foreground")}>{after}</span> after
          </p>
        ) : null}
      </div>
      {kind === "ADJUST" || kind === "WRITE_OFF" ? (
        <div>
          <label className={labelClass} htmlFor="adj-reason">
            Reason
          </label>
          <select id="adj-reason" name="reason" className={selectClass} defaultValue="">
            <option value="">Choose a reason…</option>
            {ADJUST_REASONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="adj-date">
            Date
          </label>
          <Input id="adj-date" name="occurredOn" type="date" defaultValue={todayTT()} max={todayTT()} />
        </div>
      </div>
      <div>
        <label className={labelClass} htmlFor="adj-note">
          Note <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Textarea id="adj-note" name="note" rows={2} />
      </div>
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !itemId || after < 0}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}
