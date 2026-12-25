"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneFilters } from "@/src/components/layout/phone-filters";

const SELECT = "h-9 min-w-0 max-w-52 rounded-md border border-input bg-card px-3 text-sm max-md:h-10 max-md:flex-1";

type Choice = { value: string; label: string };

/** One row over All requests. Every choice applies at once and lives in the address. */
export function LeaveListFilterRow({
  q,
  year,
  type,
  status,
  years,
  types,
  statuses,
  keep,
}: {
  q: string;
  year: string;
  type: string;
  status: string;
  years: Choice[];
  types: Choice[];
  statuses: Choice[];
  /** The sort, kept when a filter changes. */
  keep: Record<string, string | undefined>;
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

  function go(change: Record<string, string>) {
    if (timer.current) clearTimeout(timer.current);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...keep, q: typed.trim(), year, type, status, ...change })) {
      if (value) params.set(key, value);
    }
    const query = params.toString();
    startTransition(() => router.replace(query ? `/people/leave?${query}` : "/people/leave", { scroll: false }));
  }

  const select = (name: string, label: string, value: string, all: string, options: Choice[]) => (
    <select key={name} aria-label={label} value={value} onChange={(event) => go({ [name]: event.target.value })} className={SELECT}>
      <option value="">{all}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );

  return (
    <form
      role="search"
      aria-label="All requests"
      aria-busy={pending}
      className="mb-3 flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        go({});
      }}
      data-testid="leave-filters"
    >
      <div className="relative min-w-0 flex-1 md:min-w-64">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={typed}
          onValueChange={(value) => {
            setTyped(value);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => go({ q: value.trim() }), 300);
          }}
          placeholder="Name or request number"
          aria-label="Search leave requests"
          autoComplete="off"
          className="pl-8"
        />
      </div>
      <PhoneFilters active={[year, type, status].filter(Boolean).length}>
        {select("year", "Year", year, "Any year", years)}
        {select("type", "Leave type", type, "Any type", types)}
        {select("status", "Status", status, "Any status", statuses)}
        {q || year || type || status ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setTyped("");
              go({ q: "", year: "", type: "", status: "" });
            }}
          >
            <X />
            Clear
          </Button>
        ) : null}
      </PhoneFilters>
    </form>
  );
}
