"use client";

import { useId, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * On a phone, filters wait behind one button so the list starts higher; on
 * wider screens they sit in the row as before. They stay in the form either
 * way, so a hidden choice is still sent.
 */
export function PhoneFilters({ active, children }: { /** How many are set. */ active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button
        type="button"
        variant={open || active > 0 ? "secondary" : "outline"}
        className="shrink-0 md:hidden"
        aria-expanded={open}
        aria-controls={id}
        data-testid="phone-filters"
        onClick={() => setOpen((on) => !on)}
      >
        <SlidersHorizontal />
        <span className="sr-only">Filters</span>
        {active > 0 ? active : null}
      </Button>
      <div id={id} className={open ? "flex w-full flex-wrap items-center gap-2 md:contents" : "hidden md:contents"}>
        {children}
      </div>
    </>
  );
}
