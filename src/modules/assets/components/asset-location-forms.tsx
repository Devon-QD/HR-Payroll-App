"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addLocationAlias,
  createLocation,
  mergeLocation,
  placeLocation,
  removeLocationAlias,
  renameLocation,
  setLocationActive,
  type LocationFormState,
} from "@/src/modules/assets/actions/manage-locations";
import { LOCATION_KINDS, LOCATION_KIND_LABELS } from "@/src/modules/assets/lib/location-tree";

type KeptState = LocationFormState & { values: Record<string, string>; submission: number };
const initialKeptState: KeptState = { status: "idle", message: "", values: {}, submission: 0 };
const selectClass = "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";
const labelClass = "text-xs text-muted-foreground";

export type LocationOption = { id: string; name: string; depth: number };

/**
 * React clears a form after its action runs. When a save is refused or
 * flagged as a possible duplicate, the form is rebuilt (new `key`) with what
 * the person typed, so "Add it anyway" resends it; after a success it is
 * rebuilt from the saved values.
 */
function useLocationAction(
  action: (state: LocationFormState, formData: FormData) => Promise<LocationFormState>,
) {
  const [state, formAction, pending] = useActionState(
    async (previous: KeptState, formData: FormData): Promise<KeptState> => {
      const result = await action(previous, formData);
      const values: Record<string, string> = {};
      for (const [key, value] of formData) if (typeof value === "string") values[key] = value;
      return { ...result, values, submission: previous.submission + 1 };
    },
    initialKeptState,
  );
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success" && state.message) toast.success(state.message);
  }, [state]);
  const refused = state.status === "error" || state.status === "duplicate";
  /** The value to show: what was typed if the save was refused, else `fallback`. */
  const kept = (name: string, fallback = "") => (refused ? (state.values[name] ?? "") : fallback);
  const keptChecked = (name: string) => refused && state.values[name] === "on";
  return { state, formAction, pending, formKey: state.submission, kept, keptChecked };
}

/** Shown when a save looks like an existing place; saving again confirms. */
function DuplicateNotice({ state }: { state: LocationFormState }) {
  if (state.status !== "duplicate" || !state.duplicates) return null;
  return (
    <div role="alert" className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm sm:col-span-full">
      <p className="font-medium">{state.message}</p>
      <ul className="mt-2 list-disc pl-5">
        {state.duplicates.map((d) => (
          <li key={d.id}>
            <Link href={`/assets/locations/${d.id}`} className="underline">
              {d.path}
            </Link>{" "}
            <span className="text-muted-foreground">({d.reason})</span>
          </li>
        ))}
      </ul>
      <input type="hidden" name="confirmDuplicate" value="yes" />
    </div>
  );
}

function ParentSelect({
  options,
  defaultValue,
  excludeId,
}: {
  options: LocationOption[];
  defaultValue?: string | null;
  excludeId?: string;
}) {
  return (
    <select name="parentId" className={selectClass} defaultValue={defaultValue ?? ""}>
      <option value="">Top level (a site or building)</option>
      {options
        .filter((o) => o.id !== excludeId)
        .map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
    </select>
  );
}

function KindSelect({ defaultValue }: { defaultValue?: string | null }) {
  return (
    <select name="kind" required className={selectClass} defaultValue={defaultValue ?? ""}>
      <option value="" disabled>
        Choose…
      </option>
      {LOCATION_KINDS.map((kind) => (
        <option key={kind} value={kind}>
          {LOCATION_KIND_LABELS[kind]}
        </option>
      ))}
    </select>
  );
}

export function NewLocationForm({ options }: { options: LocationOption[] }) {
  const { state, formAction, pending, formKey, kept } = useLocationAction(createLocation);
  return (
    <form key={formKey} action={formAction} className="grid gap-3 sm:grid-cols-4 sm:items-end" data-testid="new-location-form">
      <label className={labelClass}>
        Code
        <Input name="code" required defaultValue={kept("code")} placeholder="e.g. HQ-L3-301" className="mt-1 uppercase" />
      </label>
      <label className={labelClass}>
        Name
        <Input name="name" required defaultValue={kept("name")} placeholder="e.g. Room 301" className="mt-1" />
      </label>
      <label className={labelClass}>
        Kind
        <KindSelect defaultValue={kept("kind")} />
      </label>
      <label className={labelClass}>
        Inside
        <ParentSelect options={options} defaultValue={kept("parentId")} />
      </label>
      <DuplicateNotice state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : state.status === "duplicate" ? "Add it anyway" : "Add location"}
        </Button>
      </div>
    </form>
  );
}

