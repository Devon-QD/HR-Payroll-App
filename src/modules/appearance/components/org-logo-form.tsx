"use client";

import { ImageUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { useToastAction } from "@/src/lib/use-toast-action";
import { type OrgLogoState, removeOrgLogo, uploadOrgLogo } from "@/src/modules/appearance/actions/org-logo";

const idle: OrgLogoState = { status: "idle", message: "" };

export function OrgLogoForm({ logoVersion, canEdit }: { logoVersion: number | null; canEdit: boolean }) {
  const [upload, uploading] = useToastAction(uploadOrgLogo, idle);
  const [remove, removing] = useToastAction(removeOrgLogo, idle);
  return (
    <CalmCard icon={ImageUp} title="Logo">
      <div className="flex flex-wrap items-center gap-4" data-testid="org-logo-form">
        <div className="flex size-16 items-center justify-center rounded-xl border bg-white p-1">
          {logoVersion ? (
            // eslint-disable-next-line @next/next/no-img-element -- small versioned logo from settings
            <img src={`/brand-logo?v=${logoVersion}`} alt="Current logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">No logo</span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm text-muted-foreground">
            Shown at the top of the sidebar and on the sign-in page. PNG, JPEG or WebP, square works best, up to 200 KB.
          </p>
          {canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <form action={upload} className="flex flex-wrap items-center gap-2">
                <Input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className="max-w-64" aria-label="Logo file" required />
                <Button type="submit" size="sm" disabled={uploading}>
                  {uploading ? "Saving…" : logoVersion ? "Replace logo" : "Upload logo"}
                </Button>
              </form>
              {logoVersion ? (
                <form action={remove}>
                  <Button type="submit" size="sm" variant="ghost" disabled={removing}>
                    Remove
                  </Button>
                </form>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </CalmCard>
  );
}
