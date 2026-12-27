"use client";

import { useMemo, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RowDeleteMenu } from "@/src/components/app/collection/delete-menu-item";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction, type KeepValuesOptions } from "@/src/lib/use-keep-values-form-action";
import {
  deleteLeaveOverride,
  recordLeaveOverride,
  updateLeaveOverrideText,
  type LeaveOverrideFormState,
} from "@/src/modules/hr/actions/manage-leave-override";
import type { LeaveOverridePanelData, LeaveOverrideRow } from "@/src/modules/hr/data/get-leave-overrides";

const idle: LeaveOverrideFormState = { status: "idle", message: "" };
const selectClass = "mt-2 flex h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm";

/** A second click can't record the same exception twice. */
const CLEAR_AFTER: KeepValuesOptions = { resetOnSuccess: true };

/** Toast from the result: the form may leave the page when it succeeds. */
function useOverrideAction(action: (s: LeaveOverrideFormState, f: FormData) => Promise<LeaveOverrideFormState>, options: KeepValuesOptions = {}) {
  return useKeepValuesFormAction(async (previous: LeaveOverrideFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, idle, options);
}

function ReasonAndAuthority({
  state,
  reason = "",
  authority = "",
  idPrefix,
}: {
  state: LeaveOverrideFormState;
  reason?: string;
  authority?: string;
  idPrefix: string;
}) {
  return (
    <>
      <div>
        <FieldLabel className="block" htmlFor={`${idPrefix}-reason`}>Reason</FieldLabel>
        <Textarea id={`${idPrefix}-reason`} name="reason" rows={2} defaultValue={reason} className="mt-2 max-w-xl" required />
        {state.fieldErrors?.reason ? <FieldError>{state.fieldErrors.reason}</FieldError> : null}
      </div>
      <div>
        <FieldLabel className="block" htmlFor={`${idPrefix}-authority`}>Authority</FieldLabel>
        <Input
          id={`${idPrefix}-authority`}
          name="authority"
          defaultValue={authority}
          className="mt-2 max-w-xl"
          placeholder="For example: Board minute 12/2026, or letter from the Chief Executive Officer"
          required
        />
        {state.fieldErrors?.authority ? (
          <FieldError>{state.fieldErrors.authority}</FieldError>
        ) : (
          <FieldHint>Who or what allowed it, so anyone checking later can find it.</FieldHint>
        )}
      </div>
    </>
  );
}

/** Who authorised it, from when to when, and the paper behind it. */
function Terms({ state, officers, idPrefix, dates = "both" }: { state: LeaveOverrideFormState; officers: LeaveOverridePanelData["officers"]; idPrefix: string; dates?: "both" | "none" | "from-required" }) {
  const date = (name: "effectiveFrom" | "effectiveTo", label: string, required = false) => (
    <div>
      <FieldLabel className="block" htmlFor={`${idPrefix}-${name}`}>{label}</FieldLabel>
      <Input id={`${idPrefix}-${name}`} name={name} type="date" className="mt-2 max-w-[12rem]" required={required} />
      {state.fieldErrors?.[name] ? <FieldError>{state.fieldErrors[name]}</FieldError> : null}
    </div>
  );
  return (
    <>
      <div>
        <FieldLabel className="block" htmlFor={`${idPrefix}-officer`}>Authorised by</FieldLabel>
        <select id={`${idPrefix}-officer`} name="authorisedByUserId" className={selectClass} defaultValue="" required>
          <option value="">Choose the officer</option>
          {officers.map((officer) => (
            <option key={officer.id} value={officer.id}>
              {officer.name}
            </option>
          ))}
        </select>
        {state.fieldErrors?.authorisedByUserId ? <FieldError>{state.fieldErrors.authorisedByUserId}</FieldError> : <FieldHint>Nobody can authorise their own exception.</FieldHint>}
      </div>
      {dates === "none" ? null : (
        <div className="flex flex-wrap gap-4">
          {date("effectiveFrom", dates === "from-required" ? "For leave starting from" : "For leave starting from (optional)", dates === "from-required")}
          {date("effectiveTo", "Until (optional)")}
        </div>
      )}
      <div>
        <FieldLabel className="block" htmlFor={`${idPrefix}-file`}>Document (optional)</FieldLabel>
        <Input id={`${idPrefix}-file`} name="file" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" className="mt-2 max-w-xl" />
        <FieldHint>Only people who manage leave can open it.</FieldHint>
      </div>
    </>
  );
}

/** Leave the person's employment profile does not offer. */
function OfferForm({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [state, onSubmit, pending] = useOverrideAction(recordLeaveOverride, CLEAR_AFTER);
  if (!data.profileName) return <p className="text-sm text-muted-foreground">This person has no employment profile, so every leave type is already offered.</p>;
  if (data.notOffered.length === 0) return <p className="text-sm text-muted-foreground">Every leave type is already offered to this person.</p>;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" data-testid="leave-override-offer-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value="OFFER_LEAVE" />
      <div>
        <FieldLabel className="block" htmlFor="override-offer">Leave not offered under &quot;{data.profileName}&quot;</FieldLabel>
        <select id="override-offer" name="leaveTypeId" className={selectClass}>
          {data.notOffered.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
        {state.fieldErrors?.leaveTypeId ? <FieldError>{state.fieldErrors.leaveTypeId}</FieldError> : <FieldHint>The leave type&apos;s own rules still apply. If it uses a balance, new leave years get its days.</FieldHint>}
      </div>
      <ReasonAndAuthority state={state} idPrefix="offer" />
      <Terms state={state} officers={data.officers} idPrefix="offer" dates="from-required" />
      <div>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Allow this leave"}
        </Button>
      </div>
    </form>
  );
}

/** More days on one running balance. */
function ExtraForm({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [state, onSubmit, pending] = useOverrideAction(recordLeaveOverride, CLEAR_AFTER);
  const choices = data.balances.filter((b) => b.isLive);
  if (choices.length === 0) return <p className="text-sm text-muted-foreground">No running contract has a leave balance.</p>;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" data-testid="leave-override-extra-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value="EXTRA_DAYS" />
      <div>
        <FieldLabel className="block" htmlFor="override-extra">Leave</FieldLabel>
        <select id="override-extra" name="toBalanceId" className={selectClass}>
          {choices.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label} · {b.available} available
            </option>
          ))}
        </select>
      </div>
      <div>
        <FieldLabel className="block" htmlFor="override-extra-quantity">Days to add</FieldLabel>
        <Input id="override-extra-quantity" name="quantity" type="number" step="0.5" min="0.5" className="mt-2 max-w-[10rem]" required />
        {state.fieldErrors?.quantity ? <FieldError>{state.fieldErrors.quantity}</FieldError> : <FieldHint>For this leave year only. To change every year, set the days on the contract instead.</FieldHint>}
      </div>
      <ReasonAndAuthority state={state} idPrefix="extra" />
      <Terms state={state} officers={data.officers} idPrefix="extra" dates="none" />
      <div>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Add these days"}
        </Button>
      </div>
    </form>
  );
}

