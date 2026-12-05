"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useToastAction } from "@/src/lib/use-toast-action";
import { setMfaSwitch, type MfaSwitchState } from "@/src/modules/admin/actions/mfa-switch";

const idle: MfaSwitchState = { status: "idle", message: "" };

export function MfaSwitchForm({ enabled, canChange }: { enabled: boolean; canChange: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [run, pending] = useToastAction(setMfaSwitch, idle, () => router.refresh());
  return (
    <form action={run} className="space-y-4" data-testid="mfa-switch-form">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          name="enabled"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          disabled={!canChange || pending}
          className="mt-0.5 size-5"
          data-testid="mfa-switch-toggle"
        />
        <span>
          <span className="block text-sm font-semibold text-heading">Require two-step verification</span>
          <span className="block text-sm text-muted-foreground">
            {on
              ? "On: people with an authenticator enter a code at sign-in, administration, HR and payroll staff must set one up, and sensitive actions ask for a fresh code."
              : "Off: nobody is asked for a code, at sign-in or before sensitive actions. Use this only while testing."}
          </span>
        </span>
      </label>
      {canChange ? (
        <Button type="submit" disabled={pending || on === enabled}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">Only administrators can change this.</p>
      )}
    </form>
  );
}
