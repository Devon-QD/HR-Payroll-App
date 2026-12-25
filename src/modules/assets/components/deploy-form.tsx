"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import Link from "@/src/components/app/link";
import { todayIsoDate } from "@/src/lib/today";
import { deployAssets, type DeployState } from "@/src/modules/assets/actions/deploy-assets";
import type { DeployRow } from "@/src/modules/assets/data/get-deploy";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { UnsavedFormGuard } from "@/src/components/layout/form-save-bar";

const selectClass = "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2 text-sm";
const initialState: DeployState = { status: "idle", message: "", results: [] };

type Option = { id: string; label: string };
type RowChoice = { on: boolean; kind: "employee" | "location" };

/**
 * One line per machine on the shelf: tick it, choose a person or a place,
 * and optionally the department that looks after it.
 */
export function DeployForm({
  rows,
  employees,
  locations,
  departments,
}: {
  rows: DeployRow[];
  employees: Option[];
  locations: Option[];
  departments: Option[];
}) {
  const [formKey, setFormKey] = useState(0);
  // Deployed machines leave the shelf, and the last one takes this form with it: toast from the result.
  const [state, formAction, pending] = useKeepValuesFormAction(async (prev: DeployState, formData: FormData) => {
    const result = await deployAssets(prev, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") {
      toast.success(result.message);
      setFormKey((k) => k + 1);
    }
    return result;
  }, initialState, { resetOnSuccess: true });
  const [choices, setChoices] = useState<Record<string, RowChoice>>(() => Object.fromEntries(rows.map((r) => [r.id, { on: false, kind: "employee" }])));
  const failed = new Map(state.results.filter((r) => !r.ok).map((r) => [r.assetId, r.message]));

  const ticked = rows.filter((r) => choices[r.id]?.on).length;
  const set = (id: string, next: Partial<RowChoice>) => setChoices((c) => ({ ...c, [id]: { ...(c[id] ?? { on: false, kind: "employee" }), ...next } }));

  return (
    <form onSubmit={formAction} key={formKey} className="space-y-4" data-testid="deploy-form">
        <UnsavedFormGuard state={state} />
      <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Deployed on</span>
          <Input type="date" name="assignedAt" defaultValue={todayIsoDate()} required />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">Note for every one (optional)</span>
          <Textarea name="notes" rows={1} placeholder="e.g. New printers for the second floor" />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Button type="button" variant="outline" size="sm" onClick={() => setChoices((c) => Object.fromEntries(rows.map((r) => [r.id, { ...(c[r.id] ?? { kind: "employee" }), on: true }])))}>
          Tick all
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setChoices((c) => Object.fromEntries(rows.map((r) => [r.id, { ...(c[r.id] ?? { kind: "employee" }), on: false }])))}>
          Clear
        </Button>
        <span className="text-muted-foreground">{ticked === 0 ? "Tick the machines to deploy." : `${ticked} of ${rows.length} ticked`}</span>
      </div>

      <ul className="divide-y divide-border rounded-lg border border-border">
        {rows.map((r) => {
          const c = choices[r.id] ?? { on: false, kind: "employee" };
          const error = failed.get(r.id);
          return (
            <li key={r.id} className="grid items-start gap-3 px-3 py-3 lg:grid-cols-[minmax(0,14rem)_9rem_minmax(0,1fr)_minmax(0,1fr)]" data-testid="deploy-row">
              <label className="flex min-w-0 items-start gap-2 text-sm">
                <input type="checkbox" name={`row.${r.id}.on`} value="1" checked={c.on} onChange={(e) => set(r.id, { on: e.target.checked })} className="mt-1" aria-label={`Deploy ${r.assetNumber}`} />
                <span className="min-w-0">
                  <Link href={`/assets/${r.id}`} className="font-medium underline-offset-2 hover:underline">
                    {r.assetNumber}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[r.serialNumber ? `Serial ${r.serialNumber}` : "No serial", r.place ?? "Not placed"].join(" · ")}
                  </span>
                  {r.keptFor ? <span className="block text-xs text-warning-ink">Kept for {r.keptFor.name}</span> : null}
                  {error ? (
                    <span role="alert" className="block text-xs text-destructive">
                      {error}
                    </span>
                  ) : null}
                </span>
              </label>
              <select
                name={`row.${r.id}.kind`}
                value={c.kind}
                onChange={(e) => set(r.id, { kind: e.target.value === "location" ? "location" : "employee", on: true })}
                className={selectClass}
                aria-label={`${r.assetNumber}: give to`}
                disabled={!c.on}
              >
                <option value="employee">A person</option>
                <option value="location">A place</option>
              </select>
              {c.kind === "employee" ? (
                <select name={`row.${r.id}.employeeId`} defaultValue={r.keptFor?.id ?? ""} className={selectClass} aria-label={`${r.assetNumber}: person`} disabled={!c.on}>
                  <option value="">Choose a person…</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.label}
                    </option>
                  ))}
                </select>
              ) : (
                <select name={`row.${r.id}.locationId`} defaultValue="" className={selectClass} aria-label={`${r.assetNumber}: place`} disabled={!c.on}>
                  <option value="">Choose a place…</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              )}
              <select name={`row.${r.id}.departmentId`} defaultValue="" className={selectClass} aria-label={`${r.assetNumber}: department`} disabled={!c.on}>
                <option value="">{r.departmentId ? "Keep its department" : "Department (optional)"}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending || ticked === 0}>
          <Send data-icon="inline-start" />
          {pending ? "Deploying…" : ticked > 1 ? `Deploy ${ticked}` : "Deploy"}
        </Button>
      </div>
    </form>
  );
}
