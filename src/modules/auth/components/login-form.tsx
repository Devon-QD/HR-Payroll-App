"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { toast } from "sonner";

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
  "h-10 min-h-10 bg-white text-neutral-950 md:h-10 md:text-base";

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
  const preservedEmail = state.status === "error" ? (state.email ?? "") : undefined;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form
      action={action}
      className="flex w-full flex-col gap-6 text-neutral-950"
    >
      <input type="hidden" name="next" value={nextPath} />

      <div
        className={cn(
          plain ? "flex flex-col gap-5 bg-card text-foreground" : UI_ELEVATION.authCard,
          !plain && "flex flex-col gap-5 bg-white px-6 py-7 text-neutral-950 sm:px-8 sm:py-8",
        )}
      >
        {/* The split sign-in page shows its own visible heading. */}
        {plain ? null : <h1 className="sr-only">Sign in</h1>}
        {state.status === "error" && state.message ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-center text-sm font-medium text-destructive"
          >
            {state.message}
          </div>
        ) : null}

        <div className="space-y-4">
          <div>
            <FieldLabel htmlFor="email" className="text-neutral-950">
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
              placeholder="name@organization.org"
              className={cn("mt-2", fieldClassName)}
              defaultValue={preservedEmail}
              aria-invalid={state.status === "error" || undefined}
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-3">
              <FieldLabel htmlFor="password" className="text-neutral-950">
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
                placeholder="Enter your password"
                className={cn(fieldClassName, "pr-10")}
                aria-invalid={state.status === "error" || undefined}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex min-h-10 w-10 items-center justify-center text-neutral-600 hover:text-neutral-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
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
