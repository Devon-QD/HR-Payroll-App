"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ArrowLeft, Eye, EyeOff, KeyRound, MailCheck, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import {
  completePasswordLink,
  requestPasswordReset,
  type PasswordLinkFormState,
} from "@/src/modules/auth/actions/password-links";
import { cn } from "@/lib/utils";

const initialState: PasswordLinkFormState = { status: "idle", message: "" };

const fieldClassName =
  "h-10 min-h-10 bg-white text-neutral-950 md:h-10 md:text-base dark:bg-white";

const cardClassName = cn(
  UI_ELEVATION.authCard,
  "flex flex-col gap-5 bg-white px-6 py-7 text-neutral-950 sm:px-8 sm:py-8 dark:bg-card dark:text-card-foreground",
);

function BackToSignIn() {
  return (
    <Link
      href="/login"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
    >
      <ArrowLeft className="size-3.5" aria-hidden />
      Back to sign in
    </Link>
  );
}

function FormAlert({ state }: { state: PasswordLinkFormState }) {
  if (state.status !== "error" || !state.message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive"
    >
      {state.message}
    </div>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(
    requestPasswordReset,
    initialState,
  );

  if (state.status === "success") {
    return (
      <div className={cardClassName}>
        <div className="flex items-start gap-3">
          <MailCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <div className="space-y-1">
            <h1 className="font-heading text-lg font-semibold">Check your email</h1>
            <p className="text-sm text-muted-foreground">{state.message}</p>
          </div>
        </div>
        <BackToSignIn />
      </div>
    );
  }

  return (
    <form action={action} className={cardClassName}>
      <div className="space-y-1">
        <h1 className="font-heading text-lg font-semibold">Forgot your password?</h1>
        <p className="text-sm text-muted-foreground">
          Enter the email you sign in with and we&apos;ll send you a link to choose a new password.
        </p>
      </div>
      <FormAlert state={state} />
      <div>
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          autoFocus
          required
          placeholder="name@organization.org"
          className={cn("mt-2", fieldClassName)}
          aria-invalid={Boolean(state.fieldErrors?.email) || undefined}
        />
      </div>
      <Button type="submit" disabled={pending} className="h-10 min-h-10 w-full">
        <Send />
        {pending ? "Sending…" : "Send reset link"}
      </Button>
      <BackToSignIn />
    </form>
  );
}

export function SetPasswordForm({
  token,
  email,
  firstName,
  isInvite,
}: {
  token: string;
  email: string;
  firstName: string;
  isInvite: boolean;
}) {
  const [state, action, pending] = useActionState(
    completePasswordLink,
    initialState,
  );
  const [visible, setVisible] = useState(false);

  return (
    <form action={action} className={cardClassName}>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="email" value={email} />
      <div className="space-y-1">
        <h1 className="font-heading text-lg font-semibold">
          {isInvite ? `Welcome, ${firstName}` : "Choose a new password"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isInvite
            ? "Set a password to activate your account."
            : "Your new password will sign you out on every other device."}{" "}
          Signing in as <span className="font-medium text-foreground">{email}</span>.
        </p>
      </div>
      <FormAlert state={state} />
      <div className="space-y-4">
        <div>
          <FieldLabel htmlFor="newPassword">New password</FieldLabel>
          <div className="relative mt-2">
            <Input
              id="newPassword"
              name="newPassword"
              type={visible ? "text" : "password"}
              autoComplete="new-password"
              autoFocus
              required
              minLength={10}
              className={cn(fieldClassName, "pr-10")}
              aria-invalid={Boolean(state.fieldErrors?.newPassword) || undefined}
              aria-describedby="newPasswordHint"
            />
            <button
              type="button"
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-neutral-600 hover:text-neutral-950"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible((value) => !value)}
            >
              {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
          <p
            id="newPasswordHint"
            className={cn(
              "mt-1.5 text-xs",
              state.fieldErrors?.newPassword ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {state.fieldErrors?.newPassword ??
              "At least 10 characters, using three of: lowercase, uppercase, numbers, symbols."}
          </p>
        </div>
        <div>
          <FieldLabel htmlFor="confirmPassword">Confirm password</FieldLabel>
          <Input
            id="confirmPassword"
            name="confirmPassword"
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={10}
            className={cn("mt-2", fieldClassName)}
            aria-invalid={Boolean(state.fieldErrors?.confirmPassword) || undefined}
          />
          {state.fieldErrors?.confirmPassword ? (
            <p className="mt-1.5 text-xs text-destructive">
              {state.fieldErrors.confirmPassword}
            </p>
          ) : null}
        </div>
      </div>
      <Button type="submit" disabled={pending} className="h-10 min-h-10 w-full">
        <KeyRound />
        {pending ? "Saving…" : isInvite ? "Activate account" : "Save password"}
      </Button>
    </form>
  );
}
