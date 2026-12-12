"use client";

import { useOptimistic, useState, useTransition } from "react";
import { LogIn } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import type { AppArea } from "@/src/lib/theme/area-colours";
import {
  removeLoginBackdrop,
  saveLoginBackdropPlace,
  saveLoginBackdropStyle,
  uploadLoginBackdrop,
  type LoginBackdropState,
} from "@/src/modules/appearance/actions/login-backdrop";
import {
  backdropOverlayOpacity,
  backdropPosition,
  type BackdropFocus,
  type BackdropOverlay,
  type BackdropTone,
  type LoginBackdrop,
} from "@/src/modules/appearance/lib/login-backdrop";
import { LoginIllustration } from "@/src/modules/auth/components/login-illustration";

const idle: LoginBackdropState = { status: "idle", message: "" };
const SELECT = "h-9 rounded-lg border border-input bg-card px-2.5 text-sm";

/** One on/off switch that saves as soon as it is changed. */
function PlaceSwitch({
  place,
  on,
  label,
  hint,
  disabled,
}: {
  place: "signIn" | "home";
  on: boolean;
  label: string;
  hint: string;
  disabled: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);
  const change = (next: boolean) => {
    const formData = new FormData();
    formData.set("place", place);
    formData.set("show", next ? "on" : "off");
    startTransition(async () => {
      setShown(next);
      const result = await saveLoginBackdropPlace(idle, formData);
      if (result.status === "success") toast.success(result.message);
      else toast.error(result.message);
    });
  };
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-tint has-[:disabled]:cursor-default">
      <input
        type="checkbox"
        role="switch"
        checked={shown}
        onChange={(event) => change(event.target.checked)}
        disabled={disabled || pending}
        className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
        aria-describedby={`backdrop-place-hint-${place}`}
        data-testid={`backdrop-place-${place}`}
      />
      <span className="min-w-0">
        <span className="block font-medium text-heading">{label}</span>
        <span id={`backdrop-place-hint-${place}`} className="block text-xs text-muted-foreground">
          {hint}
        </span>
      </span>
    </label>
  );
}

