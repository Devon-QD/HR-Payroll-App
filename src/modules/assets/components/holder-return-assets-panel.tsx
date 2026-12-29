"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  returnEmployeeAsset,
  type ReturnEmployeeAssetState,
} from "@/src/modules/assets/actions/manage-asset";
import type { EmployeeAssignedAsset } from "@/src/modules/assets/lib/employee-assigned-asset";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { todayIsoDate } from "@/src/lib/today";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: ReturnEmployeeAssetState = { status: "idle", message: "" };

function ReturnRow({ asset, employeeId }: { asset: EmployeeAssignedAsset; employeeId: string }) {
  const router = useRouter();
  const [state, formAction, pending] = useKeepValuesFormAction(returnEmployeeAsset, idle, { resetOnSuccess: true });

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message || "Asset returned.");
      router.refresh();
    } else if (state.status === "error" && state.message) {
      toast.error(state.message);
    }
  }, [state, router]);

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{asset.tag}</p>
        <p className="truncate text-xs text-muted-foreground">
          {asset.name} · {labelAssetEnum(asset.condition)}
        </p>
      </div>
      <form onSubmit={formAction}>
        <input type="hidden" name="assetId" value={asset.id} />
        <input type="hidden" name="employeeId" value={employeeId} />
        <input type="hidden" name="returnedAt" value={todayIsoDate()} />
        <input type="hidden" name="nextStatus" value="AVAILABLE" />
        <input type="hidden" name="conditionAtReturn" value={asset.condition} />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={pending}
          aria-label={`Take back ${asset.tag}`}
        >
          {pending ? "Saving…" : "Take back"}
        </Button>
      </form>
    </li>
  );
}

/**
 * Quick return of everything a person holds (today, back to the pool, same
 * condition). For a different date, condition or status, open the asset.
 */
export function HolderReturnAssetsPanel({
  employeeId,
  assets,
}: {
  employeeId: string;
  assets: EmployeeAssignedAsset[];
}) {
  if (assets.length === 0) {
    return null;
  }
  return (
    <ul className="rounded-md border border-border/70 px-3" data-testid="holder-return-assets">
      {assets.map((asset) => (
        <ReturnRow key={asset.id} asset={asset} employeeId={employeeId} />
      ))}
    </ul>
  );
}