function MoveForm({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [state, onSubmit, pending] = useOverrideAction(recordLeaveOverride);
  const sources = data.balances.filter((b) => Number(b.available) > 0 || Number(b.lost) > 0);
  const [fromId, setFromId] = useState(sources[0]?.id ?? "");
  const from = data.balances.find((b) => b.id === fromId);
  const targets = useMemo(
    () => data.balances.filter((b) => b.isLive && b.id !== fromId && (!from || b.leaveTypeId === from.leaveTypeId)),
    [data.balances, fromId, from],
  );

  if (sources.length === 0) {
    return <p className="text-sm text-muted-foreground">No balance has unused or lost days to move.</p>;
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" data-testid="leave-override-move-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value="MOVE_TO_CONTRACT" />
      <div>
        <FieldLabel className="block" htmlFor="override-from">Days come from</FieldLabel>
        <select
          id="override-from"
          name="fromBalanceId"
          value={fromId}
          onChange={(event) => setFromId(event.target.value)}
          className={selectClass}
        >
          {sources.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label} · {b.available} unused, {b.lost} lost
            </option>
          ))}
        </select>
        {state.fieldErrors?.fromBalanceId ? <FieldError>{state.fieldErrors.fromBalanceId}</FieldError> : null}
      </div>
      <div>
        <FieldLabel className="block" htmlFor="override-to">May be taken in</FieldLabel>
        <select id="override-to" name="toBalanceId" className={selectClass} key={fromId}>
          {targets.length === 0 ? <option value="">No running contract has this leave type</option> : null}
          {targets.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label} · {b.available} available
            </option>
          ))}
        </select>
        {state.fieldErrors?.toBalanceId ? <FieldError>{state.fieldErrors.toBalanceId}</FieldError> : null}
      </div>
      <div>
        <FieldLabel className="block" htmlFor="override-quantity">Days</FieldLabel>
        <Input id="override-quantity" name="quantity" type="number" step="0.5" min="0.5" className="mt-2 max-w-[10rem]" required />
        {state.fieldErrors?.quantity ? (
          <FieldError>{state.fieldErrors.quantity}</FieldError>
        ) : (
          <FieldHint>Unused days come off the old balance first; the rest are days it had already lost.</FieldHint>
        )}
      </div>
      <ReasonAndAuthority state={state} idPrefix="move" />
      <Terms state={state} officers={data.officers} idPrefix="move" dates="none" />
      <div>
        <Button type="submit" disabled={pending || targets.length === 0}>
          <Save />
          {pending ? "Saving…" : "Record override"}
        </Button>
      </div>
    </form>
  );
}