/** Settings → Appearance → Sign-in background: where it shows, illustration or the organisation's own photo. */
export function LoginBackdropForm({
  backdrop,
  brandHex,
  brandDeepHex,
  areaHexes,
  canEdit,
}: {
  backdrop: LoginBackdrop;
  brandHex: string;
  brandDeepHex: string;
  areaHexes: Record<AppArea, string>;
  canEdit: boolean;
}) {
  const [upload, uploading] = useToastFormAction(uploadLoginBackdrop, idle, undefined, { resetOnSuccess: true });
  const [remove, removing] = useToastFormAction(removeLoginBackdrop, idle);
  const [saveStyle, saving] = useToastFormAction(saveLoginBackdropStyle, idle);
  const [overlay, setOverlay] = useState<BackdropOverlay>(backdrop.overlay);
  const [tone, setTone] = useState<BackdropTone>(backdrop.tone);
  const [focus, setFocus] = useState<BackdropFocus>(backdrop.focus);
  const hasImage = backdrop.imageVersion !== null;
  const dirty = overlay !== backdrop.overlay || tone !== backdrop.tone || focus !== backdrop.focus;

  return (
    <CalmCard icon={LogIn} title="Sign-in background and Home header">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]" data-testid="login-backdrop-form">
        {/* Live preview of the sign-in page */}
        <div className="overflow-hidden rounded-xl border border-border" aria-label="Preview of the sign-in page">
          <div className="flex aspect-[16/10]">
            <div
              className="relative isolate w-[56%] overflow-hidden"
              style={{ background: `linear-gradient(150deg, ${brandDeepHex}, #0b1220)` }}
            >
              {!backdrop.showOnSignIn ? null : hasImage ? (
                <div
                  className="absolute inset-0 -z-10 bg-cover"
                  style={{ backgroundImage: `url(/login-backdrop?v=${backdrop.imageVersion})`, backgroundPosition: backdropPosition(focus) }}
                />
              ) : (
                <LoginIllustration brand={brandHex} areas={areaHexes} className="absolute inset-0 -z-10 h-full w-full" />
              )}
              {backdrop.showOnSignIn && hasImage && overlay !== "none" ? (
                <div
                  className="absolute inset-0 -z-10"
                  style={{ background: tone === "dark" ? "#0b1220" : brandDeepHex, opacity: backdropOverlayOpacity(overlay) }}
                />
              ) : null}
              <p className="p-2.5 text-xs font-semibold text-white">Welcome back</p>
            </div>
            <div className="flex flex-1 flex-col justify-center gap-1.5 bg-white p-3">
              <span className="h-2 w-10 rounded bg-muted" />
              <span className="h-4 rounded border border-border" />
              <span className="h-4 rounded border border-border" />
              <span className="h-4 rounded" style={{ background: brandHex }} />
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <PlaceSwitch
              place="signIn"
              on={backdrop.showOnSignIn}
              label="Background on the sign-in page"
              hint="Off shows your plain organisation colour. The Minimal layout never has a background."
              disabled={!canEdit}
            />
            <PlaceSwitch
              place="home"
              on={backdrop.showOnHome}
              label="Image in the Home header"
              hint={
                hasImage
                  ? "Off shows your plain organisation colour behind the greeting."
                  : "Uses your own image. Nothing shows until you upload one below."
              }
              disabled={!canEdit}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {!backdrop.showOnSignIn
              ? `The sign-in page shows no background. ${hasImage ? "Your image is kept." : "You can still upload an image."}`
              : hasImage
                ? "Your own image is shown on the sign-in page."
                : "The sign-in page shows an illustration in your organisation's colours. You can use your own photo instead."}{" "}
            JPEG, PNG or WebP, landscape, at least 1600 px wide, up to 2 MB.
          </p>
          {canEdit ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={upload} className="flex flex-wrap items-center gap-2">
                  <Input
                    type="file"
                    name="backdrop"
                    accept="image/jpeg,image/png,image/webp"
                    className="max-w-64"
                    aria-label="Sign-in background image"
                    required
                  />
                  <Button type="submit" size="sm" disabled={uploading}>
                    {uploading ? "Saving…" : hasImage ? "Replace image" : "Use my image"}
                  </Button>
                </form>
                {hasImage ? (
                  <form onSubmit={remove}>
                    <Button type="submit" size="sm" variant="outline" disabled={removing}>
                      {removing ? "Removing…" : "Use the illustration"}
                    </Button>
                  </form>
                ) : null}
              </div>

              {hasImage ? (
                <form onSubmit={saveStyle} className="flex flex-wrap items-end gap-3">
                  <label className="text-xs text-muted-foreground">
                    Overlay
                    <select name="overlay" className={`${SELECT} mt-1 block`} value={overlay} onChange={(e) => setOverlay(e.target.value as BackdropOverlay)}>
                      <option value="none">None</option>
                      <option value="light">Light</option>
                      <option value="strong">Strong</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted-foreground">
                    Overlay colour
                    <select name="tone" className={`${SELECT} mt-1 block`} value={tone} onChange={(e) => setTone(e.target.value as BackdropTone)}>
                      <option value="brand">Organisation colour</option>
                      <option value="dark">Dark grey</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted-foreground">
                    Keep in view
                    <select name="focus" className={`${SELECT} mt-1 block`} value={focus} onChange={(e) => setFocus(e.target.value as BackdropFocus)}>
                      <option value="left">Left</option>
                      <option value="center">Centre</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                  <Button type="submit" size="sm" disabled={saving || !dirty}>
                    {saving ? "Saving…" : "Save"}
                  </Button>
                </form>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Only administrators can change the sign-in background.</p>
          )}
        </div>
      </div>
    </CalmCard>
  );
}
