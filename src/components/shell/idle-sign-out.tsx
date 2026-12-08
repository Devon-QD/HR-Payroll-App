"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { logout } from "@/src/modules/auth/actions/login";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import {
  IDLE_LAST_ACTIVITY_STORAGE_KEY,
  IDLE_SIGN_OUT_PERMISSIONS,
  latestActivity,
  resolveIdlePhase,
} from "@/src/modules/auth/lib/idle-sign-out";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
const CHECK_EVERY_MS = 15_000;
/** Shared storage is written at most this often. */
const STORAGE_WRITE_EVERY_MS = 10_000;
const WARNING_TOAST_ID = "idle-sign-out-warning";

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

/**
 * Signs out payroll and administrator accounts after 30 minutes with no
 * pointer or keyboard activity in any tab, with a warning two minutes
 * before. Renders nothing.
 */
export function IdleSignOut() {
  const { user, canAny } = useAuth();
  const applies = Boolean(user) && canAny(...IDLE_SIGN_OUT_PERMISSIONS);

  useEffect(() => {
    if (!applies) return;

    let lastActivity = Date.now();
    let lastWrite = 0;
    let warned = false;
    let signingOut = false;

    const noteActivity = () => {
      const now = Date.now();
      lastActivity = now;
      if (warned) {
        warned = false;
        toast.dismiss(WARNING_TOAST_ID);
      }
      if (now - lastWrite >= STORAGE_WRITE_EVERY_MS) {
        lastWrite = now;
        writeStored(now);
      }
    };

    const check = () => {
      if (signingOut) return;
      const now = Date.now();
      lastActivity = latestActivity(lastActivity, readStored(), now);
      const phase = resolveIdlePhase(now, lastActivity);

      if (phase === "expired") {
        signingOut = true;
        toast.dismiss(WARNING_TOAST_ID);
        void logout();
        return;
      }
      if (phase === "warning" && !warned) {
        warned = true;
        toast.warning("You'll be signed out soon", {
          id: WARNING_TOAST_ID,
          description: "No activity for a while. Click or press a key to stay signed in.",
          duration: Infinity,
        });
      } else if (phase === "active" && warned) {
        // Activity in another tab.
        warned = false;
        toast.dismiss(WARNING_TOAST_ID);
      }
    };

    noteActivity();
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
      toast.dismiss(WARNING_TOAST_ID);
    };
  }, [applies]);

  return null;
}
