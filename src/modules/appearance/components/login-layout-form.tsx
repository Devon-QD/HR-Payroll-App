"use client";

import { useEffect, useState } from "react";
import { LayoutTemplate } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CalmCard } from "@/src/components/record/detail";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import type { AppArea } from "@/src/lib/theme/area-colours";
import { saveLoginLayout, type LoginLayoutState } from "@/src/modules/appearance/actions/login-layout";
import type { LoginBackdrop } from "@/src/modules/appearance/lib/login-backdrop";
import { LOGIN_LAYOUT_LABELS, LOGIN_LAYOUTS, type LoginLayout } from "@/src/modules/appearance/lib/login-layout";
import { backdropWash, gradientWash, SignInBackdropArt } from "@/src/modules/auth/components/sign-in-backdrop-art";

const idle: LoginLayoutState = { status: "idle", message: "" };

type Look = {
  backdrop: LoginBackdrop;
  brandHex: string;
  brandDeepHex: string;
  areaHexes: Record<AppArea, string>;
};

/** A few bars standing in for the sign-in form. */
function MiniForm({ brandHex, compact }: { brandHex: string; compact?: boolean }) {
  return (
    <div className={cn("flex w-full flex-col", compact ? "gap-1" : "gap-1.5")}>
      <span className="h-1.5 w-8 rounded bg-muted-foreground/40" />
      <span className={cn("rounded border border-border bg-card", compact ? "h-2.5" : "h-3.5")} />
      <span className={cn("rounded border border-border bg-card", compact ? "h-2.5" : "h-3.5")} />
      <span className={cn("rounded", compact ? "h-2.5" : "h-3.5")} style={{ background: brandHex }} />
    </div>
  );
}

/**
 * A small, faithful sketch of the sign-in page in one layout, on a desktop
 * or a phone, drawn from the same backdrop pieces as the real page.
 */
export function LoginLayoutPreview({
  layout,
  look,
  device,
  className,
}: {
  layout: LoginLayout;
  look: Look;
  device: "desktop" | "phone";
  className?: string;
}) {
  const phone = device === "phone";
  const art = (illustrationClassName: string) => (
    <SignInBackdropArt
      imageVersion={look.backdrop.imageVersion}
      overlay={look.backdrop.overlay}
      tone={look.backdrop.tone}
      focus={look.backdrop.focus}
      brandHex={look.brandHex}
      brandDeepHex={look.brandDeepHex}
      areaHexes={look.areaHexes}
      illustrationClassName={illustrationClassName}
    />
  );
  const frame = cn(
    "relative isolate overflow-hidden rounded-xl border border-border bg-card",
    phone ? "aspect-[9/17]" : "aspect-[16/10]",
    className,
  );

  if (layout === "split") {
    return (
      <div className={cn(frame, "flex", phone ? "flex-col" : "flex-row")} aria-hidden>
        <div
          className={cn("relative isolate overflow-hidden", phone ? "h-[22%]" : "w-[56%]")}
          style={{ background: backdropWash(look.brandDeepHex) }}
        >
          {phone && !look.backdrop.imageVersion
            ? null
            : art("absolute inset-x-[8%] top-[22%] bottom-[6%] -z-10 h-auto w-[84%]")}
          <p className={cn("font-semibold text-white", phone ? "absolute bottom-1 left-1.5 text-[8px]" : "p-2.5 text-xs")}>
            Welcome back
          </p>
        </div>
        <div className={cn("flex flex-1 flex-col justify-center bg-card", phone ? "p-2" : "p-3")}>
          <MiniForm brandHex={look.brandHex} compact={phone} />
        </div>
      </div>
    );
  }

  const card = (
    <div
      className={cn(
        "rounded-md border border-border/80 bg-card shadow-[0_8px_20px_-6px_rgba(11,18,32,0.5)]",
        phone ? "w-[84%] p-2" : "w-[42%] p-2.5",
      )}
    >
      <MiniForm brandHex={look.brandHex} compact={phone} />
    </div>
  );

  if (layout === "backdrop") {
    return (
      <div className={frame} style={{ background: backdropWash(look.brandDeepHex) }} aria-hidden>
        {art("absolute inset-0 -z-10 m-auto h-full w-full p-[5%] opacity-70")}
        <div className="absolute inset-x-0 top-0 -z-10 h-1/3 bg-gradient-to-b from-black/45 to-transparent" />
        <p className={cn("absolute font-semibold text-white", phone ? "top-1.5 left-1.5 text-[8px]" : "top-2 left-2.5 text-[10px]")}>
          Welcome back
        </p>
        <div className="flex h-full items-center justify-center pt-[6%]">{card}</div>
      </div>
    );
  }

  return (
    <div className={frame} aria-hidden>
      <div className="absolute inset-0 -z-10" style={{ background: gradientWash(look.brandHex, look.areaHexes) }} />
      <div className="flex h-full flex-col items-center justify-center gap-1.5">
        <p className={cn("font-semibold text-heading", phone ? "text-[8px]" : "text-[10px]")}>Welcome back</p>
        {card}
      </div>
    </div>
  );
}

