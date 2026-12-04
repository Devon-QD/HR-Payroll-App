"use client";

import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { useApplicationChrome } from "@/src/core/providers/application-chrome-provider";
import {
  changePassword,
  type ChangePasswordFormState,
} from "@/src/modules/auth/actions/change-password";
import { logout } from "@/src/modules/auth/actions/login";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: ChangePasswordFormState = {
  status: "idle",
  message: "",
};

export function ChangePasswordForm({ forced = false }: { forced?: boolean }) {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";
  const [state, action, pending] = useKeepValuesFormAction(changePassword, initialState);
  const chrome = useApplicationChrome();

  useEffect(() => {
    if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state]);

  const cancelHref = safeRedirectPath(nextPath);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <form onSubmit={action} className="flex flex-col gap-6">
        <input type="hidden" name="next" value={nextPath} />

        <div className="space-y-2 text-center">
          <p className="text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
            {chrome.shortName}
          </p>
          <h1 className={UI_TYPOGRAPHY.authHero}>
            {forced ? "Set a new password" : "Change password"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {forced
              ? "Your account was issued a temporary password. Choose a new one before continuing."
              : "Update the password used to sign in to your workspace."}
          </p>
        </div>

        {state.status === "error" && (
          <div className="border-y border-destructive/40 bg-destructive/5 py-3 text-center text-sm text-destructive">
            {state.message}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <FieldLabel htmlFor="currentPassword">Current password</FieldLabel>
            <Input
              id="currentPassword"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              className="mt-2"
            />
            {state.fieldErrors?.currentPassword && (
              <FieldError>{state.fieldErrors.currentPassword}</FieldError>
            )}
          </div>

          <div>
            <FieldLabel htmlFor="newPassword">New password</FieldLabel>
            <Input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              className="mt-2"
            />
            {state.fieldErrors?.newPassword ? (
              <FieldError>{state.fieldErrors.newPassword}</FieldError>
            ) : (
              <FieldHint>At least 10 characters, using three of: lowercase, uppercase, numbers, symbols.</FieldHint>
            )}
          </div>

          <div>
            <FieldLabel htmlFor="confirmPassword">
              Confirm new password
            </FieldLabel>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              className="mt-2"
            />
            {state.fieldErrors?.confirmPassword && (
              <FieldError>{state.fieldErrors.confirmPassword}</FieldError>
            )}
          </div>
        </div>

        <Button type="submit" disabled={pending} className="w-full">
          <KeyRound />
          {pending ? "Saving…" : "Save new password"}
        </Button>
      </form>

      {forced ? (
        <form action={logout} className="text-center">
          <Button
            type="submit"
            variant="ghost"
            className="text-muted-foreground"
          >
            Sign out
          </Button>
        </form>
      ) : (
        <div className="text-center">
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={cancelHref} />}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
