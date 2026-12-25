"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** One row over the contracts: search, current or ended, and how the list is shown. */
export function ContractsFilterRow({
  q,
  params,
  choices,
  children,
}: {
  q: string;
  /** The rest of the address, kept while typing. */
  params: Record<string, string | undefined>;
  choices: { label: string; count: number; href: string; active: boolean }[];
  children?: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [typed, setTyped] = useState(q);
  const [seen, setSeen] = useState(q);
  // The address changed (Clear, back): show it, unless that is what was just typed.
  if (seen !== q) {
    setSeen(q);
    if (typed.trim() !== q) setTyped(q);
  }
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function go(value: string) {
    if (timer.current) clearTimeout(timer.current);
    const next = new URLSearchParams();
    for (const [key, entry] of Object.entries({ ...params, q: value.trim(), page: undefined })) {
      if (entry) next.set(key, entry);
    }
    const query = next.toString();
    startTransition(() => router.replace(query ? `/contracts?${query}` : "/contracts", { scroll: false }));
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="contracts-filters">
      <form
        role="search"
        aria-label="Contracts"
        aria-busy={pending}
        className="relative min-w-0 flex-1 basis-60"
        onSubmit={(event) => {
          event.preventDefault();
          go(typed);
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={typed}
          onValueChange={(value) => {
            setTyped(value);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => go(value), 300);
          }}
          placeholder="Name or contract number"
          aria-label="Search contracts"
          autoComplete="off"
          className="pl-8"
        />
      </form>
      <nav aria-label="Current or ended contracts" className="inline-flex gap-1 rounded-lg border border-border/70 bg-muted/40 p-1">
        {choices.map((choice) => (
          <Link
            key={choice.label}
            href={choice.href}
            aria-current={choice.active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm transition-colors",
              choice.active ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {choice.label} <span className="tabular-nums">{choice.count}</span>
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