/** Settings → Appearance → Sign-in layout: pick one of three, preview it, save. */
export function LoginLayoutForm({ layout, look, canEdit }: { layout: LoginLayout; look: Look; canEdit: boolean }) {
  const [state, onSubmit, pending] = useKeepValuesFormAction(saveLoginLayout, idle);
  const [choice, setChoice] = useState<LoginLayout>(layout);
  // What is saved: the action's answer, else the page's (revalidated) value.
  const saved = state.status === "success" && state.layout ? state.layout : layout;

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  const dirty = choice !== saved;

  return (
    <CalmCard icon={LayoutTemplate} title="Sign-in layout">
      <form onSubmit={onSubmit} className="space-y-5" data-testid="login-layout-form">
        <fieldset disabled={!canEdit || pending} className="min-w-0">
          <legend className="mb-3 text-sm text-muted-foreground">
            How the sign-in, password reset and two-step pages look. The forgotten-password and set-password pages
            follow the same layout.
          </legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {LOGIN_LAYOUTS.map((option) => {
              const label = LOGIN_LAYOUT_LABELS[option];
              const selected = choice === option;
              return (
                <label
                  key={option}
                  className={cn(
                    "group flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-2.5 transition-[border-color,box-shadow] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--focus-ring)]",
                    selected ? "border-primary ring-1 ring-primary" : "border-border hover:border-border-strong",
                  )}
                  data-testid={`login-layout-option-${option}`}
                >
                  <LoginLayoutPreview layout={option} look={look} device="desktop" />
                  <span className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="layout"
                      value={option}
                      checked={selected}
                      onChange={() => setChoice(option)}
                      className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                      aria-describedby={`login-layout-hint-${option}`}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">
                        {label.name}
                        {saved === option ? <span className="ml-1.5 text-xs font-normal text-muted-foreground">(in use)</span> : null}
                      </span>
                      <span id={`login-layout-hint-${option}`} className="block text-xs text-muted-foreground">
                        {label.hint}
                      </span>
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Larger live preview of the choice, desktop and phone, before saving. */}
        <div className="space-y-2" data-testid="login-layout-preview" data-layout={choice}>
          <p className="text-xs font-medium text-muted-foreground">
            Preview: {LOGIN_LAYOUT_LABELS[choice].name}
            {dirty ? " (not saved yet)" : ""}
          </p>
          <div className="flex items-end gap-4">
            <LoginLayoutPreview layout={choice} look={look} device="desktop" className="w-full max-w-md" />
            <LoginLayoutPreview layout={choice} look={look} device="phone" className="w-24 shrink-0" />
          </div>
        </div>

        {canEdit ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="sm" disabled={pending || !dirty}>
              {pending ? "Saving…" : "Save layout"}
            </Button>
            {dirty ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setChoice(saved)} disabled={pending}>
                Undo
              </Button>
            ) : null}
            <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
              {state.status === "error" ? state.message : ""}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only administrators can change the sign-in layout.</p>
        )}
      </form>
    </CalmCard>
  );
}
