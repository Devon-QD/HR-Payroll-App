"use client";

import { useOptimistic, useState, useTransition } from "react";
import { ImageIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import {
  removeLoginBackdrop,
  saveHomeImageFocus,
  saveHomeImageShown,
  uploadLoginBackdrop,
  type LoginBackdropState,
} from "@/src/modules/appearance/actions/login-backdrop";
import { backdropPosition, type BackdropFocus, type HomeHeaderImage } from "@/src/modules/appearance/lib/login-backdrop";

const idle: LoginBackdropState = { status: "idle", message: "" };

/** Saves as soon as it is changed. */
function ShowSwitch({ on, hasImage, disabled }: { on: boolean; hasImage: boolean; disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);
  const change = (next: boolean) => {
    const formData = new FormData();
    formData.set("show", next ? "on" : "off");
    startTransition(async () => {
      setShown(next);
      const result = await saveHomeImageShown(idle, formData);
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
        aria-describedby="home-image-hint"
        data-testid="backdrop-place-home"
      />
      <span className="min-w-0">
        <span className="block font-medium text-heading">Image in the Home header</span>
        <span id="home-image-hint" className="block text-xs text-muted-foreground">
          {hasImage
            ? "Off shows your plain organisation colour behind the greeting. Your image is kept."
            : "Uses your own image. Nothing shows until you upload one below."}
        </span>
      </span>
    </label>
  );
}

/** Settings → Branding & sign-in page → the organisation's own photo behind the greeting on Home. */
export function HomeHeaderImageForm({ image, canEdit }: { image: HomeHeaderImage; canEdit: boolean }) {
  const [upload, uploading] = useToastFormAction(uploadLoginBackdrop, idle, undefined, { resetOnSuccess: true });
  const [remove, removing] = useToastFormAction(removeLoginBackdrop, idle);
  const [saveFocus, saving] = useToastFormAction(saveHomeImageFocus, idle);
  const [focus, setFocus] = useState<BackdropFocus>(image.focus);
  const hasImage = image.imageVersion !== null;

  return (
    <CalmCard icon={ImageIcon} title="Home header image">
      <div className="space-y-4" data-testid="home-image-form">
        <ShowSwitch on={image.show} hasImage={hasImage} disabled={!canEdit} />
        {hasImage ? (
          <div
            className="h-28 max-w-2xl rounded-xl border border-border bg-cover"
            style={{ backgroundImage: `url(/login-backdrop?v=${image.imageVersion})`, backgroundPosition: backdropPosition(focus) }}
            role="img"
            aria-label="Your uploaded image"
          />
        ) : null}
        {canEdit ? (
          <>
            <p className="text-sm text-muted-foreground">JPEG, PNG or WebP, landscape, at least 1600 px wide, up to 2 MB.</p>
            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={upload} className="flex flex-wrap items-center gap-2">
                <Input type="file" name="backdrop" accept="image/jpeg,image/png,image/webp" className="max-w-64" aria-label="Home header image" required />
                <Button type="submit" size="sm" disabled={uploading}>
                  {uploading ? "Saving…" : hasImage ? "Replace image" : "Upload image"}
                </Button>
              </form>
              {hasImage ? (
                <form onSubmit={remove}>
                  <Button type="submit" size="sm" variant="outline" disabled={removing}>
                    {removing ? "Removing…" : "Remove image"}
                  </Button>
                </form>
              ) : null}
            </div>
            {hasImage ? (
              <form onSubmit={saveFocus} className="flex flex-wrap items-end gap-3">
                <label className="text-xs text-muted-foreground">
                  Keep in view
                  <select
                    name="focus"
                    className="mt-1 block h-9 rounded-lg border border-input bg-card px-2.5 text-sm"
                    value={focus}
                    onChange={(event) => setFocus(event.target.value as BackdropFocus)}
                  >
                    <option value="left">Left</option>
                    <option value="center">Centre</option>
                    <option value="right">Right</option>
                  </select>
                </label>
                <Button type="submit" size="sm" disabled={saving || focus === image.focus}>
                  {saving ? "Saving…" : "Save"}
                </Button>
              </form>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Only administrators can change the Home header image.</p>
        )}
      </div>
    </CalmCard>
  );
}
