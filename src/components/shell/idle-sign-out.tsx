"use client";

import { useEffect, useRef, useState } from "react";
import { LogOut, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/src/components/app/overlays/modal";
import { logout } from "@/src/modules/auth/actions/login";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import {
  IDLE_LAST_ACTIVITY_STORAGE_KEY,
  IDLE_SIGN_OUT_AFTER_MS,
  IDLE_SIGN_OUT_PERMISSIONS,
  latestActivity,
  resolveIdlePhase,
} from "@/src/modules/auth/lib/idle-sign-out";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
const CHECK_EVERY_MS = 15_000;
/** Shared storage is written at most this often. */
const STORAGE_WRITE_EVERY_MS = 10_000;

function readStored(): string | null {
  try {
    return window.localStorage.getItem(IDLE_LAST_ACTIVITY_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(value: number): void {
  try {
    window.localStorage.setItem(IDLE_LAST_ACTIVITY_STORAGE_KEY, String(value));
  } catch {
    // Private window or blocked storage: this tab still tracks itself.
  }
}

/** "1:45" — minutes and seconds left. */
function formatLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

type Controls = {
  /** Counts as activity in every tab and hides the warning. */
  stay: () => void;
  signOutNow: () => void;
  /** Re-reads every tab's activity; signs out if the time is up. */
  check: () => void;
};

/**
 * Signs out payroll and administrator accounts after 30 minutes with no
 * pointer or keyboard activity in any tab. Two minutes before, a dialog
 * says why, counts down, and offers "Stay signed in" or "Sign out now".
 * The server session needs no extra call: any request (including the
 * app's background refreshes) keeps it current.
 */
export function IdleSignOut() {
  const { user, canAny } = useAuth();
  const applies = Boolean(user) && canAny(...IDLE_SIGN_OUT_PERMISSIONS);
  /** When the sign-out happens, while the warning is showing. */
  const [signOutAt, setSignOutAt] = useState<number | null>(null);
  const controls = useRef<Controls | null>(null);

  useEffect(() => {
    if (!applies) return;

    let lastActivity = Date.now();
    let lastWrite = 0;
    let warned = false;
    let signingOut = false;

    const record = (now: number, force = false) => {
      lastActivity = now;
      if (force || now - lastWrite >= STORAGE_WRITE_EVERY_MS) {
        lastWrite = now;
        writeStored(now);
      }
    };

    const hideWarning = () => {
      if (!warned) return;
      warned = false;
      setSignOutAt(null);
    };

    // While the warning shows, only its buttons (or Escape) keep the person
    // signed in, so a click on "Sign out now" is not mistaken for activity.
    const noteActivity = () => {
      if (warned || signingOut) return;
      record(Date.now());
    };

    const signOut = () => {
      if (signingOut) return;
      signingOut = true;
      void logout();
    };

    const check = () => {
      if (signingOut) return;
      const now = Date.now();
      lastActivity = latestActivity(lastActivity, readStored(), now);
      const phase = resolveIdlePhase(now, lastActivity);

      if (phase === "expired") {
        signOut();
        return;
      }
      if (phase === "warning") {
        // Also moves the countdown if another tab saw activity meanwhile.
        warned = true;
        setSignOutAt(lastActivity + IDLE_SIGN_OUT_AFTER_MS);
      } else if (phase === "active" && warned) {
        // "Stay signed in" pressed in another tab.
        hideWarning();
      }
    };

    controls.current = {
      stay: () => {
        if (signingOut) return;
        record(Date.now(), true);
        hideWarning();
      },
      signOutNow: signOut,
      check,
    };

    record(Date.now());
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, noteActivity, { passive: true });
    }
    // A PC waking from sleep is checked at once, not at the next tick.
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, CHECK_EVERY_MS);

    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, noteActivity);
      }
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
      controls.current = null;
      setSignOutAt(null);
    };
  }, [applies]);

  if (!applies || signOutAt === null) return null;
  return (
    <IdleWarningDialog
      signOutAt={signOutAt}
      onStay={() => controls.current?.stay()}
      onSignOut={() => controls.current?.signOutNow()}
      onTimeUp={() => controls.current?.check()}
    />
  );
}

function IdleWarningDialog({
  signOutAt,
  onStay,
  onSignOut,
  onTimeUp,
}: {
  signOutAt: number;
  onStay: () => void;
  onSignOut: () => void;
  onTimeUp: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [signingOut, setSigningOut] = useState(false);
  const left = signOutAt - now;

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  // At zero, check every tab once more (it may have been used) and sign out.
  const timeUp = left <= 0;
  useEffect(() => {
    if (timeUp) onTimeUp();
  }, [timeUp, now, onTimeUp]);

  return (
    <Modal
      open
      // Escape (or any other way of closing) means "stay signed in".
      onOpenChange={(open) => {
        if (!open && !signingOut) onStay();
      }}
      size="sm"
      showCloseButton={false}
      dismissible={false}
      title={
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" aria-hidden />
          You&apos;ll be signed out soon to keep your information safe
        </span>
      }
      description="Nobody has used the app for a while. If you are still here, choose Stay signed in. Anything you have not saved may be lost when you are signed out."
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={signingOut}
            onClick={() => {
              setSigningOut(true);
              onSignOut();
            }}
            data-testid="idle-sign-out-now"
          >
            <LogOut aria-hidden />
            {signingOut ? "Signing out…" : "Sign out now"}
          </Button>
          <Button
            type="button"
            autoFocus
            disabled={signingOut}
            onClick={onStay}
            data-testid="idle-stay-signed-in"
          >
            Stay signed in
          </Button>
        </>
      }
    >
      <p className="text-center" role="timer" aria-live="off" data-testid="idle-countdown">
        <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Signing out in
        </span>
        <span className="block text-3xl font-semibold tabular-nums text-heading">
          {formatLeft(left)}
        </span>
      </p>
      {/* Screen readers hear the time once a minute, not every second. */}
      <p className="sr-only" aria-live="polite">
        {left > 0 ? `About ${Math.max(1, Math.ceil(left / 60_000))} minute${Math.ceil(left / 60_000) === 1 ? "" : "s"} left.` : "Signing out."}
      </p>
    </Modal>
  );
}
