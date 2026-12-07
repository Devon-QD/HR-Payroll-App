"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type SelectionState = {
  ids: string[];
  selected: ReadonlySet<string>;
  toggle: (id: string, on: boolean) => void;
  setAll: (on: boolean) => void;
  name: string;
  formId?: string;
};

const SelectionContext = createContext<SelectionState | null>(null);

/**
 * Optional row selection. Row checkboxes are real form fields (`name`,
 * optional `form` id), so a server-action form elsewhere on the page receives
 * the selected ids without client glue.
 */
export function SelectionProvider({
  ids,
  name,
  formId,
  children,
}: {
  ids: string[];
  name: string;
  formId?: string;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  const toggle = useCallback((id: string, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const setAll = useCallback(
    (on: boolean) => setSelected(on ? new Set(ids) : new Set()),
    [ids],
  );

  const value = useMemo(
    () => ({
      ids,
      // Drop ids that left the page (filter or page change).
      selected: new Set([...selected].filter((id) => ids.includes(id))),
      toggle,
      setAll,
      name,
      formId,
    }),
    [ids, selected, toggle, setAll, name, formId],
  );

  return (
    <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>
  );
}

function useSelection(): SelectionState {
  const value = useContext(SelectionContext);
  if (!value) throw new Error("Selection components need a SelectionProvider");
  return value;
}

const CHECKBOX =
  "size-4 shrink-0 cursor-pointer rounded-none border border-input accent-primary";

export function SelectAllCheckbox() {
  const { ids, selected, setAll } = useSelection();
  const all = ids.length > 0 && selected.size === ids.length;
  const some = selected.size > 0 && !all;
  return (
    <input
      type="checkbox"
      className={CHECKBOX}
      aria-label="Select all rows on this page"
      checked={all}
      ref={(node) => {
        if (node) node.indeterminate = some;
      }}
      onChange={(event) => setAll(event.target.checked)}
    />
  );
}

export function RowSelectCheckbox({ id, label }: { id: string; label: string }) {
  const { selected, toggle, name, formId } = useSelection();
  return (
    <input
      type="checkbox"
      className={cn(CHECKBOX, "relative z-[2]")}
      name={name}
      value={id}
      form={formId}
      aria-label={label}
      checked={selected.has(id)}
      onChange={(event) => toggle(id, event.target.checked)}
    />
  );
}

/** "n selected" + bulk actions; only shown while something is selected. */
export function SelectionBar({ actions }: { actions?: ReactNode }) {
  const { selected, setAll } = useSelection();
  if (selected.size === 0) return null;
  return (
    <div
      role="status"
      className="mb-3 flex flex-wrap items-center gap-3 border border-border bg-muted/40 px-3 py-2 text-sm"
    >
      <span className="font-medium">{selected.size} selected</span>
      <button
        type="button"
        className="text-xs text-muted-foreground underline-offset-4 hover:underline"
        onClick={() => setAll(false)}
      >
        Clear
      </button>
      {actions ? <div className="ml-auto flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** Selected row ids, for bulk actions that need them on the client (e.g. a confirm dialog). */
export function useSelectedIds(): { ids: string[]; clear: () => void } {
  const { selected, setAll } = useSelection();
  return { ids: [...selected], clear: () => setAll(false) };
}
