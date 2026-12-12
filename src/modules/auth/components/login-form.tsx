"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { login, type LoginFormState } from "@/src/modules/auth/actions/login";
import { cn } from "@/lib/utils";

const initialState: LoginFormState = {
  status: "idle",
  message: "",
};

const fieldClassName =
  "h-10 min-h-10 bg-card text-foreground md:h-10 md:text-base";

export function LoginForm({
  shortName: _shortName,
  organizationName: _organizationName,
  plain = false,
}: {
  shortName: string;
  organizationName: string;
  /** No card (the split sign-in page already gives the form its own panel). */
  plain?: boolean;
}) {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";
  const [state, action, pending] = useActionState(login, initialState);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const preservedEmail = state.status === "error" ? (state.email ?? "") : undefined;
  const emailInvalid = state.status === "error" && state.field === "email";
  const passwordInvalid = state.status === "error" && state.field === "password";

  return (
    <form
      action={action}
      className="flex w-full flex-col gap-6 text-foreground"
    >
      <input type="hidden" name="next" value={nextPath} />

      <div
        className={cn(
          plain ? "flex flex-col gap-5 bg-card text-foreground" : UI_ELEVATION.authCard,
          !plain && "flex flex-col gap-5 bg-card px-6 py-7 text-foreground sm:px-8 sm:py-8",
        )}
      >
        {state.status === "error" && state.message ? (
          <div
            id="sign-in-error"
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-center text-sm font-medium text-destructive"
          >
            {state.message}
          </div>
        ) : null}

        <div className="space-y-4">
          <div>
            <FieldLabel htmlFor="email" className="text-foreground">
              Email or user name
            </FieldLabel>
            <Input
              id="email"
              name="email"
              type="text"
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="username"
              autoFocus
              required
              placeholder="Work email"
              className={cn("mt-2", fieldClassName)}
              defaultValue={preservedEmail}
              aria-invalid={emailInvalid || undefined}
              aria-describedby={emailInvalid ? "sign-in-error" : undefined}
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-3">
              <FieldLabel htmlFor="password" className="text-foreground">
                Password
              </FieldLabel>
              <Link
                href="/login/forgot"
                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative mt-2">
              <Input
                id="password"
                name="password"
                type={passwordVisible ? "text" : "password"}
                autoComplete="current-password"
                required
                placeholder="Password"
                className={cn(fieldClassName, "pr-10")}
                aria-invalid={passwordInvalid || undefined}
                aria-describedby={
                  [passwordInvalid ? "sign-in-error" : null, capsLock ? "password-caps" : null]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onKeyDown={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                onBlur={() => setCapsLock(false)}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex min-h-10 w-10 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                aria-label={passwordVisible ? "Hide password" : "Show password"}
                onClick={() => setPasswordVisible((visible) => !visible)}
              >
                {passwordVisible ? (
                  <EyeOff className="size-4" aria-hidden />
                ) : (
                  <Eye className="size-4" aria-hidden />
                )}
              </button>
            </div>
            {capsLock ? (
              <p id="password-caps" className="mt-1.5 text-xs text-muted-foreground">
                Caps Lock is on
              </p>
            ) : null}
          </div>
        </div>

        <Button
          type="submit"
          disabled={pending}
          className="h-10 min-h-10 w-full"
        >
          <LogIn />
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </div>
    </form>
  );
}
