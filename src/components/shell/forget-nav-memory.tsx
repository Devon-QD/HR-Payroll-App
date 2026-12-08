"use client";

import { useEffect } from "react";

import { markUnavailable } from "@/src/lib/shell/shell-preferences";
import { useAuth } from "@/src/modules/auth/context/auth-provider";

/**
 * Rendered by the not-found screen: the rail must never send the person
 * back to a page that no longer opens (a deleted record, lost access).
 */
export function ForgetNavMemory() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  useEffect(() => {
    markUnavailable(userId, window.location.pathname);
  }, [userId]);
  return null;
}
