"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

export type AutosaveResult = { ok: true; updatedAt: string } | { ok: false; message: string };
export type AutosaveStatus = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "failed"; message: string };

const WAIT_MS = 1500;

/** What the form would send, without the version stamp. */
function contents(form: HTMLFormElement): string {
  return JSON.stringify([...new FormData(form).entries()].filter(([name, value]) => name !== "updatedAt" && typeof value === "string"));
}

/**
 * Saves a draft a moment after the person stops typing, one save at a time.
 * The form needs a hidden `updatedAt`: it is moved on after each save, so a
 * later save or submit is not taken for an old copy. A button pressed while
 * a save is on its way waits for it, then goes through.
 *
 * `cleanKey` changes only when everything on screen is stored; give it to
 * the unsaved-changes warning. `busy`: the form is being sent by a button,
 * so nothing is saved alongside it.
 */
export function useAutosave(form: HTMLFormElement | null, save: (data: FormData) => Promise<AutosaveResult>, busy: boolean) {
  const [status, setStatus] = useState<AutosaveStatus>({ kind: "idle" });
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [cleanKey, setCleanKey] = useState(0);
  const flight = useRef<Promise<void> | null>(null);
  const submitting = useRef(false);
  const sending = useRef(busy);
  useEffect(() => {
    sending.current = busy;
  }, [busy]);

  useEffect(() => {
    if (!form) return;
    let timer: number | undefined;
    let stopped = false;
    let stored: string | null = null;
    // After the first paint, once effects have filled the fields.
    const start = window.setTimeout(() => {
      stored = contents(form);
    }, 0);

    const run = () => {
      window.clearTimeout(timer);
      if (stopped || submitting.current || stored === null) return;
      if (flight.current || sending.current) {
        timer = window.setTimeout(run, WAIT_MS);
        return;
      }
      const copy = contents(form);
      if (copy === stored) return;
      setStatus({ kind: "saving" });
      flight.current = save(new FormData(form))
        .catch((): AutosaveResult => ({ ok: false, message: "Not saved. Check your connection, then use Save draft." }))
        .then((result) => {
          flight.current = null;
          if (stopped) return;
          if (!result.ok) {
            setStatus({ kind: "failed", message: result.message });
            return;
          }
          stored = copy;
          const stamp = form.elements.namedItem("updatedAt");
          if (stamp instanceof HTMLInputElement) stamp.value = result.updatedAt;
          setUpdatedAt(result.updatedAt);
          setStatus({ kind: "saved", at: new Date() });
          if (contents(form) === copy) setCleanKey((key) => key + 1);
          else timer = window.setTimeout(run, WAIT_MS);
        });
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, WAIT_MS);
    };
    // Switching to another app on a phone may be the last thing they do here.
    const hidden = () => {
      if (document.visibilityState === "hidden") run();
    };
    // "click": buttons that fill a field in.
    const events = ["input", "change", "click"] as const;
    for (const name of events) form.addEventListener(name, later);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stopped = true;
      window.clearTimeout(start);
      window.clearTimeout(timer);
      for (const name of events) form.removeEventListener(name, later);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [form, save]);

  /** Wraps the form's own submit. */
  const waitFor = useCallback((onSubmit: (event: FormEvent<HTMLFormElement>) => void) => (event: FormEvent<HTMLFormElement>) => {
    const inFlight = flight.current;
    if (!inFlight) {
      onSubmit(event);
      return;
    }
    event.preventDefault();
    const target = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    submitting.current = true;
    void inFlight.then(() => {
      submitting.current = false;
      if (target.isConnected) target.requestSubmit(submitter);
    });
  }, []);

  return { status, updatedAt, cleanKey, waitFor };
}