export function RenameLocationForm({ id, name }: { id: string; name: string }) {
  const { state, formAction, pending, formKey, kept, keptChecked } = useLocationAction(renameLocation);
  return (
    <form key={formKey} action={formAction} className="grid gap-3 sm:grid-cols-3 sm:items-end" data-testid="rename-location-form">
      <input type="hidden" name="id" value={id} />
      <label className={labelClass}>
        New name
        <Input name="name" required defaultValue={kept("name", name)} className="mt-1" />
      </label>
      <label className={labelClass}>
        From (optional)
        <Input type="date" name="effectiveFrom" defaultValue={kept("effectiveFrom")} className="mt-1" />
      </label>
      <label className={labelClass}>
        Reason
        <Input name="reason" defaultValue={kept("reason")} placeholder="e.g. Renumbered by facilities" className="mt-1" />
      </label>
      <label className="flex items-start gap-2 text-sm sm:col-span-full">
        <input type="checkbox" name="samePlace" required defaultChecked={keptChecked("samePlace")} className="mt-0.5 size-4" />
        <span>
          This is the same physical place with a new name. (A room in a different building is a new
          location, not a rename.)
        </span>
      </label>
      <DuplicateNotice state={state} />
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : state.status === "duplicate" ? "Rename anyway" : "Rename"}
        </Button>
      </div>
    </form>
  );
}

export function AddAliasForm({ id }: { id: string }) {
  const { formAction, pending, formKey, kept } = useLocationAction(addLocationAlias);
  return (
    <form key={formKey} action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <label className={labelClass}>
        Another name people use
        <Input name="alias" required defaultValue={kept("alias")} placeholder="e.g. GM's office" className="mt-1 w-56" />
      </label>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Add
      </Button>
    </form>
  );
}

export function RemoveAliasButton({ aliasId }: { aliasId: string }) {
  const { formAction, pending, formKey } = useLocationAction(removeLocationAlias);
  return (
    <form key={formKey} action={formAction} className="inline">
      <input type="hidden" name="aliasId" value={aliasId} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending} aria-label="Remove this name">
        Remove
      </Button>
    </form>
  );
}

export function PlaceLocationForm({
  id,
  parentId,
  kind,
  options,
}: {
  id: string;
  parentId: string | null;
  kind: string | null;
  options: LocationOption[];
}) {
  const { formAction, pending, formKey, kept } = useLocationAction(placeLocation);
  return (
    <form key={formKey} action={formAction} className="grid gap-3 sm:grid-cols-3 sm:items-end">
      <input type="hidden" name="id" value={id} />
      <label className={labelClass}>
        Kind
        <KindSelect defaultValue={kept("kind", kind ?? "")} />
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        Inside
        <ParentSelect options={options} defaultValue={kept("parentId", parentId ?? "")} excludeId={id} />
      </label>
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

export function LocationActiveForm({ id, active }: { id: string; active: boolean }) {
  const { formAction, pending, formKey, kept } = useLocationAction(setLocationActive);
  return (
    <form key={formKey} action={formAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "no" : "yes"} />
      {active ? (
        <label className={labelClass}>
          Reason
          <Input name="reason" required minLength={3} defaultValue={kept("reason")} className="mt-1 w-56" />
        </label>
      ) : null}
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {active ? "Retire location" : "Bring back"}
      </Button>
    </form>
  );
}

export function MergeLocationForm({
  id,
  options,
  preview,
}: {
  id: string;
  options: LocationOption[];
  preview: string;
}) {
  const { formAction, pending, formKey, kept, keptChecked } = useLocationAction(mergeLocation);
  return (
    <form key={formKey} action={formAction} className="grid gap-3" data-testid="merge-location-form">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm text-muted-foreground">{preview}</p>
      <label className={labelClass}>
        Keep this record instead
        <select name="targetId" required className={selectClass} defaultValue={kept("targetId")}>
          <option value="" disabled>
            Choose the record to keep
          </option>
          {options
            .filter((o) => o.id !== id)
            .map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
        </select>
      </label>
      <label className={labelClass}>
        Reason
        <Input name="reason" required minLength={3} defaultValue={kept("reason")} className="mt-1" />
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirmSamePlace" required defaultChecked={keptChecked("confirmSamePlace")} className="mt-0.5 size-4" />
        <span>Both records are the same physical place.</span>
      </label>
      <div>
        <Button type="submit" size="sm" variant="destructive" disabled={pending}>
          {pending ? "Merging…" : "Merge into the record to keep"}
        </Button>
      </div>
    </form>
  );
}
