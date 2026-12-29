"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, ScanBarcode, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { postMovement } from "@/src/modules/inventory/actions/post-movements";
import { StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { FieldError, hintClass, labelClass, selectClass } from "@/src/modules/inventory/components/settings-forms";
import { useInventoryAction } from "@/src/modules/inventory/components/use-inventory-action";
import type { MovementItemOption, MovementOptions } from "@/src/modules/inventory/data/get-movements";
import { brandKeyOf, brandOptions, colourOptions, departmentsWithAssets, equipmentTypeOf, matchingAssets, typeOptions } from "@/src/modules/inventory/lib/issue-chain";
import { quantityLabel, stockStatus, STATUS_ORDER } from "@/src/modules/inventory/lib/levels";
import {
  CORRECTION_KINDS,
  kindPutsTo,
  kindTakesFrom,
  type MovementKind,
  type RecipientType,
} from "@/src/modules/inventory/lib/movements";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

type Line = {
  key: number;
  itemId: string;
  unitId: string;
  quantity: string;
  unitCost: string;
  batchNumber: string;
  expiresOn: string;
  batchId: string;
};

const VERB: Record<MovementKind, string> = {
  receive: "Receive",
  issue: "Issue",
  transfer: "Move",
  return: "Take back",
  adjust: "Correct",
  damaged: "Record",
  expired: "Record",
  writeoff: "Write off",
};

const REASON_HINT: Partial<Record<MovementKind, string>> = {
  adjust: "e.g. Counted 12 on the shelf, the system said 10",
  damaged: "e.g. Box crushed in storage",
  expired: "e.g. Past its use-by date",
  writeoff: "e.g. Lost, cannot be found",
};

/** An order being received: what is still to come, and a mark that changes when some of it arrives. */
export type ReceiveOrder = { recordId: string; reference: string; supplier: string | null; seen: string; lines: { itemId: string; quantity: number; unitPrice: number }[] };

/** Issue: what "For" offers, machines first; a department on its own is the last choice. */
const ISSUE_FOR: { value: RecipientType; label: string }[] = [
  { value: "ASSET", label: "A machine or equipment" },
  { value: "EMPLOYEE", label: "A person" },
  { value: "LOCATION", label: "A place" },
  { value: "PROJECT", label: "A project or event" },
  { value: "OTHER", label: "Something else" },
  { value: "DEPARTMENT", label: "The department only" },
];

function matches(item: MovementItemOption, q: string): boolean {
  const needle = q.toLowerCase();
  return [item.name, item.sku, item.barcode, item.brand, item.model, item.colour, item.categoryPath, ...item.packs.map((p) => p.barcode)]
    .filter((v): v is string => Boolean(v))
    .some((v) => v.toLowerCase().includes(needle));
}

function factorOf(item: MovementItemOption, unitId: string): number {
  if (unitId === item.baseUnit.id) return 1;
  return item.packs.find((p) => p.unitId === unitId)?.factor ?? 1;
}

function availableAt(item: MovementItemOption, locationId: string, batchId?: string): number {
  return item.stock.filter((s) => s.locationId === locationId && (batchId === undefined || (s.batchId ?? "") === batchId)).reduce((n, s) => n + s.available, 0);
}

/** First-expiring batch with stock at the location (first expiry, first out). */
function firstBatch(item: MovementItemOption, locationId: string): string {
  for (const b of item.batches) if (availableAt(item, locationId, b.id) > 0) return b.id;
  return "";
}

/**
 * Receive, issue, move or take back stock: scan or search to add lines,
 * choose the places and who it is for, and see what is left before posting.
 */
export function MovementForm({
  kind,
  options,
  formKey,
  today,
  showCost,
  initialItemId,
  initialLocationId,
  initialAssetId,
  initialEmployeeId,
  canAddTypes = false,
  canSetUpFields = false,
  order = null,
}: {
  kind: MovementKind;
  options: MovementOptions;
  formKey: string;
  today: string;
  showCost: boolean;
  initialItemId?: string | null;
  initialLocationId?: string | null;
  initialAssetId?: string | null;
  /** Issue: start with this person as the recipient (from a starter's joining tab). */
  initialEmployeeId?: string | null;
  /** May add asset categories (Assets → Setup): shows the "Add a type" link. */
  canAddTypes?: boolean;
  /** May change Inventory settings: shows the Colour field hint. */
  canSetUpFields?: boolean;
  /** Receive: the order this delivery is for, with what is still to come. */
  order?: ReceiveOrder | null;
}) {
  const [state, formAction, pending] = useInventoryAction(postMovement);
  const byId = useMemo(() => new Map(options.items.map((i) => [i.id, i])), [options.items]);
  const defaultLocation = options.locations.find((l) => l.id === initialLocationId)?.id ?? options.locations.find((l) => l.isDefault)?.id ?? options.locations[0]?.id ?? "";
  const startItem = initialItemId ? byId.get(initialItemId) : undefined;
  const [direction, setDirection] = useState<"add" | "remove">("remove");
  const takes = kindTakesFrom(kind, direction);
  const puts = kindPutsTo(kind, direction);
  const correction = CORRECTION_KINDS.includes(kind);
  const firstFrom =
    startItem && kindTakesFrom(kind) && availableAt(startItem, defaultLocation) <= 0
      ? (startItem.stock.find((s) => s.available > 0)?.locationId ?? defaultLocation)
      : defaultLocation;
  const [from, setFrom] = useState(firstFrom);
  const [to, setTo] = useState(kind === "transfer" ? (options.locations.find((l) => l.id !== firstFrom)?.id ?? "") : defaultLocation);
  const nextKey = useRef(1);
  const makeLine = (key: number, item: MovementItemOption, unitId: string, location: string): Line => ({
    key,
    itemId: item.id,
    unitId,
    quantity: "1",
    unitCost: "",
    batchNumber: "",
    expiresOn: "",
    batchId: item.tracksBatches && kindTakesFrom(kind, direction) ? firstBatch(item, location) : "",
  });
  const [lines, setLines] = useState<Line[]>(() => {
    if (order) {
      return order.lines.flatMap((l, index) => {
        const item = byId.get(l.itemId);
        return item ? [{ ...makeLine(-1 - index, item, item.baseUnit.id, firstFrom), quantity: String(l.quantity), unitCost: showCost && l.unitPrice > 0 ? l.unitPrice.toFixed(2) : "" }] : [];
      });
    }
    return startItem ? [makeLine(0, startItem, startItem.baseUnit.id, firstFrom)] : [];
  });
  const [search, setSearch] = useState("");
  const startAsset = initialAssetId && options.assets.some((a) => a.id === initialAssetId) ? initialAssetId : "";
  const startEmployee = !startAsset && initialEmployeeId && options.employees.some((e) => e.id === initialEmployeeId) ? initialEmployeeId : "";
  const startAssetRow = options.assets.find((a) => a.id === startAsset);
  const issuing = kind === "issue";
  // Issue and take back share the machine and department choices (take back: "from").
  const chain = issuing || kind === "return";
  const [recipientType, setRecipientType] = useState<RecipientType | "">(issuing ? (startAsset ? "ASSET" : "EMPLOYEE") : "");
  // Issue to a machine, one choice at a time: equipment type, brand (optional), then the machine.
  const [equipType, setEquipType] = useState(startAssetRow ? equipmentTypeOf(startAssetRow).key : "");
  const [brand, setBrand] = useState(startAssetRow ? brandKeyOf(startAssetRow.manufacturer) || "" : "");
  const [assetPlace, setAssetPlace] = useState("");
  const [assetId, setAssetId] = useState(startAsset);
  // Issue: the department is its own field, starting with the machine's or the person's.
  const [employeeId, setEmployeeId] = useState(startEmployee);
  const [departmentId, setDepartmentId] = useState(
    chain ? (startAssetRow?.departmentId ?? options.employees.find((e) => e.id === startEmployee)?.departmentId ?? "") : "",
  );
  const [showAllStock, setShowAllStock] = useState(false);
  const [showAllDepartments, setShowAllDepartments] = useState(false);
  const [colour, setColour] = useState("");
  const types = useMemo(() => typeOptions(options.assets), [options.assets]);
  const brands = useMemo(() => brandOptions(options.assets, equipType), [options.assets, equipType]);
  const assetPlaces = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of options.assets) if (a.placeId && a.place && !seen.has(a.placeId)) seen.set(a.placeId, a.place);
    return [...seen].map(([id, label]) => ({ id, label })).sort((x, y) => x.label.localeCompare(y.label));
  }, [options.assets]);
  const chosenAsset = recipientType === "ASSET" ? options.assets.find((a) => a.id === assetId) : undefined;
  const fittingItems = (chosenAsset?.fits ?? []).map((id) => byId.get(id)).filter((i): i is MovementItemOption => Boolean(i));
  const fitColours = colourOptions(fittingItems);
  const shownFits = colour ? fittingItems.filter((i) => i.colour?.toLowerCase() === colour.toLowerCase()) : fittingItems;
  // A machine with stock linked to it: offer only what fits, unless asked for everything (paper, cables).
  const onlyFits = issuing && Boolean(chosenAsset) && fittingItems.length > 0 && !showAllStock;
  const searchRef = useRef<HTMLInputElement>(null);

  const suggestions = search.trim() ? (onlyFits ? shownFits : options.items).filter((i) => matches(i, search.trim())).slice(0, 8) : [];

  function chooseAsset(id: string) {
    setAssetId(id);
    setColour("");
    const asset = options.assets.find((a) => a.id === id);
    if (asset?.departmentId) setDepartmentId(asset.departmentId);
  }

  function chooseEmployee(id: string) {
    setEmployeeId(id);
    const person = options.employees.find((e) => e.id === id);
    if (person?.departmentId) setDepartmentId(person.departmentId);
  }

  function add(item: MovementItemOption, unitId = item.baseUnit.id) {
    setLines((current) => {
      const same = current.find((l) => l.itemId === item.id && l.unitId === unitId && !l.batchNumber);
      if (same) return current.map((l) => (l === same ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) } : l));
      return [...current, makeLine(nextKey.current++, item, unitId, from)];
    });
    setSearch("");
    searchRef.current?.focus();
  }

  function pickFromSearch() {
    const q = search.trim().toLowerCase();
    if (!q) return;
    for (const item of onlyFits ? fittingItems : options.items) {
      if (item.barcode?.toLowerCase() === q || item.sku.toLowerCase() === q) return add(item);
      const pack = item.packs.find((p) => p.barcode?.toLowerCase() === q);
      if (pack) return add(item, pack.unitId);
    }
    if (suggestions[0]) add(suggestions[0]);
  }

  const update = (key: number, patch: Partial<Line>) => setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: number) => setLines((current) => current.filter((l) => l.key !== key));

  function changeFrom(value: string) {
    setFrom(value);
    setLines((current) => current.map((l) => {
      const item = byId.get(l.itemId);
      return item?.tracksBatches ? { ...l, batchId: firstBatch(item, value) } : l;
    }));
  }

  const payload = JSON.stringify(
    lines.map((l) => ({
      itemId: l.itemId,
      unitId: l.unitId,
      quantity: l.quantity,
      unitCost: l.unitCost || null,
      batchNumber: l.batchNumber || null,
      expiresOn: l.expiresOn || null,
      batchId: l.batchId || null,
    })),
  );
  const shortLines = lines.filter((l) => {
    if (!takes) return false;
    const item = byId.get(l.itemId);
    if (!item) return false;
    return (Number(l.quantity) || 0) * factorOf(item, l.unitId) > availableAt(item, from, item.tracksBatches ? l.batchId : undefined);
  });
  const chainAssets = chain ? matchingAssets(options.assets, equipType, brand) : options.assets;
  const placeAssets = assetPlace ? chainAssets.filter((a) => a.placeId === assetPlace || a.id === assetId) : chainAssets;
  // To a machine, once a type, brand, place or machine is chosen: only the departments
  // that have a matching machine assigned (unless asked for every department).
  const narrowDepartments = recipientType === "ASSET" && Boolean(equipType || brand || assetPlace || chosenAsset) && !showAllDepartments;
  const matchedDepartments = narrowDepartments ? departmentsWithAssets(options.departments, placeAssets, departmentId) : options.departments;
  const departmentChoices = matchedDepartments.length > 0 ? matchedDepartments : options.departments;
  const departmentsNarrowed = departmentChoices.length < options.departments.length;

  if (options.locations.length === 0) {
    return (
      <CalmCard title="No stock locations yet">
        <p className="text-sm text-muted-foreground">
          Choose the store rooms, shelves or bins that hold stock first, in{" "}
          <Link href="/assets/inventory/settings/stock-locations" className="text-primary hover:underline">
            Inventory settings
          </Link>
          .
        </p>
      </CalmCard>
    );
  }

  return (
    <form onSubmit={formAction} className="space-y-4" data-testid={`movement-form-${kind}`}>
      <UnsavedFormGuard state={state} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="formKey" value={formKey} />
      <input type="hidden" name="lines" value={payload} />
      {order ? (
        <>
          <input type="hidden" name="orderId" value={order.recordId} />
          <input type="hidden" name="orderSeen" value={order.seen} />
          <p className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground" data-testid="receive-order-note">
            Filled in from order <span className="font-medium text-foreground">{order.reference}</span>. Change any amount that is different, and remove what didn&apos;t come. The rest stays on order.
          </p>
        </>
      ) : null}

      <CalmCard title={kind === "receive" ? "Delivery" : kind === "issue" || kind === "transfer" ? "From and to" : kind === "return" ? "Coming back" : "Where and why"}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kind === "adjust" ? (
            <div>
              <label htmlFor="mv-direction" className={labelClass}>
                Correction
              </label>
              <select id="mv-direction" name="direction" value={direction} onChange={(e) => setDirection(e.target.value === "add" ? "add" : "remove")} className={selectClass}>
                <option value="remove">Fewer than recorded: take away</option>
                <option value="add">More than recorded: add</option>
              </select>
            </div>
          ) : null}
          {takes ? (
            <div>
              <label htmlFor="mv-from" className={labelClass}>
                {kind === "issue" ? "Issue from" : kind === "transfer" ? "Move from" : "At"}
              </label>
              <select id="mv-from" name="fromLocationId" value={from} onChange={(e) => changeFrom(e.target.value)} className={selectClass}>
                {options.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.path}
                  </option>
                ))}
              </select>
              <FieldError state={state} name="fromLocationId" />
            </div>
          ) : null}
          {puts ? (
            <div>
              <label htmlFor="mv-to" className={labelClass}>
                {kind === "receive" ? "Put into" : kind === "transfer" ? "Move to" : kind === "adjust" ? "At" : "Put back into"}
              </label>
              <select id="mv-to" name="toLocationId" value={to} onChange={(e) => setTo(e.target.value)} className={selectClass}>
                {kind === "transfer" ? <option value="">Choose…</option> : null}
                {options.locations
                  .filter((l) => kind !== "transfer" || l.id !== from)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.path}
                    </option>
                  ))}
              </select>
              <FieldError state={state} name="toLocationId" />
            </div>
          ) : null}

          {chain ? (
            <>
              <div>
                <label htmlFor="mv-recipient-type" className={labelClass}>
                  {issuing ? "For" : "From"}
                </label>
                <select
                  id="mv-recipient-type"
                  name="recipientType"
                  value={recipientType}
                  onChange={(e) => setRecipientType(e.target.value as RecipientType | "")}
                  className={selectClass}
                >
                  {issuing ? null : <option value="">Not recorded</option>}
                  {ISSUE_FOR.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <FieldError state={state} name="recipientType" />
              </div>
              {recipientType === "ASSET" ? (
                <>
                  <div>
                    <label htmlFor="mv-equip-type" className={labelClass}>
                      Equipment type
                    </label>
                    <select
                      id="mv-equip-type"
                      value={equipType}
                      onChange={(e) => {
                        const next = e.target.value;
                        setEquipType(next);
                        setBrand("");
                        if (chosenAsset && next && equipmentTypeOf(chosenAsset).key !== next) chooseAsset("");
                      }}
                      className={selectClass}
                    >
                      <option value="">Any type</option>
                      {types.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label} ({t.count})
                        </option>
                      ))}
                    </select>
                    {canAddTypes ? (
                      <p className={hintClass}>
                        From the asset categories.{" "}
                        <Link href="/assets/setup?view=categories&add=1" className="underline">
                          Add a type
                        </Link>
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <label htmlFor="mv-brand" className={labelClass}>
                      Brand
                    </label>
                    <select
                      id="mv-brand"
                      value={brand}
                      onChange={(e) => {
                        const next = e.target.value;
                        setBrand(next);
                        if (chosenAsset && next && !matchingAssets([chosenAsset], equipType, next).length) chooseAsset("");
                      }}
                      className={selectClass}
                    >
                      <option value="">Any brand</option>
                      {brands.map((b) => (
                        <option key={b.key} value={b.key}>
                          {b.label} ({b.count})
                        </option>
                      ))}
                    </select>
                  </div>
                  {assetPlaces.length > 1 ? (
                    <div>
                      <label htmlFor="mv-asset-place" className={labelClass}>
                        Where
                      </label>
                      <select id="mv-asset-place" value={assetPlace} onChange={(e) => setAssetPlace(e.target.value)} className={selectClass}>
                        <option value="">Any place</option>
                        {assetPlaces.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  <div>
                    <label htmlFor="mv-recipient" className={labelClass}>
                      Asset
                    </label>
                    <select id="mv-recipient" name="recipientId" value={assetId} onChange={(e) => chooseAsset(e.target.value)} className={selectClass}>
                      <option value="">{`Choose… (${placeAssets.length} match${placeAssets.length === 1 ? "" : "es"})`}</option>
                      {placeAssets.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <FieldError state={state} name="recipientId" />
                  </div>
                </>
              ) : recipientType === "EMPLOYEE" ? (
                <div>
                  <label htmlFor="mv-recipient" className={labelClass}>
                    Person
                  </label>
                  <select id="mv-recipient" name="recipientId" value={employeeId} onChange={(e) => chooseEmployee(e.target.value)} className={selectClass}>
                    <option value="">Choose…</option>
                    {options.employees.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <FieldError state={state} name="recipientId" />
                </div>
              ) : recipientType === "LOCATION" ? (
                <div>
                  <label htmlFor="mv-recipient" className={labelClass}>
                    Place
                  </label>
                  <select id="mv-recipient" name="recipientId" defaultValue="" className={selectClass}>
                    <option value="">Choose…</option>
                    {options.places.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <FieldError state={state} name="recipientId" />
                </div>
              ) : recipientType === "PROJECT" || recipientType === "OTHER" ? (
                <div>
                  <label htmlFor="mv-recipient" className={labelClass}>
                    Name
                  </label>
                  <Input id="mv-recipient" name="recipientText" placeholder={recipientType === "PROJECT" ? "e.g. Staff training day" : "Who or what"} />
                  <FieldError state={state} name="recipientText" />
                </div>
              ) : null}
              <div>
                <label htmlFor="mv-department" className={labelClass}>
                  Department
                </label>
                <select id="mv-department" name="departmentId" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={selectClass}>
                  <option value="">{recipientType === "DEPARTMENT" ? "Choose…" : "Not recorded"}</option>
                  {departmentChoices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
                {chosenAsset && chosenAsset.departmentId && chosenAsset.departmentId === departmentId ? (
                  <p className={hintClass}>The machine&apos;s department. Change it if the stock is for another.</p>
                ) : null}
                {departmentsNarrowed ? (
                  <p className={hintClass} data-testid="mv-department-narrowed">
                    Only departments with a matching machine.{" "}
                    <button type="button" className="underline" onClick={() => setShowAllDepartments(true)}>
                      Show all departments
                    </button>
                  </p>
                ) : recipientType === "ASSET" && showAllDepartments ? (
                  <p className={hintClass}>
                    <button type="button" className="underline" onClick={() => setShowAllDepartments(false)}>
                      Only departments with a matching machine
                    </button>
                  </p>
                ) : null}
                <FieldError state={state} name="departmentId" />
              </div>
            </>
          ) : null}

          {kind === "receive" ? (
            <>
              <div>
                <label htmlFor="mv-supplier" className={labelClass}>
                  Supplier
                </label>
                <select id="mv-supplier" name="supplierId" defaultValue={(order ? options.suppliers.find((s) => s.name.toLowerCase() === order.supplier?.trim().toLowerCase())?.id : startItem?.preferredSupplierId) ?? ""} className={selectClass}>
                  <option value="">Not recorded</option>
                  {options.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                {options.suppliers.length === 0 ? (
                  <p className={hintClass}>
                    <Link href="/assets/inventory/settings/suppliers" className="underline">
                      Add suppliers
                    </Link>{" "}
                    in settings.
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor="mv-reference" className={labelClass}>
                  Delivery note or invoice number
                </label>
                <Input id="mv-reference" name="reference" placeholder="optional" />
              </div>
            </>
          ) : null}

          <div>
            <label htmlFor="mv-date" className={labelClass}>
              {kind === "receive" ? "Received on" : kind === "issue" ? "Issued on" : kind === "transfer" ? "Moved on" : kind === "return" ? "Came back on" : "Date"}
            </label>
            <Input id="mv-date" name="occurredOn" type="date" defaultValue={today} max={today} />
            <FieldError state={state} name="occurredOn" />
          </div>
          <div className={kind === "receive" ? "" : "sm:col-span-2"}>
            <label htmlFor="mv-reason" className={labelClass}>
              {kind === "return" ? "Why it came back" : kind === "issue" ? "What it's for" : "Reason"}
            </label>
            <Input
              id="mv-reason"
              name="reason"
              required={kind === "return" || correction}
              placeholder={kind === "return" ? "e.g. Not needed, wrong item" : kind === "issue" ? "optional, e.g. Printer in Finance ran out" : (REASON_HINT[kind] ?? "optional")}
            />
            <FieldError state={state} name="reason" />
          </div>
        </div>
      </CalmCard>

      <CalmCard title="Items" meta={lines.length ? <span className="text-xs text-muted-foreground">{lines.length} line{lines.length === 1 ? "" : "s"}</span> : null}>
        {issuing && chosenAsset ? (
          fittingItems.length > 0 ? (
            <div className="mb-3 space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs" data-testid="fits-chosen-asset">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">Fits this machine</span>
                {fitColours.length > 0 ? (
                  <span className="flex flex-wrap items-center gap-1" role="group" aria-label="Colour">
                    <span className="ml-2 text-muted-foreground">Colour:</span>
                    {["", ...fitColours].map((c) => (
                      <Button key={c || "all"} type="button" size="xs" variant={colour === c ? "default" : "outline"} aria-pressed={colour === c} onClick={() => setColour(c)}>
                        {c || "All"}
                      </Button>
                    ))}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {shownFits.map((i) => {
                  const left = availableAt(i, from);
                  return (
                    <Button key={i.id} type="button" size="xs" variant="outline" onClick={() => add(i)} disabled={left <= 0} title={left <= 0 ? "None available here" : undefined}>
                      + {i.name}
                      {i.colour && !i.name.toLowerCase().includes(i.colour.toLowerCase()) ? ` · ${i.colour}` : ""} ({left})
                    </Button>
                  );
                })}
              </div>
              {fitColours.length === 0 && canSetUpFields ? (
                <p className="text-muted-foreground">
                  To choose by colour, add a Colour field to the stock category in{" "}
                  <Link href="/assets/inventory/settings/fields" className="underline">
                    Custom fields
                  </Link>
                  .
                </p>
              ) : null}
              <label className="flex items-center gap-2 text-muted-foreground">
                <input type="checkbox" checked={showAllStock} onChange={(e) => setShowAllStock(e.target.checked)} className="size-3.5" />
                Show all stock (for things that fit any machine, like paper)
              </label>
            </div>
          ) : (
            <p className="mb-3 text-xs text-muted-foreground" data-testid="no-fits-chosen-asset">
              Nothing is linked to this machine yet, so all stock shows. Link toner or parts to it on the stock item&apos;s page, under Fits.
            </p>
          )
        ) : null}
        <div className="relative">
          <label htmlFor="mv-search" className="sr-only">
            Scan a barcode or search for an item
          </label>
          <ScanBarcode className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            id="mv-search"
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                pickFromSearch();
              }
            }}
            autoFocus={!startItem}
            autoComplete="off"
            className="pl-9"
            placeholder={onlyFits ? "Scan or search what fits this machine, then Enter" : "Scan a barcode, or type a name, code or model, then Enter"}
          />
          {suggestions.length ? (
            <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-popover shadow-lg" role="listbox" aria-label="Matching items">
              {suggestions.map((item) => {
                const here = takes ? availableAt(item, from) : null;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      onClick={() => add(item)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{[item.sku, item.colour, item.categoryPath].filter(Boolean).join(" · ")}</span>
                      </span>
                      {here !== null ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{quantityLabel(here, item.baseUnit)} here</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : search.trim() ? (
            <p className={hintClass}>No item matches. Press Enter for an exact barcode or code.</p>
          ) : null}
        </div>
        <FieldError state={state} name="lines" />

        {lines.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Scan or search above to add the first item.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border">
            {lines.map((line) => {
              const item = byId.get(line.itemId);
              if (!item) return null;
              const factor = factorOf(item, line.unitId);
              const qty = (Number(line.quantity) || 0) * factor;
              const here = takes ? availableAt(item, from, item.tracksBatches ? line.batchId : undefined) : null;
              const total = item.stock.reduce((n, s) => n + s.available, 0);
              const after = kind === "transfer" ? total : takes ? total - qty : total + qty;
              const before = stockStatus(total, item.levels);
              const next = stockStatus(after, item.levels);
              const worse = takes && kind !== "transfer" && STATUS_ORDER.indexOf(next) < STATUS_ORDER.indexOf(before);
              const short = here !== null && qty > here;
              return (
                <li key={line.key} className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto]" data-testid="movement-line">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.sku}
                      {item.colour ? ` · ${item.colour}` : ""}
                      {here !== null ? ` · ${quantityLabel(here, item.baseUnit)} available here` : ` · ${quantityLabel(total, item.baseUnit)} in stock`}
                    </p>
                    {qty > 0 ? (
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        {factor !== 1 ? <span className="text-muted-foreground">= {quantityLabel(qty, item.baseUnit)}.</span> : null}
                        {short ? (
                          <span className="font-medium text-destructive">Only {quantityLabel(Math.max(here ?? 0, 0), item.baseUnit)} here.</span>
                        ) : kind !== "transfer" ? (
                          <>
                            <span className="text-muted-foreground">Afterwards {quantityLabel(after, item.baseUnit)} in stock</span>
                            {worse || !takes ? <StockStatusBadge status={next} /> : null}
                          </>
                        ) : null}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-24">
                      <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-qty-${line.key}`}>
                        Quantity
                      </label>
                      <Input
                        id={`mv-qty-${line.key}`}
                        inputMode="decimal"
                        value={line.quantity}
                        onChange={(e) => update(line.key, { quantity: e.target.value })}
                        aria-label={`Quantity of ${item.name}`}
                        aria-invalid={short || undefined}
                      />
                    </div>
                    <div className="w-32">
                      <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-unit-${line.key}`}>
                        Unit
                      </label>
                      <select id={`mv-unit-${line.key}`} value={line.unitId} onChange={(e) => update(line.key, { unitId: e.target.value })} className={selectClass}>
                        <option value={item.baseUnit.id}>{item.baseUnit.name}</option>
                        {item.packs.map((p) => (
                          <option key={p.unitId} value={p.unitId}>
                            {p.name} of {p.factor}
                          </option>
                        ))}
                      </select>
                    </div>
                    {kind === "receive" && showCost ? (
                      <div className="w-28">
                        <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-cost-${line.key}`}>
                          Cost per {(item.packs.find((p) => p.unitId === line.unitId)?.name ?? item.baseUnit.name).toLowerCase()}
                        </label>
                        <Input id={`mv-cost-${line.key}`} inputMode="decimal" value={line.unitCost} onChange={(e) => update(line.key, { unitCost: e.target.value })} placeholder="optional" />
                      </div>
                    ) : null}
                    {kind === "receive" && (item.tracksBatches || item.tracksExpiry) ? (
                      <>
                        <div className="w-28">
                          <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-batch-${line.key}`}>
                            Batch or lot
                          </label>
                          <Input id={`mv-batch-${line.key}`} value={line.batchNumber} onChange={(e) => update(line.key, { batchNumber: e.target.value })} />
                        </div>
                        {item.tracksExpiry ? (
                          <div className="w-36">
                            <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-exp-${line.key}`}>
                              Expires
                            </label>
                            <Input id={`mv-exp-${line.key}`} type="date" value={line.expiresOn} onChange={(e) => update(line.key, { expiresOn: e.target.value })} />
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {kind !== "receive" && item.tracksBatches ? (
                      <div className="w-40">
                        <label className="mb-1 block text-xs text-muted-foreground" htmlFor={`mv-bid-${line.key}`}>
                          Batch
                        </label>
                        <select id={`mv-bid-${line.key}`} value={line.batchId} onChange={(e) => update(line.key, { batchId: e.target.value })} className={selectClass}>
                          <option value="">Choose…</option>
                          {item.batches
                            .filter((b) => !takes || availableAt(item, from, b.id) > 0)
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.batchNumber}
                                {b.expiresOn ? ` · exp. ${b.expiresOn}` : ""}
                                {takes ? ` · ${availableAt(item, from, b.id)}` : ""}
                              </option>
                            ))}
                        </select>
                      </div>
                    ) : null}
                    <Button type="button" variant="ghost" size="icon" onClick={() => remove(line.key)} aria-label={`Remove ${item.name}`}>
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CalmCard>

      <CalmCard title={kind === "receive" ? "Notes and papers" : "Notes"}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={kind === "receive" ? "" : "sm:col-span-2"}>
            <label htmlFor="mv-notes" className={labelClass}>
              Notes
            </label>
            <Textarea id="mv-notes" name="notes" rows={2} />
          </div>
          {kind === "receive" ? (
            <div>
              <label htmlFor="mv-file" className={labelClass}>
                Attach the delivery note or invoice
              </label>
              <div className="flex gap-2">
                <Input id="mv-file" name="file" type="file" className="min-w-0 flex-1" />
                <div className="w-40 shrink-0">
                  <select name="documentKind" defaultValue="DELIVERY_NOTE" aria-label="Kind of paper" className={selectClass}>
                    <option value="DELIVERY_NOTE">Delivery note</option>
                    <option value="INVOICE">Invoice</option>
                    <option value="PURCHASE_ORDER">Purchase order</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
              </div>
              <FieldError state={state} name="file" />
            </div>
          ) : null}
        </div>
      </CalmCard>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || lines.length === 0 || shortLines.length > 0}>
          <Plus data-icon="inline-start" />
          {pending ? "Saving…" : `${VERB[kind]} ${lines.length === 1 ? "1 item" : `${lines.length} items`}`}
        </Button>
        <Button variant="ghost" nativeButton={false} render={<Link href="/assets?part=supplies" />}>
          Cancel
        </Button>
        {shortLines.length ? <p className="text-sm text-destructive">Not enough stock on {shortLines.length === 1 ? "one line" : `${shortLines.length} lines`}.</p> : null}
      </div>
    </form>
  );
}
