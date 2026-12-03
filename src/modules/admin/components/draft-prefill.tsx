"use client";

import { useEffect } from "react";

import type { DraftPayload } from "@/src/modules/admin/lib/record-drafts";

function valuesFor(payload: DraftPayload, name: string): string[] {
  const raw = payload[name];
  return raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
}

/**
 * Fills a form with a returned draft's values, the way typing would: text
 * fields and selects through the native setter plus input / change events,
 * tick-boxes and radio buttons by clicking them (so controlled ones, such as
 * "paired accessories", update their state too). Two passes, so a field that
 * appears only after another is set (position after department, accessory
 * fields after the tick-box) is filled as well.
 */
export function DraftPrefill({ formTestId, payload }: { formTestId?: string; payload: DraftPayload }) {
  useEffect(() => {
    const form = formTestId
      ? document.querySelector<HTMLFormElement>(`form[data-testid="${formTestId}"]`)
      : document.querySelector<HTMLFormElement>("form");
    if (!form) return;

    const fill = () => {
      for (const element of Array.from(form.elements)) {
        if (!(element instanceof HTMLInputElement) || !element.name) continue;
        if (element.type !== "checkbox" && element.type !== "radio") continue;
        // A tick-box missing from the draft was unticked when it was sent.
        const wanted = valuesFor(payload, element.name).includes(element.value || "on");
        if (element.checked !== wanted && !(element.type === "radio" && !wanted)) element.click();
      }
      for (const [name, raw] of Object.entries(payload)) {
        const value = Array.isArray(raw) ? raw[0] : raw;
        const field = form.elements.namedItem(name);
        if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue;
        if (field.type === "hidden" || field.type === "checkbox" || field.type === "radio" || field.type === "file") continue;
        if (field.value === value) continue;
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