function WaiveForm({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [state, onSubmit, pending] = useOverrideAction(recordLeaveOverride);
  const [choice, setChoice] = useState(
    data.waivable[0] ? `${data.waivable[0].contractId}:${data.waivable[0].leaveTypeId}` : "",
  );
  if (data.waivable.length === 0) {
    return <p className="text-sm text-muted-foreground">No leave type for this person has a waiting period, or an event that asks for service or notice.</p>;
  }
  const [contractId, leaveTypeId] = choice.split(":");
  return (
    <form onSubmit={onSubmit} className="grid gap-4" data-testid="leave-override-waive-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value="WAIVE_WAITING_PERIOD" />
      <input type="hidden" name="contractId" value={contractId ?? ""} />
      <input type="hidden" name="leaveTypeId" value={leaveTypeId ?? ""} />
      <div>
        <FieldLabel className="block" htmlFor="override-waive">Leave and contract</FieldLabel>
        <select id="override-waive" value={choice} onChange={(event) => setChoice(event.target.value)} className={selectClass}>
          {data.waivable.map((w) => (
            <option key={`${w.contractId}:${w.leaveTypeId}`} value={`${w.contractId}:${w.leaveTypeId}`}>
              {w.leaveTypeName} ({w.months > 0 ? `wait ${w.months} month${w.months === 1 ? "" : "s"}` : "service or notice"}) · {w.contractLabel}
            </option>
          ))}
        </select>
      </div>
      <ReasonAndAuthority state={state} idPrefix="waive" />
      <Terms state={state} officers={data.officers} idPrefix="waive" />
      <div>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Waive waiting period"}
        </Button>
      </div>
    </form>
  );
}

function KeepForm({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [state, onSubmit, pending] = useOverrideAction(recordLeaveOverride);
  const choices = data.balances.filter((b) => b.isLive && Number(b.available) - b.kept > 0);
  if (choices.length === 0) {
    return <p className="text-sm text-muted-foreground">No running contract has unused days that could be lost.</p>;
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-4" data-testid="leave-override-keep-form">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="kind" value="KEEP_AT_CONTRACT_END" />
      <div>
        <FieldLabel className="block" htmlFor="override-keep">Leave</FieldLabel>
        <select id="override-keep" name="balanceId" className={selectClass}>
          {choices.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label} · {b.available} unused{b.kept > 0 ? `, ${b.kept} kept already` : ""}
            </option>
          ))}
        </select>
        {state.fieldErrors?.balanceId ? <FieldError>{state.fieldErrors.balanceId}</FieldError> : null}
      </div>
      <div>
        <FieldLabel className="block" htmlFor="override-keep-quantity">Days approved to carry over</FieldLabel>
        <Input id="override-keep-quantity" name="quantity" type="number" step="0.5" min="0.5" className="mt-2 max-w-[10rem]" required />
        {state.fieldErrors?.quantity ? (
          <FieldError>{state.fieldErrors.quantity}</FieldError>
        ) : (
          <FieldHint>
            These days stop being warned about and are not counted as lost. When the next contract starts, move them
            with &quot;Take leave in another contract&quot;.
          </FieldHint>
        )}
      </div>
      <ReasonAndAuthority state={state} idPrefix="keep" />
      <Terms state={state} officers={data.officers} idPrefix="keep" dates="none" />
      <div>
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? "Saving…" : "Keep these days"}
        </Button>
      </div>
    </form>
  );
}

