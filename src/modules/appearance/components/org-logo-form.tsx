"use client";

import { useState } from "react";
import { ImageUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { useToastAction } from "@/src/lib/use-toast-action";
import { type OrgLogoState, removeOrgLogo, setOrgLogoTile, uploadOrgLogo } from "@/src/modules/appearance/actions/org-logo";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: OrgLogoState = { status: "idle", message: "" };

/** Checkerboard so a transparent logo's see-through parts are visible. */
const CHECKERBOARD = {
  backgroundColor: "#fff",
  backgroundImage:
    "linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0",
} as const;

function SidebarSample({ src, tile, dark }: { src: string; tile: boolean; dark: boolean }) {
  return (
    <div
      className="flex h-12 items-center gap-2 rounded-lg border px-3"
      style={{ background: dark ? "#1f2430" : "var(--sidebar, #f4f5f7)" }}
      data-testid={dark ? "logo-sample-dark" : "logo-sample-light"}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings */}
      <img
        src={src}
        alt=""
        className={tile ? "size-8 rounded-md bg-white object-contain p-0.5" : "h-8 w-auto max-w-24 object-contain"}
      />
      <span className="text-xs font-semibold" style={{ color: dark ? "#f3f4f6" : "#1f2937" }}>
        {dark ? "Dark sidebar" : "Light sidebar"}
      </span>
    </div>
  );
}

export function OrgLogoForm({ logoVersion, logoOnTile, canEdit }: { logoVersion: number | null; logoOnTile: boolean; canEdit: boolean }) {
  const [upload, uploading] = useToastAction(uploadOrgLogo, idle);
  const [remove, removing] = useToastAction(removeOrgLogo, idle);
  const [saveTile, savingTile] = useToastAction(setOrgLogoTile, idle);
  const [tile, setTile] = useState(logoOnTile);
  const src = logoVersion ? `/brand-logo?v=${logoVersion}` : null;
  return (
    <CalmCard icon={ImageUp} title="Logo">
      <div className="flex flex-col gap-4" data-testid="org-logo-form">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-16 items-center justify-center rounded-xl border p-1" style={CHECKERBOARD} title="The checks show see-through parts">
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings
              <img src={src} alt="Current logo" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-xs text-muted-foreground">No logo</span>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm text-muted-foreground">
              Shown at the top of the sidebar and on the sign-in page. PNG, JPEG or WebP up to 200 KB. A <strong>PNG with a transparent background</strong> looks cleanest: it sits straight on the page with no box around it.
            </p>
            {canEdit ? (
              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={submitKeepingValues(upload)} className="flex flex-wrap items-center gap-2">
                  <Input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className="max-w-64" aria-label="Logo file" required />
                  <Button type="submit" size="sm" disabled={uploading}>
                    {uploading ? "Saving…" : logoVersion ? "Replace logo" : "Upload logo"}
                  </Button>
                </form>
                {logoVersion ? (
                  <form onSubmit={submitKeepingValues(remove)}>
                    <Button type="submit" size="sm" variant="ghost" disabled={removing}>
                      Remove
                    </Button>
                  </form>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        {src ? (
          <div className="space-y-3 border-t border-border pt-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <SidebarSample src={src} tile={tile} dark={false} />
              <SidebarSample src={src} tile={tile} dark />
            </div>
            {canEdit ? (
              <form onSubmit={submitKeepingValues(saveTile)} className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="tile"
                    checked={tile}
                    onChange={(e) => setTile(e.target.checked)}
                    className="mt-0.5 size-4"
                    data-testid="logo-tile-toggle"
                  />
                  <span>
                    <span className="font-medium text-heading">Show the logo on a white tile</span>
                    <span className="block text-xs text-muted-foreground">Only for logos with dark lettering that disappears on the dark sidebar. Leave off for a transparent PNG.</span>
                  </span>
                </label>
                <Button type="submit" size="sm" variant="outline" disabled={savingTile || tile === logoOnTile}>
                  {savingTile ? "Saving…" : "Save"}
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>
    </CalmCard>
  );
}
