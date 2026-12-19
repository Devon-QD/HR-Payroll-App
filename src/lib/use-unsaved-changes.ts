"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";

/**
 * Warns before work is lost: closing or reloading the tab (the browser's own
 * "Leave site?" prompt) and clicking a link inside the app (a themed
 * "Leave without saving?" dialog). Render the returned dialog once:
 *
 *   const unsavedDialog = useUnsavedChangesWarning(dirty);
 *   return <>…{unsavedDialog}</>;
 *
 * The App Router has no navigation events, so in-app links are caught with
 * one click listener on the window (capture phase, ahead of `next/link`).
 * Programmatic `router.push` (e.g. after a successful save) is not caught.
 */
export function useUnsavedChangesWarning(isDirty: boolean): ReactNode {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const bypass = useRef(false);

  useEffect(() => {
    if (!isDirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers need returnValue set to show the prompt.
      event.returnValue = "";
    };

    const onClick = (event: MouseEvent) => {
      if (bypass.current) return;
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // File downloads and API routes don't leave the page.
      if (url.pathname.startsWith("/api/")) return;
      // Same page (e.g. a #section link): nothing is lost.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      void confirm({
        title: "Leave without saving?",
        description: "You have changes on this page that are not saved yet. If you leave now, they will be lost.",
        confirmLabel: "Leave without saving",
        cancelLabel: "Stay on this page",
        tone: "destructive",
      }).then((leave) => {
        if (!leave) return;
        if (anchor.isConnected) {
          // Replay the original click so the link behaves exactly as before.
          bypass.current = true;
          try {
            anchor.click();
          } finally {
            bypass.current = false;
          }
        } else {
          router.push(`${url.pathname}${url.search}${url.hash}`);
        }
      });
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [isDirty, confirm, router]);

  return dialog;
}

/**
 * The form's current values as one comparable string. Hidden inputs are left
 * out: they carry derived values and server fields (e.g. `updatedAt`) that
 * change on refresh without the person typing anything. Unnamed fields (a
 * controlled comment box whose text goes out in a hidden JSON input) count
 * by position. A field with `data-unsaved-ignore` is skipped (e.g. a search
 * box inside the form).
 */
function snapshotForm(form: HTMLFormElement): string {
  const parts: string[] = [];
  Array.from(form.elements).forEach((element, index) => {
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    if (element.disabled || element.hasAttribute("data-unsaved-ignore")) return;
    const key = element.name || `#${index}`;
    if (element instanceof HTMLInputElement) {
      const type = element.type;
      if (type === "hidden" || type === "submit" || type === "button" || type === "reset" || type === "image") return;
      if (type === "checkbox" || type === "radio") {
        parts.push(`${key}=${element.checked ? element.value : ""}`);
        return;
      }
      if (type === "file") {
        const names = Array.from(element.files ?? []).map((f) => `${f.name}:${f.size}`);
        parts.push(`${key}=${names.join(",")}`);
        return;
      }
    }
    if (element instanceof HTMLSelectElement && element.multiple) {
      const values = Array.from(element.selectedOptions).map((o) => o.value);
      parts.push(`${key}=${values.join(",")}`);
      return;
    }
    parts.push(`${key}=${element.value}`);
  });
  return parts.join("\u0000");
}

/**
 * True once any field of the form differs from its value when the form
 * appeared, false again if it is changed back. When `savedKey` changes to a
 * new non-null value (pass the action result only when it succeeded, e.g.
 * `state.status === "success" ? state : null`), the current values become
 * the new starting point.
 *
 * Takes the form element itself (from a state callback ref), so forms that
 * appear later, e.g. inside a drawer, are tracked when they mount:
 *
 *   const [form, setForm] = useState<HTMLFormElement | null>(null);
 *   const unsavedDialog = useUnsavedFormWarning(form, state.status === "success" ? state : null);
 *   <form ref={setForm} …>
 */
export function useFormDirty(
  form: HTMLFormElement | null,
  savedKey?: unknown,
): boolean {
  // Kept with the form it belongs to, so a form that closes (a drawer) and
  // opens again never starts out "dirty".
  const [state, setState] = useState<{ form: HTMLFormElement | null; dirty: boolean }>({ form: null, dirty: false });
  const initial = useRef<string | null>(null);

  // Starting point: after the first paint, so effects that fill fields run first.
  useEffect(() => {
    initial.current = null;
    if (!form) return;
    const timer = window.setTimeout(() => {
      initial.current = snapshotForm(form);
      setState({ form, dirty: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [form]);

  // A successful save: what is on screen now is what is stored. A null or
  // undefined key (idle, or a refused save) keeps the old starting point.
  useEffect(() => {
    if (!form || savedKey == null || savedKey === false) return;
    const timer = window.setTimeout(() => {
      initial.current = snapshotForm(form);
      setState({ form, dirty: false });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [form, savedKey]);

  useEffect(() => {
    if (!form) return;
    let timer: number | undefined;
    const recheck = () => {
      window.clearTimeout(timer);
      // Let React commit controlled values (custom pickers, toggles) first.
      timer = window.setTimeout(() => {
        if (initial.current === null) return;
        const dirty = snapshotForm(form) !== initial.current;
        setState((previous) => (previous.form === form && previous.dirty === dirty ? previous : { form, dirty }));
      }, 30);
    };
    // "reset": forms that clear themselves after a successful save.
    const events = ["input", "change", "click", "keyup", "reset"] as const;
    for (const name of events) form.addEventListener(name, recheck);
    return () => {
      window.clearTimeout(timer);
      for (const name of events) form.removeEventListener(name, recheck);
    };
  }, [form]);

  return form !== null && state.form === form && state.dirty;
}

/** `useFormDirty` and `useUnsavedChangesWarning` together. Render the result. */
export function useUnsavedFormWarning(
  form: HTMLFormElement | null,
  savedKey?: unknown,
): ReactNode {
  return useUnsavedChangesWarning(useFormDirty(form, savedKey));
}
