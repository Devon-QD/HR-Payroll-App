"use client";

import { useCallback, useSyncExternalStore, type ReactNode } from "react";
import { Rows3, Rows4 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

import { densityKey, readJson, writeJson } from "./collection-storage";

export type TableDensity = "comfortable" | "compact";

const CHANGE_EVENT = "qnxus:table-density";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Row density, remembered per signed-in user in this browser. */
export function useTableDensity(): [TableDensity, (next: TableDensity) => void] {
  const { user } = useAuth();
  const key = densityKey(user?.id);

  const density = useSyncExternalStore<TableDensity>(
    subscribe,
    () =>
      readJson<TableDensity>("local", key) === "compact"
        ? "compact"
        : "comfortable",
    () => "comfortable",
  );

  const setDensity = useCallback(
    (next: TableDensity) => {
      writeJson("local", key, next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );

  return [density, setDensity];
}

/**
 * Carries the density to the table cells (`group/dt` + `data-density`);
 * cells use `group-data-[density=compact]/dt:` variants.
 */
export function DensityFrame({
  children,
  className,
  ...rest
}: {
  children: ReactNode;
  className?: string;
} & Record<`data-${string}`, string | undefined>) {
  const [density] = useTableDensity();
  return (
    <div
      {...rest}
      data-density={density}
      className={cn("group/dt min-w-0", className)}
    >
      {children}
    </div>
  );
}

export function DensityToggle({ className }: { className?: string }) {
  const [density, setDensity] = useTableDensity();
  const compact = density === "compact";
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={cn("hidden md:inline-flex", className)}
      aria-pressed={compact}
      title={compact ? "Comfortable rows" : "Compact rows"}
      onClick={() => setDensity(compact ? "comfortable" : "compact")}
    >
      {compact ? <Rows3 aria-hidden /> : <Rows4 aria-hidden />}
      <span className="sr-only lg:not-sr-only">
        {compact ? "Comfortable" : "Compact"}
      </span>
    </Button>
  );
}
