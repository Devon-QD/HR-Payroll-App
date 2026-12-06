"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { registerColumnOptions } from "@/src/modules/employment-config/lib/register-columns";
import type { EditorProps } from "./config-workspace";
import { moveItem } from "./config-workspace";
import { SELECT_CLASS, SMALL_SELECT_CLASS } from "./use-config-action";

export function ConfigRegisterPanel({ doc, update, catalog, workspace, canManage }: EditorProps) {
  const [selected, setSelected] = useState(doc.register.defaultViewId);
  const views = doc.register.views;
  const index = Math.max(0, views.findIndex((view) => view.id === selected));
  const view = views[index];
  const options = registerColumnOptions(catalog);
  const labelOf = new Map(options.map((option) => [option.key, option.label]));

  function addView() {
    const id = `view-${Date.now().toString(36)}`;
    update((draft) => {
      draft.register.views.push({ id, name: "New view", columns: [{ field: "employee_with_position" }, { field: "employment_model" }, { field: "next_milestone" }], modelCodes: [] });
    });
    setSelected(id);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <section className="space-y-3">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Organisation views</h2>
        <ul className="space-y-1">
          {views.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => setSelected(entry.id)}
                aria-current={entry.id === view?.id}
                className={cn("w-full rounded-md px-2 py-1.5 text-left text-sm", entry.id === view?.id ? "bg-muted font-medium" : "hover:bg-muted/60")}
              >
                {entry.name}
                {entry.id === doc.register.defaultViewId ? <Badge variant="secondary" className="ml-2">Default</Badge> : null}
              </button>
            </li>
          ))}
        </ul>
        {canManage ? (
          <Button type="button" size="sm" variant="outline" onClick={addView}>
            <Plus />
            Add view
          </Button>
        ) : null}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={doc.register.allowPersonalViews}
            disabled={!canManage}
            onChange={(event) => update((draft) => void (draft.register.allowPersonalViews = event.target.checked))}
          />
          Users may save their own views
        </label>
        <FieldHint>Views only change how the register is presented; they never change records. Columns a user may not read are removed for them.</FieldHint>
      </section>

      {view ? (
        <section className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="view-name">Name</FieldLabel>
              <Input
                id="view-name"
                className="mt-2"
                value={view.name}
                maxLength={80}
                disabled={!canManage}
                onChange={(event) => update((draft) => void (draft.register.views[index].name = event.target.value))}
              />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canManage || view.id === doc.register.defaultViewId}
                onClick={() => update((draft) => void (draft.register.defaultViewId = view.id))}
              >
                Make default
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!canManage || views.length <= 1 || view.id === doc.register.defaultViewId}
                onClick={() => {
                  update((draft) => void draft.register.views.splice(index, 1));
                  setSelected(doc.register.defaultViewId);
                }}
              >
                <X />
                Remove view
              </Button>
            </div>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Records shown</legend>
            <div className="mt-2 flex flex-wrap gap-3">
              {workspace.models.map((model) => (
                <label key={model.code} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={view.modelCodes.length === 0 || view.modelCodes.includes(model.code)}
                    disabled={!canManage}
                    onChange={(event) =>
                      update((draft) => {
                        const target = draft.register.views[index];
                        const all = workspace.models.map((entry) => entry.code);
                        const current = target.modelCodes.length ? target.modelCodes : all;
                        const next = event.target.checked ? [...new Set([...current, model.code])] : current.filter((code) => code !== model.code);
                        target.modelCodes = next.length === all.length ? [] : next;
                      })
                    }
                  />
                  {model.name}
                </label>
              ))}
            </div>
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={view.includeConcurrent === true}
                disabled={!canManage}
                onChange={(event) => update((draft) => void (draft.register.views[index].includeConcurrent = event.target.checked || undefined))}
              />
              Also list active acting appointments
            </label>
          </fieldset>
          <div>
            <p className="text-sm font-medium">Columns ({view.columns.length} of 12)</p>
            <ol className="mt-2 space-y-1">
              {view.columns.map((column, columnIndex) => (
                <li key={column.field} className="flex flex-wrap items-center gap-2 rounded-md border border-border/70 px-2 py-1 text-sm">
                  <span className="min-w-40 font-medium">{labelOf.get(column.field) ?? column.field}</span>
                  <Input
                    aria-label={`Heading for ${labelOf.get(column.field) ?? column.field}`}
                    className="h-7 w-40 text-xs"
                    placeholder="Heading override"
                    value={column.label ?? ""}
                    maxLength={60}
                    disabled={!canManage}
                    onChange={(event) => update((draft) => void (draft.register.views[index].columns[columnIndex].label = event.target.value || undefined))}
                  />
                  <span className="ml-auto flex gap-0.5">
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move column up" disabled={!canManage || columnIndex === 0} onClick={() => update((draft) => moveItem(draft.register.views[index].columns, columnIndex, -1))}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Move column down" disabled={!canManage || columnIndex === view.columns.length - 1} onClick={() => update((draft) => moveItem(draft.register.views[index].columns, columnIndex, 1))}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" size="icon-xs" variant="ghost" aria-label="Remove column" disabled={!canManage || view.columns.length <= 1} onClick={() => update((draft) => void draft.register.views[index].columns.splice(columnIndex, 1))}>
                      <X />
                    </Button>
                  </span>
                </li>
              ))}
            </ol>
            {view.columns.length < 12 ? (
              <select
                aria-label="Add a column"
                className={cn(SMALL_SELECT_CLASS, "mt-2")}
                value=""
                disabled={!canManage}
                onChange={(event) => {
                  const key = event.target.value;
                  if (key) update((draft) => void draft.register.views[index].columns.push({ field: key }));
                }}
              >
                <option value="">Add column…</option>
                {(["Register", "Standard", "Custom"] as const).map((group) => (
                  <optgroup key={group} label={group === "Register" ? "Register cells" : `${group} fields`}>
                    {options
                      .filter((option) => option.group === group && !view.columns.some((column) => column.field === option.key))
                      .map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.label}
                          {option.access !== "ALL" ? " (restricted)" : ""}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            ) : null}
          </div>
          <div className="max-w-xs">
            <FieldLabel htmlFor="view-sort">Initial sort</FieldLabel>
            <select
              id="view-sort"
              className={cn(SELECT_CLASS, "mt-2")}
              value={view.sort ? `${view.sort.field}:${view.sort.order}` : ""}
              disabled={!canManage}
              onChange={(event) =>
                update((draft) => {
                  const [field, order] = event.target.value.split(":");
                  draft.register.views[index].sort = field ? { field, order: order === "desc" ? "desc" : "asc" } : undefined;
                })
              }
            >
              <option value="">Register order</option>
              {view.columns.map((column) => (
                <optgroup key={column.field} label={labelOf.get(column.field) ?? column.field}>
                  <option value={`${column.field}:asc`}>Ascending</option>
                  <option value={`${column.field}:desc`}>Descending</option>
                </optgroup>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            The “Contracts” view reproduces the existing register. List/Board and Active/Expired stay available in every view.
          </p>
        </section>
      ) : null}
    </div>
  );
}
