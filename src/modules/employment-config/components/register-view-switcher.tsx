"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Columns3, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useDeleteRunner } from "@/src/components/app/collection/delete-menu-item";
import { FieldLabel } from "@/src/components/ui/field";
import {
  deletePersonalRegisterView,
  type RegisterViewFormState,
  savePersonalRegisterView,
} from "@/src/modules/employment-config/actions/register-views";

export type SwitcherView = { key: string; name: string; scope: "org" | "user"; href: string; active: boolean; id: string };
export type SwitcherColumn = { key: string; label: string; group: string };

const initialState: RegisterViewFormState = { status: "idle", message: "" };

function useToastAction(action: (state: RegisterViewFormState, formData: FormData) => Promise<RegisterViewFormState>) {
  return useActionState(async (previous: RegisterViewFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, initialState);
}

/**
 * Register view tabs plus "Customise" for personal views. Views only change
 * how the register is presented.
 */
export function RegisterViewSwitcher({
  views,
  columns,
  currentColumns,
  allowPersonal,
}: {
  views: SwitcherView[];
  columns: SwitcherColumn[];
  /** Column keys of the view being shown (starting point for a new view). */
  currentColumns: string[];
  allowPersonal: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(currentColumns);
  const [, saveAction, saving] = useToastAction(savePersonalRegisterView);
  // The one shared Delete window (v0.215.0). A personal view, not a record:
  // the deleting switch does not hide it.
  const [runDelete, deleteDialog, deleting] = useDeleteRunner();
  const active = views.find((view) => view.active);
  const labelOf = new Map(columns.map((column) => [column.key, column.label]));

  function toggle(key: string, on: boolean) {
    setSelected((previous) => (on ? [...previous.filter((entry) => entry !== key), key] : previous.filter((entry) => entry !== key)));
  }
  function move(index: number, delta: number) {
    setSelected((previous) => {
      const next = [...previous];
      const target = index + delta;
      if (target < 0 || target >= next.length) return previous;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  if (views.length <= 1 && !allowPersonal) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {views.length > 1 ? (
        <div
          role="tablist"
          aria-label="Register view"
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-border/70 bg-muted/30 p-1"
        >
          {views.map((view) => (
            <Link
              key={view.key}
              href={view.href}
              role="tab"
              aria-selected={view.active}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm",
                view.active ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {view.name}
              {view.scope === "user" ? <span className="sr-only"> (my view)</span> : null}
            </Link>
          ))}
        </div>
      ) : null}
      {allowPersonal ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          <Columns3 />
          Customise
        </Button>
      ) : null}
      {active?.scope === "user" ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={deleting}
            onClick={() =>
              void runDelete({
                title: `Delete your view “${active.name}”?`,
                detail: "Only the view goes; no contract or person changes.",
                onConfirm: () => {
                  const formData = new FormData();
                  formData.set("viewId", active.id);
                  return deletePersonalRegisterView(initialState, formData);
                },
              })
            }
          >
            <Trash2 />
            Delete “{active.name}”
          </Button>
          {deleteDialog}
        </>
      ) : null}

      {open ? (
        <form
          action={saveAction}
          className="w-full space-y-4 rounded-lg border border-border bg-card p-4"
          aria-label="Save a personal register view"
        >
          <div className="grid gap-4 md:grid-cols-[minmax(0,18rem)_1fr]">
            <div className="space-y-3">
              <div>
                <FieldLabel htmlFor="register-view-name">View name</FieldLabel>
                <Input id="register-view-name" name="name" required maxLength={60} className="mt-2" placeholder="e.g. Renewals this quarter" />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isDefault" className="size-4" /> Open the register with this view
              </label>
              <p className="text-xs text-muted-foreground">
                Saving a view with an existing name replaces it. Columns you may not see stay hidden.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset>
                <legend className="text-sm font-medium">Columns</legend>
                <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto pr-2">
                  {columns.map((column) => (
                    <label key={column.key} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={selected.includes(column.key)}
                        onChange={(event) => toggle(column.key, event.target.checked)}
                      />
                      {column.label}
                      <span className="text-xs text-muted-foreground">{column.group}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <p className="text-sm font-medium">Order</p>
                <ol className="mt-2 space-y-1">
                  {selected.map((key, index) => (
                    <li key={key} className="flex items-center justify-between gap-2 rounded-md border border-border/70 px-2 py-1 text-sm">
                      <input type="hidden" name="columns" value={key} />
                      <span className="truncate">{labelOf.get(key) ?? key}</span>
                      <span className="flex gap-1">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${labelOf.get(key) ?? key} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                          <ArrowUp />
                        </Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${labelOf.get(key) ?? key} down`} disabled={index === selected.length - 1} onClick={() => move(index, 1)}>
                          <ArrowDown />
                        </Button>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={saving || selected.length === 0}>
              {saving ? "Saving…" : "Save view"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
