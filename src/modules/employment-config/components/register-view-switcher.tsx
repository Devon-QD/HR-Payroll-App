"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowDown, ArrowUp, Check, Columns3, ListFilter, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
 * The View menu of the register: list or board, the saved views, and choosing
 * your own columns. Views only change how the register is presented. The
 * column form opens under the row the button sits in.
 */
export function RegisterViewSwitcher({
  views,
  columns,
  currentColumns,
  allowPersonal,
  layouts = [],
}: {
  /** List or board, first in the menu. */
  layouts?: { label: string; href: string; active: boolean }[];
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

  if (views.length <= 1 && !allowPersonal && layouts.length === 0) return null;
  const choices = [layouts, views.length > 1 ? views.map((view) => ({ label: view.scope === "user" ? `${view.name} (mine)` : view.name, href: view.href, active: view.active })) : []].filter(
    (group) => group.length > 0,
  );

  return (
    <div className="contents">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button type="button" variant="outline" data-testid="contracts-view" />}>
          <ListFilter aria-hidden />
          View
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          {choices.map((group, index) => (
            <div key={group[0]!.href} className="contents">
              {index > 0 ? <DropdownMenuSeparator /> : null}
              {group.map((choice) => (
                <DropdownMenuItem key={choice.href} nativeButton={false} render={<Link href={choice.href} aria-current={choice.active ? "true" : undefined} />}>
                  <Check className={choice.active ? "" : "invisible"} aria-hidden />
                  {choice.label}
                </DropdownMenuItem>
              ))}
            </div>
          ))}
          {allowPersonal ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setOpen(true)}>
                <Columns3 aria-hidden />
                Choose columns
              </DropdownMenuItem>
            </>
          ) : null}
          {active?.scope === "user" ? (
            <DropdownMenuItem
              variant="destructive"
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
              <Trash2 aria-hidden />
              Delete “{active.name}”
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {deleteDialog}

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
