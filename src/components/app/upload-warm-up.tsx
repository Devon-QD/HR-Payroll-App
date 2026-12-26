"use client";

import { useEffect } from "react";

const AGAIN_AFTER_MS = 10 * 60_000;
let askedAt = -Infinity;

/** The field is a file field, or sits in a form that has one. */
function leadsToUpload(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.matches('input[type="file"]') || Boolean(target.closest("form")?.querySelector('input[type="file"]'));
}

/**
 * Wakes the virus scanner as soon as someone starts on a form that takes a
 * file, so it is ready by the time they send it. Watches the whole app, so a
 * new upload form needs nothing. See warmScanner.
 */
export function UploadWarmUp() {
  useEffect(() => {
    const onStart = (event: Event) => {
      if (performance.now() - askedAt < AGAIN_AFTER_MS || !leadsToUpload(event.target)) return;
      askedAt = performance.now();
      void fetch("/api/uploads/prepare", { method: "POST" }).catch(() => undefined);
    };
    // Buttons that open the file picker click the hidden field, which lands here too.
    const events = ["focusin", "click", "dragover"] as const;
    for (const name of events) document.addEventListener(name, onStart, { capture: true, passive: true });
    return () => {
      for (const name of events) document.removeEventListener(name, onStart, { capture: true });
    };
  }, []);
  return null;
}
