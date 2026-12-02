"use client";

import { useCallback, useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { Check, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Modal } from "@/src/components/app/overlays/modal";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

import { readJson, savedViewsKey, writeJson } from "./collection-storage";

export type SavedView = { id: string; name: string; href: string };

const CHANGE_EVENT = "qnxus:saved-views";
const EMPTY: SavedView[] = [];
const MAX_VIEWS = 20;

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// useSyncExternalStore needs a stable snapshot per raw value.
let cachedRaw: string | null = null;
let cachedViews: SavedView[] = EMPTY;

function snapshot(key: string): SavedView[] {
  const views = readJson<SavedView[]>("local", key);
  const raw = views ? JSON.stringify(views) : null;
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedViews = Array.isArray(views)
      ? views.filter(
          (view) =>
            typeof view?.name === "string" &&
            typeof view?.href === "string" &&
            view.href.startsWith("/") &&
            !view.href.startsWith("//"),
        )
      : EMPTY;
  }
  return cachedViews;
}

/**
 * Named filter/sort combinations for one list, kept in this browser per
 * signed-in user (localStorage for now; server-side views can replace the
 * store later without changing the UI). Opened from a list's ⋯ menu, so it
 * is a controlled dialog with no trigger of its own.
 */
export function SavedViews({
  listId,
  basePath,
  currentHref,
  open,
  onOpenChange,
}: {
  /** Stable id for the list, e.g. `people`. */
  listId: string;
  basePath: string;
  /** Current list URL (filters + sort, no page). */
  currentHref: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const key = savedViewsKey(user?.id, listId);
  const views = useSyncExternalStore(
    subscribe,
    () => snapshot(key),
    () => EMPTY,
  );
  const [name, setName] = useState("");

  const save = useCallback(
    (next: SavedView[]) => {
      writeJson("local", key, next.slice(0, MAX_VIEWS));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    },
    [key],
  );

  const isDefault = currentHref === basePath;
  const alreadySaved = views.some((view) => view.href === currentHref);
  const close = () => onOpenChange(false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const trimmed = name.trim();
    if (!trimmed || isDefault) return;
    save([
      ...views.filter((view) => view.name !== trimmed),
      { id: `${Date.now()}`, name: trimmed, href: currentHref },
    ]);
    setName("");
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Saved views" size="sm">
      <ul className="-mx-1 space-y-0.5" role="list">
        <li>
          <Link
            href={basePath}
            onClick={close}
            className={cn(
              "flex min-h-9 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted",
              isDefault && "font-medium",
            )}
          >
            <Check
              className={cn("size-4", isDefault ? "opacity-100" : "opacity-0")}
              aria-hidden
            />
            Default
          </Link>
        </li>
        {views.map((view) => {
          const active = view.href === currentHref;
          return (
            <li key={view.id} className="flex items-center">
              <Link
                href={view.href}
                onClick={close}
                className={cn(
                  "flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted",
                  active && "font-medium",
                )}
              >
                <Check
                  className={cn("size-4 shrink-0", active ? "opacity-100" : "opacity-0")}
                  aria-hidden
                />
                <span className="truncate">{view.name}</span>
              </Link>
              <button
                type="button"
                className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive"
                aria-label={`Delete view ${view.name}`}
                onClick={() => save(views.filter((item) => item.id !== view.id))}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>

      {isDefault ? (
        <p className="text-xs text-muted-foreground">
          Filter or sort the list, then save it here as a view.
        </p>
      ) : alreadySaved ? (
        <p className="text-xs text-muted-foreground">This view is saved.</p>
      ) : (
        <form onSubmit={onSubmit} className="flex gap-2">
          <Input
            value={name}
            onValueChange={setName}
            placeholder="Name this view"
            aria-label="View name"
            maxLength={60}
            className="h-8"
          />
          <Button type="submit" size="sm" disabled={!name.trim()}>
            Save
          </Button>
        </form>
      )}
    </Modal>
  );
}

/** How many views are saved for a list (for a count beside "Saved views"). */
export function useSavedViewCount(listId: string): number {
  const { user } = useAuth();
  const key = savedViewsKey(user?.id, listId);
  return useSyncExternalStore(
    subscribe,
    () => snapshot(key),
    () => EMPTY,
  ).length;
}
