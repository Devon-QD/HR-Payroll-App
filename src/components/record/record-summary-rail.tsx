"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Summary rail. On wide screens (≥1024px) it is a sticky column whose toggle
 * is hidden. Below that the same element is a "Summary" card; it starts
 * folded on phones and tablets so the record body stays near the top.
 */
export function RecordSummaryRail({
  children,
  label = "Summary",
}: {
  children: ReactNode;
  label?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (window.matchMedia("(max-width: 1023px)").matches) {
      element.open = false;
    }
    // Keep the rail open if the window widens past the breakpoint.
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (wide.matches) element.open = true;
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  return (
    <details ref={ref} className="nx-record-rail" open aria-label={label}>
      <summary>{label}</summary>
      <div className="nx-record-rail-body">{children}</div>
    </details>
  );
}
