"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { cn } from "@/lib/utils";
import {
  verifyLoginMfa,
  type LoginMfaFormState,
} from "@/src/modules/auth/actions/login";
import {
  confirmMfaEnrolment,
  regenerateMfaRecoveryCodes,
  startMfaEnrolment,
  verifyStepUp,
  type MfaCodeFormState,
  type MfaEnrolmentStartState,
} from "@/src/modules/auth/actions/mfa";

const idleCodeState: MfaCodeFormState = { status: "idle", message: "" };

function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm font-medium text-destructive"
    >
      {message}
    </div>
  );
}

function CodeInput({ id = "code", label }: { id?: string; label: string }) {
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        name="code"
        required
        autoFocus
        autoComplete="one-time-code"
        inputMode="text"
        maxLength={16}
        placeholder="123456"
        className="mt-2 h-10 font-mono tracking-widest"
      />
    </div>
  );
}

/** Second sign-in step (after a correct password). */
export function LoginMfaForm() {
  const router = useRouter();
  const [state, action, pending] = useActionState<LoginMfaFormState, FormData>(
    verifyLoginMfa,
    { status: "idle", message: "" },
  );

  useEffect(() => {
    if (state.status === "error" && state.expired) {
      toast.error(state.message);
      router.replace("/login");
    }
  }, [state, router]);

  return (
    <form
      action={action}
      className={cn(
        UI_ELEVATION.authCard,
        "flex w-full flex-col gap-5 bg-card px-6 py-7 sm:px-8 sm:py-8",
      )}
    >
      <div className="space-y-1.5">
        <h1 className="flex items-center gap-2 text-lg font-semibold">
          <Smartphone className="size-5" aria-hidden />
          Two-step verification
        </h1>
        <p className="text-sm text-muted-foreground">
          Enter the 6-digit code from your authenticator app. Lost your phone?
          Use one of your recovery codes instead.
        </p>
      </div>

      {state.status === "error" && state.message ? (
        <ErrorBanner message={state.message} />
      ) : null}

      <CodeInput label="Authenticator or recovery code" />

      <Button type="submit" disabled={pending} className="h-10 w-full">
        <ShieldCheck />
        {pending ? "Checking…" : "Verify and sign in"}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        <Link href="/login" className="underline-offset-4 hover:underline">
          Start again
        </Link>
      </p>
    </form>
  );
}

function RecoveryCodesList({ codes }: { codes: string[] }) {
  return (
    <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4">
      <p className="text-sm font-semibold">Save your recovery codes now</p>
      <p className="text-xs text-muted-foreground">
        Each code works once if you lose your phone. They will not be shown
        again — print them or keep them in a password manager.
      </p>
      <ol className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ol>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(codes.join("\n"))
            .then(() => toast.success("Recovery codes copied."));
        }}
      >
        Copy codes
      </Button>
    </div>
  );
}

/** Authenticator enrolment: QR → first code → recovery codes. */
export function MfaEnrolmentPanel({ continueHref }: { continueHref: string }) {
  const [startState, startAction, starting] = useActionState<
    MfaEnrolmentStartState,
    FormData
  >(startMfaEnrolment, { status: "idle", message: "" });
  const [confirmState, confirmAction, confirming] = useActionState(
    confirmMfaEnrolment,
    idleCodeState,
  );

  if (confirmState.status === "success" && confirmState.recoveryCodes) {
    return (
      <div className="space-y-4">
        <p className="flex items-center gap-2 text-sm font-medium text-success">
          <ShieldCheck className="size-4" aria-hidden />
          Two-step verification is on. You were signed out on other devices.
        </p>
        <RecoveryCodesList codes={confirmState.recoveryCodes} />
        <Button nativeButton={false} render={<Link href={continueHref} />}>
          I saved my codes — continue
        </Button>
      </div>
    );
  }

  if (startState.status !== "ready") {
    return (
      <form action={startAction} className="space-y-3">
        {startState.status === "error" ? (
          <ErrorBanner message={startState.message} />
        ) : null}
        <p className="text-sm text-muted-foreground">
          You need an authenticator app on your phone (for example Microsoft
          Authenticator, Google Authenticator or 1Password). Text-message and
          email codes are not offered.
        </p>
        <Button type="submit" disabled={starting}>
          <Smartphone />
          {starting ? "Preparing…" : "Set up authenticator app"}
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>Open your authenticator app and add an account.</li>
        <li>Scan this QR code (or type the key below).</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URL QR */}
      <img
        src={startState.qrDataUrl}
        alt="QR code for your authenticator app"
        width={220}
        height={220}
        className="rounded-xl border border-border bg-white p-1"
      />
      <div>
        <p className="text-xs text-muted-foreground">Setup key</p>
        <p className="font-mono text-sm break-all select-all">
          {startState.manualKey}
        </p>
      </div>
      <form action={confirmAction} className="space-y-3">
        {confirmState.status === "error" ? (
          <ErrorBanner message={confirmState.message} />
        ) : null}
        <CodeInput label="Code from the app" />
        <Button type="submit" disabled={confirming}>
          <ShieldCheck />
          {confirming ? "Checking…" : "Turn on two-step verification"}
        </Button>
      </form>
    </div>
  );
}

/** Step-up check for sensitive actions; returns to `next` on success. */
export function StepUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(verifyStepUp, idleCodeState);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="next" value={next} />
      {state.status === "error" ? <ErrorBanner message={state.message} /> : null}
      <CodeInput label="Authenticator or recovery code" />
      <FieldHint>
        Verification lasts 15 minutes in this browser.
      </FieldHint>
      <Button type="submit" disabled={pending}>
        <KeyRound />
        {pending ? "Checking…" : "Verify"}
      </Button>
    </form>
  );
}

export function RegenerateRecoveryCodesForm() {
  const [state, action, pending] = useActionState(
    regenerateMfaRecoveryCodes,
    idleCodeState,
  );

  return (
    <div className="space-y-3">
      {state.status === "error" ? <ErrorBanner message={state.message} /> : null}
      {state.status === "success" && state.recoveryCodes ? (
        <RecoveryCodesList codes={state.recoveryCodes} />
      ) : (
        <form action={action}>
          <Button type="submit" variant="outline" disabled={pending}>
            <RefreshCw />
            {pending ? "Issuing…" : "Issue new recovery codes"}
          </Button>
        </form>
      )}
    </div>
  );
}
