"use client";

import { useEffect } from "react";

import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";

/**
 * Fills a form with a returned draft's values, the way typing would: sets
 * each named field through the native setter and fires input / change, so
 * controlled selects (department → positions) update too. Two passes, so a
 * select that depends on another (position after department) finds its
 * options.
 */
export function DraftPrefill({ formTestId, payload }: { formTestId?: string; payload: DraftPayload }) {
  useEffect(() => {
    const form = formTestId
      ? document.querySelector<HTMLFormElement>(`form[data-testid="${formTestId}"]`)
      : document.querySelector<HTMLFormElement>("form");
    if (!form) return;
    const fill = () => {
      for (const [name, raw] of Object.entries(payload)) {
        const value = Array.isArray(raw) ? raw[0] : raw;
        const field = form.elements.namedItem(name);
        if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue;
        if (field.type === "hidden" || field.value === value) continue;
        if (field instanceof HTMLSelectElement && ![...field.options].some((option) => option.value === value)) continue;
        const proto = Object.getPrototypeOf(field) as object;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
      }
    };
    fill();
    const again = window.setTimeout(fill, 150);
    return () => window.clearTimeout(again);
  }, [formTestId, payload]);
  return null;
}
