"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import {
  FROM_PARAM,
  neighbourRecords,
  pathOf,
  readFromParam,
  withFromParam,
} from "@/src/lib/collection-url";

import {
  ACTIVE_RECORD_KEY,
  MAX_CONTEXT_AGE_MS,
  MAX_SCROLL_AGE_MS,
  listContextKey,
  readJson,
  removeKey,
  scrollKey,
  writeJson,
  type ActiveRecordContext,
  type StoredListContext,
  type StoredScroll,
} from "./collection-storage";

/**
 * Remembers a list for the record pages opened from it (§13.4):
 * - the ordered record paths, for previous / next record navigation;
 * - the scroll position when a row is opened, restored on return.
 *
 * Rendered by `DataTable`; `listHref` is the exact list URL that row links
 * carry in `?from=`.
 */
export function CollectionContextRecorder({
  listHref,
  recordPaths,
}: {
  listHref: string;
  recordPaths: string[];
}) {
  const pathsSignature = recordPaths.join("\n");

  useEffect(() => {
    if (recordPaths.length === 0) return;
    writeJson("session", listContextKey(listHref), {
      paths: recordPaths,
      at: Date.now(),
    } satisfies StoredListContext);
    // pathsSignature covers recordPaths content.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [listHref, pathsSignature]);

  // Restore the scroll position saved when a row of this list was opened.
  useEffect(() => {
    const key = scrollKey(listHref);
    const saved = readJson<StoredScroll>("session", key);
    removeKey("session", key);
    if (!saved || Date.now() - saved.at > MAX_SCROLL_AGE_MS) return;
    if (window.scrollY > 0) return;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: saved.y, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [listHref]);

  // Save the scroll position when a link that carries this list is followed.
  useEffect(() => {
    function onClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      const query = href.split("?")[1]?.split("#")[0];
      if (!query) return;
      const from = new URLSearchParams(query).get(FROM_PARAM);
      if (from !== listHref) return;
      writeJson("session", scrollKey(listHref), {
        y: window.scrollY,
        at: Date.now(),
      } satisfies StoredScroll);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [listHref]);

  return null;
}

export type ListReturnContext = {
  /** Validated list URL the current record was opened from. */
  from: string;
  /** Record path in that list (the current page may be one of its tabs). */
  recordPath: string | null;
  position: number;
  count: number;
  previousHref: string | null;
  nextHref: string | null;
};

function resolveContext(pathname: string, search: string): ListReturnContext | null {
  const fromQuery = readFromParam(new URLSearchParams(search).get(FROM_PARAM));
  let from = fromQuery;

  if (!from) {
    const active = readJson<ActiveRecordContext>("session", ACTIVE_RECORD_KEY);
    if (
      active &&
      Date.now() - active.at < MAX_CONTEXT_AGE_MS &&
      (pathname === active.recordPath ||
        pathname.startsWith(`${active.recordPath}/`))
    ) {
      from = readFromParam(active.from);
    }
  }

  // Never treat the list itself as a record of the list.
  if (!from || pathOf(from) === pathname) return null;

  const stored = readJson<StoredListContext>("session", listContextKey(from));
  const paths =
    stored && Date.now() - stored.at < MAX_CONTEXT_AGE_MS ? stored.paths : [];
  const { index, previous, next } = neighbourRecords(paths, pathname);
  const recordPath = index >= 0 ? paths[index]! : null;

  if (fromQuery && recordPath) {
    writeJson("session", ACTIVE_RECORD_KEY, {
      recordPath,
      from: fromQuery,
      at: Date.now(),
    } satisfies ActiveRecordContext);
  }

  return {
    from,
    recordPath,
    position: index + 1,
    count: paths.length,
    previousHref: previous ? withFromParam(previous, from) : null,
    nextHref: next ? withFromParam(next, from) : null,
  };
}

/**
 * The list the current page was opened from, if any (from `?from=` or the
 * record the user is still inside). Reads `window.location` after each
 * navigation so no Suspense boundary is needed around the header.
 */
export function useListReturnContext(): ListReturnContext | null {
  const pathname = usePathname();
  const [context, setContext] = useState<ListReturnContext | null>(null);

  useEffect(() => {
    // Storage and location are only readable after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from browser state
    setContext(resolveContext(pathname, window.location.search));
  }, [pathname]);

  return context;
}
