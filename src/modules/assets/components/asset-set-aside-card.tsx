"use client";


import { UserRoundPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { setAsideAsset, stopSettingAside, type SetAsideState } from "@/src/modules/assets/actions/set-aside";
import type { AssetSetAside, StarterOption } from "@/src/modules/assets/data/get-set-aside";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: SetAsideState = { status: "idle", message: "" };

/** Toast from the result itself: the form is gone once it succeeds. */
function withToast(action: (prev: SetAsideState, formData: FormData) => Promise<SetAsideState>) {
  return async (prev: SetAsideState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.status === "success") toast.success(result.message);
    else if (result.status === "error") toast.error(result.message);
    return result;
  };
}

const setWithToast = withToast(setAsideAsset);
const stopWithToast = withToast(stopSettingAside);

/**
 * On an asset's page: keep it for someone joining, or show who it is kept
 * for. Only they can be given it until it is assigned or stopped.
 */
export function AssetSetAsideCard({ assetId, keptFor, starters, available, canAssign }: { assetId: string; keptFor: AssetSetAside; starters: StarterOption[]; available: boolean; canAssign: boolean }) {
  const [, setAction, setting] = useKeepValuesFormAction(setWithToast, idle, { resetOnSuccess: true });
  const [, stopAction, stopping] = useKeepValuesFormAction(stopWithToast, idle, { resetOnSuccess: true });
  if (!keptFor && (!canAssign || !available || starters.length === 0)) return null;

  return (
    <CalmCard icon={UserRoundPlus} title="Set aside for a starter" headingLevel={3}>
      {keptFor ? (
        <div className="space-y-2 text-sm" data-testid="asset-set-aside">
          <p>
            Kept for{" "}
            <Link href={`/people/employees/${keptFor.employeeId}/lifecycle`} className="font-medium underline-offset-2 hover:underline">
              {keptFor.name}
            </Link>
            .
          </p>
          <p className="text-xs text-muted-foreground">
            {[keptFor.at ? `Since ${formatDisplayDate(keptFor.at.toISOString().slice(0, 10))}` : null, keptFor.by ? `by ${keptFor.by}` : null].filter(Boolean).join(" ")}
            {keptFor.at || keptFor.by ? ". " : ""}Only they can be given it; assigning it to them ends this.
          </p>
          {canAssign ? (
            <form onSubmit={stopAction}>
              <input type="hidden" name="assetId" value={assetId} />
              <Button type="submit" variant="outline" size="sm" disabled={stopping}>
                {stopping ? "Working…" : "Stop setting aside"}
              </Button>
            </form>
          ) : null}
        </div>
      ) : (
        <form onSubmit={setAction} className="space-y-2" data-testid="asset-set-aside-form">
          <input type="hidden" name="assetId" value={assetId} />
          <label htmlFor="set-aside-for" className="text-xs text-muted-foreground">
            Keep it for someone joining, so nobody else is given it first.
          </label>
          <select id="set-aside-for" name="employeeId" defaultValue="" required className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="" disabled>
              Choose who it is for…
            </option>
            {starters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.startsOn ? `, starts ${formatDisplayDate(s.startsOn)}` : ""}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" disabled={setting}>
            {setting ? "Working…" : "Set aside"}
          </Button>
        </form>
      )}
    </CalmCard>
  );
}
