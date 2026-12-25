"use client";

import { useEffect } from "react";
import { MailCheck, MonitorX, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  sendUserPasswordLink,
  signOutUserEverywhere,
  type UserAccountLinkState,
} from "@/src/modules/admin/actions/reset-user-password";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: UserAccountLinkState = { status: "idle", message: "" };

function useToastState(state: UserAccountLinkState) {
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);
}

/**
 * Preferred account recovery: email a single-use link instead of typing a
 * password for someone, and end sessions on lost/shared devices.
 */
export function UserSessionControls({
  userId,
  userName,
  isSelf,
  isInvited,
}: {
  userId: string;
  userName: string;
  isSelf: boolean;
  isInvited: boolean;
}) {
  const [linkState, linkAction, linkPending] = useKeepValuesFormAction(
    sendUserPasswordLink,
    initialState, { resetOnSuccess: true },
  );
  const [signOutState, signOutAction, signOutPending] = useKeepValuesFormAction(
    signOutUserEverywhere,
    initialState, { resetOnSuccess: true },
  );

  useToastState(linkState);
  useToastState(signOutState);

  if (isSelf) {
    return null;
  }

  return (
    <section id="account-security">
      <div className="mb-4 flex items-center gap-2">
        <ShieldCheck className="size-4 text-muted-foreground" />
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          Sign-in &amp; sessions
        </h2>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        {isInvited
          ? `${userName} hasn't activated their account yet. Resend the set-up link to their sign-in email.`
          : `Email ${userName} a one-time link to choose a new password, or sign them out of every device.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <form onSubmit={linkAction}>
          <input type="hidden" name="userId" value={userId} />
          <Button type="submit" variant="outline" disabled={linkPending}>
            <MailCheck />
            {linkPending
              ? "Sending…"
              : isInvited
                ? "Resend set-up link"
                : "Email reset link"}
          </Button>
        </form>
        <form onSubmit={signOutAction}>
          <input type="hidden" name="userId" value={userId} />
          <Button type="submit" variant="outline" disabled={signOutPending}>
            <MonitorX />
            {signOutPending ? "Signing out…" : "Sign out everywhere"}
          </Button>
        </form>
      </div>
    </section>
  );
}
