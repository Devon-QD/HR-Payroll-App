"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { todayIsoDate } from "@/src/lib/today";
import { logout } from "@/src/modules/auth/actions/login";
import { DutyAside, DutyStepForm } from "@/src/modules/hr/components/duty-form";
import type { DutyDue } from "@/src/modules/hr/data/get-duty-sign-offs";
import { DUTY_TITLE } from "@/src/modules/hr/lib/duty-sign-off";

/**
 * Asks for the duty form on every page. It has no close button, and Escape and
 * clicking outside do nothing: it goes when the employee signs, says they are
 * not back, or signs out. The form's own page already asks, so it stays away there.
 */
export function DutyGate({ due, today }: { due: DutyDue | null; today: string }) {
  const pathname = usePathname();
  const router = useRouter();
  // The app left open overnight, or through the leave: look again on the new day.
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible" && todayIsoDate() !== today) router.refresh(); };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [router, today]);
  if (!due || pathname.startsWith("/me/duty/")) return null;
  const leave = due.kind === "LEAVE";
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} className="sm:max-w-lg" data-testid="duty-gate">
        <DialogHeader>
          <DialogTitle>{DUTY_TITLE[due.kind]}</DialogTitle>
          <DialogDescription>{leave ? "Welcome back. Sign this before you start work." : "Welcome. Sign this before you start work."}</DialogDescription>
        </DialogHeader>
        {due.recallReason ? <p>You were called back to work. {due.recallReason}</p> : null}
        <p>{due.declaration}</p>
        <DutyStepForm key={due.id} id={due.id} step="SIGN" day={due.day} min={due.min} max={due.max} dayLabel={leave ? "The day I came back to work" : "The day I started work"} noteLabel="Anything to add" agree="This is true, and I sign it." button="Sign" />
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-border pt-4">
          <DutyAside key={due.id} id={due.id} kind={leave ? "NOT_BACK_SELF" : "NOT_STARTED_SELF"} />
          <form action={logout}><Button type="submit" variant="ghost">Sign out</Button></form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
