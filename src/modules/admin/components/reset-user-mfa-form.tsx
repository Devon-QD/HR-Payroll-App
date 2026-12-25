"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  resetUserMfa,
  type ResetUserMfaFormState,
} from "@/src/modules/admin/actions/reset-user-mfa";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ResetUserMfaFormState = { status: "idle", message: "" };

export function ResetUserMfaForm({ userId }: { userId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useKeepValuesFormAction(resetUserMfa, initialState, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "success") {
      // The refreshed page hides this form once the user has no active MFA.
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <ShieldOff />
        Reset two-step verification
      </Button>
    );
  }

  return (
    <form onSubmit={action} className="max-w-xl space-y-3 rounded-xl border border-border p-4">
      <input type="hidden" name="userId" value={userId} />
      <p className="text-sm">
        Use this when the person lost their phone. Their authenticator and
        recovery codes stop working, they are signed out everywhere, and they
        set up two-step verification again at next sign-in. This is recorded
        in the audit log.
      </p>
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
      <label htmlFor="mfaResetReason" className="text-sm font-medium">
        Reason (required)
      </label>
      <Textarea
        id="mfaResetReason"
        name="reason"
        rows={2}
        required
        minLength={10}
        placeholder="e.g. Lost phone; identity confirmed in person by HR on 1 Dec"
      />
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Resetting…" : "Reset"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
