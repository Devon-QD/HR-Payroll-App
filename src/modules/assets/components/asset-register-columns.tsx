"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Columns3 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Optional register columns. The register always shows the asset, who holds
 * it (and where), warranty and status; these can be added. Each browser
 * remembers the choice.
 */
export const OPTIONAL_REGISTER_COLUMNS = ["category", "location", "department", "condition", "warranty", "serial"] as const;
export type OptionalRegisterColumn = (typeof OPTIONAL_REGISTER_COLUMNS)[number];

export const OPTIONAL_REGISTER_COLUMN_LABELS: Record<OptionalRegisterColumn, string> = {
  category: "Category",
  location: "Location",
  department: "Department",
  condition: "Condition",
  warranty: "Warranty",
  serial: "Serial number",
};

const STORAGE_KEY = "turhc.assets.registerColumns";
const CHANGE_EVENT = "turhc:asset-register-columns";
const EMPTY = "[]";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readRaw(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Parses the stored list, keeping only known columns (client-safe; exported for tests). */
export function parseRegisterColumns(raw: string | null | undefined): OptionalRegisterColumn[] {
  try {
    const value: unknown = JSON.parse(raw ?? EMPTY);
    if (!Array.isArray(value)) return [];
    return OPTIONAL_REGISTER_COLUMNS.filter((column) => value.includes(column));
  } catch {
    return [];
  }
}

export function useRegisterColumns(): [OptionalRegisterColumn[], (column: OptionalRegisterColumn, on: boolean) => void] {
  // The raw string is the snapshot (stable between renders); parsed per render.
  const raw = useSyncExternalStore(subscribe, readRaw, () => EMPTY);
  const columns = parseRegisterColumns(raw);
  const toggle = useCallback((column: OptionalRegisterColumn, on: boolean) => {
    const current = parseRegisterColumns(readRaw());
    const next = on ? [...new Set([...current, column])] : current.filter((item) => item !== column);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Blocked storage: the choice still applies until the page reloads.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [columns, toggle];
}

export function RegisterColumnsMenu() {
  const [columns, toggle] = useRegisterColumns();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" size="sm" className="hidden md:inline-flex" data-testid="asset-register-columns" />}
      >
        <Columns3 aria-hidden />
        <span className="sr-only lg:not-sr-only">Columns</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Show columns</DropdownMenuLabel>
          {OPTIONAL_REGISTER_COLUMNS.map((column) => (
            <DropdownMenuCheckboxItem
              key={column}
              checked={columns.includes(column)}
              onCheckedChange={(checked) => toggle(column, Boolean(checked))}
            >
              {OPTIONAL_REGISTER_COLUMN_LABELS[column]}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
