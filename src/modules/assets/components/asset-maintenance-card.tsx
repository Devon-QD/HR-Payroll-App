"use client";

import { useState } from "react";
import { CalendarClock, Gauge, Plus, Wrench } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import {
  addMaintenanceSchedule,
  correctOdometer,
  deleteMaintenance,
  deleteMaintenanceSchedule,
  recordMaintenance,
  updateMaintenance,
  updateMaintenanceSchedule,
  type MaintenanceFormState,
} from "@/src/modules/assets/actions/manage-maintenance";
import type { MaintenanceView } from "@/src/modules/assets/data/get-maintenance";
import { kmText, scheduleText } from "@/src/modules/assets/lib/odometer";
import { everyLabel, MAINTENANCE_KIND_LABELS, MAINTENANCE_KINDS } from "@/src/modules/assets/lib/maintenance";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: MaintenanceFormState = { status: "idle", message: "" };
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-foreground";
const selectClass = "flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";

type Action = (prev: MaintenanceFormState, formData: FormData) => Promise<MaintenanceFormState>;

/** Toast from the result itself (the form closes on success), then tell the caller. */
function useToastAction(action: Action, onDone?: () => void) {
  return useKeepValuesFormAction(async (prev: MaintenanceFormState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.status === "success") {
      toast.success(result.message);
      onDone?.();
    } else if (result.status === "error") toast.error(result.message);
    return result;
  }, idle, { resetOnSuccess: true });
}

function FieldError({ state, name }: { state: MaintenanceFormState; name: string }) {
  return state.status === "error" && state.field === name ? <p className="mt-1 text-xs text-destructive">{state.message}</p> : null;
}

const TONE = { overdue: "destructive", soon: "warning", later: "secondary" } as const;

