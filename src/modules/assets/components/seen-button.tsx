"use client";

import { useActionState } from "react";
import { Eye } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { markAssetSeen, type SightingState } from "@/src/modules/assets/actions/asset-sightings";
import { SEEN_HOW_LABELS, type LastSeen } from "@/src/modules/assets/lib/asset-seen";

/** "Last seen 3 Dec 2026 · moved", and one press to say it was seen today. */
export function LastSeenLine({ assetId, lastSeen, canMark }: { assetId: string; lastSeen: LastSeen | null; canMark: boolean }) {
  const [, action, pending] = useActionState(async (previous: SightingState, formData: FormData) => {
    const result = await markAssetSeen(previous, formData);
    if (result.status === "error") toast.error(result.message);
    else if (result.message) toast.success(result.message);
    return result;
  }, { status: "idle", message: "" } satisfies SightingState as SightingState);
  return (
    <div className="mt-3 border-t border-border/60 pt-3" data-testid="last-seen">
      <p className="text-xs text-muted-foreground">
        {lastSeen ? `Last seen ${formatDisplayDate(lastSeen.at)} · ${SEEN_HOW_LABELS[lastSeen.how]}` : "Not seen since it was added"}
      </p>
      {canMark ? (
        <form action={action}>
          <input type="hidden" name="assetId" value={assetId} />
          <Button type="submit" variant="outline" size="sm" className="mt-2 w-full sm:w-auto" disabled={pending}>
            <Eye />
            {pending ? "Saving…" : "I have seen it"}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
