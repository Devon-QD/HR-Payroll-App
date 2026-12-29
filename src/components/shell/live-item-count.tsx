"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const FRESH_MS = 30_000;
const remembered = new Map<string, { at: number; count: number }>();

/**
 * A menu link's own count, asked for only while its menu shows and at most
 * every half minute, so no other page waits for it. Empty until it arrives.
 */
export function LiveItemCount({ url, label }: { url: string; label: string }) {
  const pathname = usePathname();
  const [count, setCount] = useState(() => remembered.get(url)?.count ?? 0);
  useEffect(() => {
    const known = remembered.get(url);
    if (known && Date.now() - known.at < FRESH_MS) return;
    const stop = new AbortController();
    fetch(url, { signal: stop.signal, cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { count?: unknown } | null) => {
        if (typeof body?.count !== "number") return;
        remembered.set(url, { at: Date.now(), count: body.count });
        setCount(body.count);
      })
      .catch(() => undefined);
    return () => stop.abort();
  }, [url, pathname]);
  if (count <= 0) return null;
  return (
    <span className="ec-count" aria-label={`${count} ${label}`} data-testid="nav-live-count">
      {count > 99 ? "99+" : count}
    </span>
  );
}
