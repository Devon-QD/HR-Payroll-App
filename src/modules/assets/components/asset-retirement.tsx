import { Archive } from "lucide-react";

import { formatDisplayDate } from "@/src/lib/format";
import { MoneyAmount } from "@/src/components/money-amount";
import type { Disposal } from "@/src/modules/assets/data/get-disposals";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ageText, daysInUse, DISPOSAL_OUTCOME_LABELS, DISPOSAL_REASON_LABELS } from "@/src/modules/assets/lib/asset-lifetime";

/** On a retired, lost or stolen asset: since when, why, what happened to it and how long it was used. */
export function AssetRetirement({ asset, disposal, showsMoney }: { asset: { receivedDate: Date | string | null; purchaseDate: Date | string | null }; disposal: Disposal; showsMoney: boolean }) {
  const start = asset.receivedDate ?? asset.purchaseDate;
  const used = daysInUse(start ? new Date(start).toISOString().slice(0, 10) : null, disposal.on);
  const gone = disposal.status !== "RETIRED";
  const why = [disposal.reason && !gone ? DISPOSAL_REASON_LABELS[disposal.reason] : null, disposal.outcome ? DISPOSAL_OUTCOME_LABELS[disposal.outcome] : null].filter(Boolean);
  return (
    <section className="flex gap-3 rounded-xl border border-border/70 bg-card p-4 text-sm" data-testid="asset-retirement">
      <Archive className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 space-y-0.5">
        <h2 className="font-semibold">
          {gone ? labelAssetEnum(disposal.status) : "No longer used"}
          {disposal.on ? ` since ${formatDisplayDate(disposal.on)}` : null}
        </h2>
        {why.length > 0 || (showsMoney && disposal.proceeds) ? (
          <p>
            {why.join(" · ")}
            {showsMoney && disposal.proceeds ? (
              <>
                {" for "}
                <MoneyAmount value={disposal.proceeds} currency={disposal.currency ?? "TTD"} size="sm" />
              </>
            ) : null}
          </p>
        ) : null}
        {used !== null ? <p className="text-muted-foreground">Used for {ageText(used)}.</p> : null}
        {disposal.note ? <p className="break-words text-muted-foreground">{disposal.note}</p> : null}
      </div>
    </section>
  );
}