function money(n: number, currency: string) {
  return new Intl.NumberFormat("en-TT", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(n);
}

type Visit = MaintenanceView["visits"][number];
type Schedule = MaintenanceView["schedules"][number];

function VisitForm({ assetId, visit, schedules, suppliers, today, showsCost, driven, onClose }: { assetId: string; driven: boolean; visit?: Visit; schedules: Schedule[]; suppliers: string[]; today: string; showsCost: boolean; onClose: () => void }) {
  const [state, formAction, pending] = useToastAction(visit ? updateMaintenance : recordMaintenance, onClose);
  const key = visit?.id ?? "new";
  return (
    <form onSubmit={formAction} className="grid gap-3 rounded-lg border border-border p-3" data-testid={visit ? "maintenance-edit-form" : "maintenance-record-form"}>
      {visit ? <input type="hidden" name="id" value={visit.id} /> : <input type="hidden" name="assetId" value={assetId} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`mt-kind-${key}`} className={labelClass}>
            Kind
          </label>
          <select id={`mt-kind-${key}`} name="kind" defaultValue={visit?.kind ?? "SERVICE"} className={selectClass}>
            {MAINTENANCE_KINDS.map((k) => (
              <option key={k} value={k}>
                {MAINTENANCE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`mt-date-${key}`} className={labelClass}>
            Done on
          </label>
          <Input id={`mt-date-${key}`} name="performedOn" type="date" defaultValue={visit?.performedOn ?? today} max={today} required />
          <FieldError state={state} name="performedOn" />
        </div>
      </div>
      <div>
        <label htmlFor={`mt-title-${key}`} className={labelClass}>
          What was done
        </label>
        <Input id={`mt-title-${key}`} name="title" defaultValue={visit?.title ?? ""} placeholder="e.g. Replaced the fuser" required maxLength={160} />
        <FieldError state={state} name="title" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {showsCost ? (
          <div>
            <label htmlFor={`mt-cost-${key}`} className={labelClass}>
              Cost (optional)
            </label>
            <Input id={`mt-cost-${key}`} name="cost" inputMode="decimal" defaultValue={visit?.cost ?? ""} />
            <FieldError state={state} name="cost" />
          </div>
        ) : null}
        <div>
          <label htmlFor={`mt-supplier-${key}`} className={labelClass}>
            Done by (optional)
          </label>
          <Input id={`mt-supplier-${key}`} name="supplierName" defaultValue={visit?.supplierName ?? ""} list="maintenance-suppliers" autoComplete="off" placeholder="Supplier or technician" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`mt-ref-${key}`} className={labelClass}>
            Reference (optional)
          </label>
          <Input id={`mt-ref-${key}`} name="reference" defaultValue={visit?.reference ?? ""} placeholder="e.g. Job card, invoice" />
        </div>
        {!visit && schedules.some((s) => s.isActive) ? (
          <div>
            <label htmlFor="mt-schedule" className={labelClass}>
              Counts for a schedule
            </label>
            <select id="mt-schedule" name="scheduleId" defaultValue="" className={selectClass}>
              <option value="">No</option>
              {schedules
                .filter((s) => s.isActive)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
            </select>
          </div>
        ) : null}
      </div>
      {!visit && driven ? (
        <div>
          <label htmlFor="mt-km" className={labelClass}>
            Odometer, in km (optional)
          </label>
          <Input id="mt-km" name="km" inputMode="numeric" autoComplete="off" />
          <FieldError state={state} name="km" />
        </div>
      ) : null}
      <div>
        <label htmlFor={`mt-notes-${key}`} className={labelClass}>
          Notes (optional)
        </label>
        <Textarea id={`mt-notes-${key}`} name="notes" rows={2} defaultValue={visit?.notes ?? ""} maxLength={2000} />
      </div>
      <datalist id="maintenance-suppliers">
        {suppliers.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : visit ? "Save" : "Record"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ScheduleForm({ assetId, schedule, today, driven, onClose }: { assetId: string; driven: boolean; schedule?: Schedule; today: string; onClose: () => void }) {
  const [state, formAction, pending] = useToastAction(schedule ? updateMaintenanceSchedule : addMaintenanceSchedule, onClose);
  const key = schedule?.id ?? "new";
  return (
    <form onSubmit={formAction} className="grid gap-3 rounded-lg border border-border p-3" data-testid={schedule ? "schedule-edit-form" : "schedule-add-form"}>
      {schedule ? <input type="hidden" name="id" value={schedule.id} /> : <input type="hidden" name="assetId" value={assetId} />}
      <div>
        <label htmlFor={`ms-title-${key}`} className={labelClass}>
          Name
        </label>
        <Input id={`ms-title-${key}`} name="title" defaultValue={schedule?.title ?? ""} placeholder="e.g. Printer service" required maxLength={160} />
        <FieldError state={state} name="title" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`ms-every-${key}`} className={labelClass}>
            Every
          </label>
          <select id={`ms-every-${key}`} name="everyMonths" defaultValue={String(schedule?.everyMonths ?? 6)} className={selectClass}>
            {[1, 2, 3, 4, 6, 12, 18, 24, 36, 48, 60].map((m) => (
              <option key={m} value={m}>
                {everyLabel(m).replace(/^Every /, "")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`ms-next-${key}`} className={labelClass}>
            Next due
          </label>
          <Input id={`ms-next-${key}`} name="nextDueOn" type="date" defaultValue={schedule?.nextDueOn ?? today} required />
          <FieldError state={state} name="nextDueOn" />
        </div>
      </div>
      {driven || schedule?.everyKm ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`ms-km-${key}`} className={labelClass}>
              Or every, in km (optional)
            </label>
            <Input id={`ms-km-${key}`} name="everyKm" inputMode="numeric" autoComplete="off" defaultValue={schedule?.everyKm ?? ""} placeholder="e.g. 5,000" />
            <FieldError state={state} name="everyKm" />
          </div>
          <div>
            <label htmlFor={`ms-nextkm-${key}`} className={labelClass}>
              Next due at, in km
            </label>
            <Input id={`ms-nextkm-${key}`} name="nextDueKm" inputMode="numeric" autoComplete="off" defaultValue={schedule?.nextDueKm ?? ""} />
            <FieldError state={state} name="nextDueKm" />
          </div>
        </div>
      ) : null}
      {schedule ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="hidden" name="isActive" value="off" />
          <input type="checkbox" name="isActive" defaultChecked={schedule.isActive} className="size-4" />
          Active (switched off, it never reminds)
        </label>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : schedule ? "Save" : "Add schedule"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** A row's ⋯ menu: Edit first, Delete last → the one shared Delete window (v0.215.0). */
function RowMenu({
  id,
  action,
  name,
  noun,
  description,
  onEdit,
  deletesRecord = false,
  canDelete,
}: {
  id: string;
  action: Action;
  name: string;
  noun: string;
  description: string;
  onEdit: () => void;
  /** Recorded work: hidden while deleting is switched off (Settings → Security switches). */
  deletesRecord?: boolean;
  canDelete: boolean;
}) {
  if (!canDelete) {
    return (
      <Button type="button" size="sm" variant="ghost" aria-label={`Edit ${name}`} onClick={onEdit}>
        Edit
      </Button>
    );
  }
  return (
    <RowDeleteMenu
      label={`More for ${name}`}
      hasOtherItems
      noun={noun}
      name={name}
      detail={description}
      ignoreDeletionSwitch={!deletesRecord}
      onConfirm={() => {
        const formData = new FormData();
        formData.set("id", id);
        return action(idle, formData);
      }}
    >
      <DropdownMenuItem onClick={onEdit}>Edit</DropdownMenuItem>
    </RowDeleteMenu>
  );
}

/** Where the odometer stands, and the readings before it. A mistyped one is corrected here. */
function Readings({ readings, canEdit, open, onOpen }: { readings: MaintenanceView["readings"]; canEdit: boolean; open: string | null; onOpen: (open: string | null) => void }) {
  const [state, formAction, pending] = useToastAction(correctOdometer, () => onOpen(null));
  return (
    <details className="rounded-lg border border-border px-3 py-2" data-testid="odometer-readings" open={open?.startsWith("k:") || undefined}>
      <summary className="cursor-pointer">
        <Gauge className="mr-1.5 inline size-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium">{kmText(readings[0]!.km)}</span>
        <span className="text-muted-foreground"> on {formatDisplayDate(readings[0]!.on)}</span>
      </summary>
      <ul className="mt-2 divide-y divide-border">
        {readings.map((r) =>
          open === `k:${r.id}` ? (
            <li key={r.id} className="py-2">
              <form onSubmit={formAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="id" value={r.id} />
                <div className="min-w-32 flex-1">
                  <label htmlFor={`km-${r.id}`} className={labelClass}>
                    Reading on {formatDisplayDate(r.on)}, in km
                  </label>
                  <Input id={`km-${r.id}`} name="km" inputMode="numeric" autoComplete="off" defaultValue={r.km} required />
                </div>
                <Button type="submit" size="sm" disabled={pending}>
                  {pending ? "Saving…" : "Save"}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => onOpen(null)}>
                  Cancel
                </Button>
              </form>
              {state.status === "error" ? <p className="mt-1 text-xs text-destructive">{state.message}</p> : null}
            </li>
          ) : (
            <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
              <span>
                {kmText(r.km)} <span className="text-xs text-muted-foreground">{formatDisplayDate(r.on)}</span>
              </span>
              {canEdit ? (
                <Button type="button" size="sm" variant="ghost" aria-label={`Correct ${kmText(r.km)}`} onClick={() => onOpen(`k:${r.id}`)}>
                  Correct
                </Button>
              ) : null}
            </li>
          ),
        )}
      </ul>
    </details>
  );
}

/** On an asset's page: its schedules, work done and what it cost. */
export function AssetMaintenanceCard({ assetId, view, canEdit, canDelete, suppliers, today, driven }: { assetId: string; /** Kept by its odometer. */ driven: boolean; view: MaintenanceView; canEdit: boolean; /** Removing a record needs edit access, not only repairs. */ canDelete: boolean; suppliers: string[]; today: string }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!canEdit && view.schedules.length === 0 && view.visits.length === 0 && view.readings.length === 0) return null;
  const close = () => setOpen(null);
  const showsCost = view.total !== null;

  return (
    <CalmCard icon={Wrench} title="Maintenance" headingLevel={3}>
      <div className="space-y-4 text-sm" data-testid="asset-maintenance">
        {view.schedules.length > 0 ? (
          <ul className="space-y-2">
            {view.schedules.map((s) =>
              open === `s:${s.id}` ? (
                <li key={s.id}>
                  <ScheduleForm driven={driven} assetId={assetId} schedule={s} today={today} onClose={close} />
                </li>
              ) : (
                <li key={s.id} className="flex items-start justify-between gap-2" data-testid="maintenance-schedule">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-medium">
                      <CalendarClock className="size-3.5 text-muted-foreground" aria-hidden />
                      {s.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {scheduleText(s.everyMonths, s.everyKm)} · next {s.nextDueKm !== null ? `at ${kmText(s.nextDueKm)} or ` : ""}{formatDisplayDate(s.nextDueOn)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {s.isActive ? <Badge variant={TONE[s.due.state]}>{s.due.label}</Badge> : <Badge variant="secondary">Off</Badge>}
                    {canEdit ? (
                      <RowMenu canDelete={canDelete} id={s.id} action={deleteMaintenanceSchedule} noun="schedule" name={s.title} onEdit={() => setOpen(`s:${s.id}`)} description="The schedule goes; work already recorded is kept." />
                    ) : null}
                  </span>
                </li>
              ),
            )}
          </ul>
        ) : null}

        {view.readings.length > 0 ? <Readings readings={view.readings} canEdit={canEdit} open={open} onOpen={setOpen} /> : null}

        {canEdit ? (
          open === "record" ? (
            <VisitForm driven={driven} showsCost={showsCost} assetId={assetId} schedules={view.schedules} suppliers={suppliers} today={today} onClose={close} />
          ) : open === "schedule" ? (
            <ScheduleForm driven={driven} assetId={assetId} today={today} onClose={close} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setOpen("record")}>
                <Plus data-icon="inline-start" />
                Record work
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen("schedule")}>
                <CalendarClock data-icon="inline-start" />
                Add a schedule
              </Button>
            </div>
          )
        ) : null}

        {view.visits.length > 0 ? (
          <div>
            <ul className="divide-y divide-border">
              {view.visits.slice(0, 8).map((v) =>
                open === `v:${v.id}` ? (
                  <li key={v.id} className="py-2">
                    <VisitForm driven={driven} showsCost={showsCost} assetId={assetId} visit={v} schedules={view.schedules} suppliers={suppliers} today={today} onClose={close} />
                  </li>
                ) : (
                  <li key={v.id} className="flex items-start justify-between gap-2 py-2" data-testid="maintenance-visit">
                    <span className="min-w-0">
                      <span className="block font-medium">{v.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[MAINTENANCE_KIND_LABELS[v.kind], formatDisplayDate(v.performedOn), v.km !== null ? kmText(v.km) : null, v.supplierName, v.reference, v.scheduleTitle ? `for ${v.scheduleTitle}` : null, v.recordedBy ? `recorded by ${v.recordedBy}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {v.cost !== null ? <span className="tabular-nums">{money(v.cost, view.currency)}</span> : null}
                      {canEdit ? (
                        <RowMenu canDelete={canDelete} deletesRecord id={v.id} action={deleteMaintenance} noun="work record" name={v.title} onEdit={() => setOpen(`v:${v.id}`)} description="The record and its cost are removed. A schedule it counted for keeps its next due date." />
                      ) : null}
                    </span>
                  </li>
                ),
              )}
            </ul>
            <p className="mt-2 flex justify-between border-t border-border pt-2 text-xs">
              <span className="text-muted-foreground">
                {view.visits.length} record{view.visits.length === 1 ? "" : "s"}
                {view.visits.length > 8 ? " (latest 8 shown)" : ""}
              </span>
              {view.total !== null ? (
                <span>
                  Maintenance to date <span className="font-semibold tabular-nums">{money(view.total, view.currency)}</span>
                </span>
              ) : null}
            </p>
          </div>
        ) : view.schedules.length === 0 ? (
          <p className="text-xs text-muted-foreground">No maintenance recorded. Record a service or repair, or add a schedule to be reminded.</p>
        ) : null}
      </div>
    </CalmCard>
  );
}