function OverrideItem({ row }: { row: LeaveOverrideRow }) {
  const [editing, setEditing] = useState(false);
  const [editState, onEdit, editPending] = useOverrideAction(updateLeaveOverrideText);
  return (
    <li className="space-y-2 px-4 py-3" data-testid="leave-override-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1 text-sm">
          <p className="font-medium text-heading">
            {row.kind === "MOVE_TO_CONTRACT"
              ? `${row.quantity} day(s) of ${row.leaveTypeName} moved`
              : row.kind === "KEEP_AT_CONTRACT_END"
                ? `${row.quantity} day(s) of ${row.leaveTypeName} kept (approved carry-over)`
                : row.kind === "EXTRA_DAYS"
                  ? `${row.quantity} more day(s) of ${row.leaveTypeName}`
                  : row.kind === "OFFER_LEAVE"
                    ? `${row.leaveTypeName} allowed outside the employment profile`
                : `${row.leaveTypeName} waiting period waived`}
          </p>
          {row.kind === "KEEP_AT_CONTRACT_END" ? (
            <p className="text-muted-foreground" data-testid="leave-override-keep-status">
              {row.fromLabel} ·{" "}
              {row.stillToMove && row.stillToMove > 0
                ? `${row.stillToMove} day(s) still to move to the next contract`
                : "Moved to the next contract"}
            </p>
          ) : row.kind === "MOVE_TO_CONTRACT" ? (
            <p className="text-muted-foreground">
              From {row.fromLabel} to {row.toLabel}
              {row.takenOffSource && Number(row.takenOffSource) > 0
                ? ` (${row.takenOffSource} unused, the rest had been lost)`
                : " (all had been lost)"}
            </p>
          ) : (
            <p className="text-muted-foreground">{row.kind === "EXTRA_DAYS" ? row.toLabel : row.contractLabel}</p>
          )}
          {row.effectiveFrom || row.effectiveTo ? (
            <p>
              For leave starting {row.effectiveFrom ? `from ${formatDisplayDate(row.effectiveFrom)}` : ""}
              {row.effectiveTo ? ` until ${formatDisplayDate(row.effectiveTo)}` : ""}
            </p>
          ) : null}
          <p>
            <span className="text-muted-foreground">Reason:</span> {row.reason}
          </p>
          <p>
            <span className="text-muted-foreground">Authority:</span> {row.authority}
            {row.authorisedByName ? ` · authorised by ${row.authorisedByName}` : ""}
          </p>
          {row.documentName ? (
            <p>
              <a href={`/people/leave/exceptions/${row.id}/file`} className="text-primary hover:underline">
                {row.documentName}
              </a>
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Recorded {formatDisplayDate(row.createdAt)}
            {row.recordedByName ? ` by ${row.recordedByName}` : ""}
          </p>
        </div>
        {/* One ⋯ menu: Edit first, Delete last → the shared Delete window (v0.215.0). */}
        <RowDeleteMenu
          label="More for this override"
          hasOtherItems
          title="Delete this override?"
          detail={
            row.kind === "MOVE_TO_CONTRACT"
              ? "The moved days go back where they came from."
              : row.kind === "EXTRA_DAYS"
                ? "The added days come off the balance again."
                : row.kind === "OFFER_LEAVE"
                  ? "This leave can't be asked for any more. Requests already sent stay as they are."
              : row.kind === "KEEP_AT_CONTRACT_END"
                ? "These days are warned about again, and can be lost at the end of the contract."
                : "The waiting period applies again."
          }
          onConfirm={() => {
            const formData = new FormData();
            formData.set("overrideId", row.id);
            return deleteLeaveOverride(idle, formData);
          }}
        >
          <DropdownMenuItem onClick={() => setEditing((on) => !on)}>{editing ? "Close edit" : "Edit"}</DropdownMenuItem>
        </RowDeleteMenu>
      </div>
      {editing ? (
        <form onSubmit={onEdit} className="grid gap-3 border-t border-border pt-3">
          <input type="hidden" name="overrideId" value={row.id} />
          <ReasonAndAuthority state={editState} reason={row.reason} authority={row.authority} idPrefix={`edit-${row.id}`} />
          {row.kind === "OFFER_LEAVE" || row.kind === "WAIVE_WAITING_PERIOD" ? (
            <div>
              <FieldLabel className="block" htmlFor={`edit-${row.id}-to`}>Until (optional)</FieldLabel>
              <Input id={`edit-${row.id}-to`} name="effectiveTo" type="date" defaultValue={row.effectiveTo ?? ""} className="mt-2 max-w-[12rem]" />
              {editState.fieldErrors?.effectiveTo ? <FieldError>{editState.fieldErrors.effectiveTo}</FieldError> : <FieldHint>To end it, enter its last day.</FieldHint>}
            </div>
          ) : null}
          <div>
            <Button type="submit" size="sm" disabled={editPending}>
              <Save />
              {editPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

/** Leave balances → Overrides: exceptions to the leave rules, each with a reason and authority. */
export function LeaveOverridePanel({ employeeId, data }: { employeeId: string; data: LeaveOverridePanelData }) {
  const [mode, setMode] = useState<"move" | "keep" | "waive" | "offer" | "extra">("move");
  return (
    <section className="space-y-4 border-t border-border pt-6" data-testid="leave-overrides">
      <div>
        <SectionHeading>Overrides</SectionHeading>
        <p className="mt-1 text-xs text-muted-foreground">
          When policy allows an exception: leave that must be taken in another contract period, days approved
          outside the app to carry over instead of being lost, leave taken before the waiting period ends, more days, or leave the employment profile does not offer. Each one keeps its reason, who authorised it, its dates and its document.
        </p>
      </div>

      {data.overrides.length > 0 ? (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {data.overrides.map((row) => (
            <OverrideItem key={row.id} row={row} />
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of override">
        <Button type="button" size="sm" variant={mode === "move" ? "default" : "outline"} onClick={() => setMode("move")}>
          Take leave in another contract
        </Button>
        <Button type="button" size="sm" variant={mode === "keep" ? "default" : "outline"} onClick={() => setMode("keep")}>
          Approved carry-over
        </Button>
        <Button type="button" size="sm" variant={mode === "waive" ? "default" : "outline"} onClick={() => setMode("waive")}>
          Waive the waiting period
        </Button>
        <Button type="button" size="sm" variant={mode === "extra" ? "default" : "outline"} onClick={() => setMode("extra")}>
          Add days
        </Button>
        <Button type="button" size="sm" variant={mode === "offer" ? "default" : "outline"} onClick={() => setMode("offer")}>
          Allow leave not offered
        </Button>
      </div>
      {mode === "move" ? (
        <MoveForm employeeId={employeeId} data={data} />
      ) : mode === "keep" ? (
        <KeepForm employeeId={employeeId} data={data} />
      ) : mode === "extra" ? (
        <ExtraForm employeeId={employeeId} data={data} />
      ) : mode === "offer" ? (
        <OfferForm employeeId={employeeId} data={data} />
      ) : (
        <WaiveForm employeeId={employeeId} data={data} />
      )}
    </section>
  );
}
