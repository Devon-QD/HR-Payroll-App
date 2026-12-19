import { toast as sonnerToast } from "sonner";

/**
 * How long each kind of toast stays on screen. Slow readers miss short
 * messages, so errors stay until the person closes them (every toast has a
 * close button), warnings stay 10 seconds, and success/info 6 seconds.
 */
export const TOAST_DURATIONS = {
  success: 6_000,
  info: 6_000,
  warning: 10_000,
  error: Number.POSITIVE_INFINITY,
} as const;

let durationsInstalled = false;

/**
 * Sonner has one Toaster-wide duration, not one per kind, and many modules
 * call sonner's `toast` directly. Wrap its `error` and `warning` once so they
 * get their longer default unless the caller passes its own `duration`.
 * (Success and info use the Toaster's `duration`.)
 */
export function installToastDurations() {
  if (durationsInstalled) return;
  durationsInstalled = true;
  const { error, warning } = sonnerToast;
  sonnerToast.error = ((message, data) =>
    error(message, { duration: TOAST_DURATIONS.error, ...data })) as typeof error;
  sonnerToast.warning = ((message, data) =>
    warning(message, { duration: TOAST_DURATIONS.warning, ...data })) as typeof warning;
}

/**
 * Single entry point for transient toasts.
 * Modules should call these helpers so position and styling stay consistent.
 */
export const toast = {
  success: (title: string, description?: string) =>
    sonnerToast.success(title, { description, duration: TOAST_DURATIONS.success }),
  information: (title: string, description?: string) =>
    sonnerToast.info(title, { description, duration: TOAST_DURATIONS.info }),
  warning: (title: string, description?: string) =>
    sonnerToast.warning(title, { description, duration: TOAST_DURATIONS.warning }),
  error: (title: string, description?: string) =>
    sonnerToast.error(title, { description, duration: TOAST_DURATIONS.error }),
  critical: (title: string, description?: string) =>
    sonnerToast.error(title, {
      description,
      duration: TOAST_DURATIONS.error,
      className: "border-destructive/40",
    }),
  dismiss: sonnerToast.dismiss,
  message: sonnerToast,
};

export { sonnerToast };
