"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/**
 * On a phone, a card folds down to its name and a few words and opens with a
 * tap. On anything wider it is just the card (the styles decide, so nothing
 * moves as the page loads).
 */
export function HomeFold({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="nx-home-fold" data-open={open || undefined}>
      <h2 className="nx-home-fold-head">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span className="nx-home-fold-title">{title}</span>
          {summary ? <span className="nx-home-fold-summary">{summary}</span> : null}
          <ChevronDown aria-hidden />
        </button>
      </h2>
      <div id={id} className="nx-home-fold-body">
        {children}
      </div>
    </div>
  );
}
