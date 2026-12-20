import { Copy, CopyPlus, Layers, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { MoneyAmount } from "@/src/components/money-amount";
import { WidenFitButton } from "@/src/modules/assets/components/widen-fit-button";
import type { SameModelView } from "@/src/modules/assets/data/get-same-model";
import { modelStockLine } from "@/src/modules/assets/lib/model-stock";

/**
 * On an asset's page: every machine of the same model, where each one is and
 * the stock issued to it (heaviest first), plus "Add another of this model"
 * and "Add several of this model" (Bulk receive, details filled in).
 */
export function SameModelCard({
  assetId,
  view,
  canAdd,
  canManageFits,
  canDeploy = false,
  currency,
}: {
  assetId: string;
  view: SameModelView;
  canAdd: boolean;
  canManageFits: boolean;
  /** Assign access: offers Deploy when some are on the shelf. */
  canDeploy?: boolean;
  currency: string;
}) {
  if (!view) return null;
  const others = view.rows.filter((r) => !r.isThis).length;
  if (others === 0 && !canAdd) return null;
  const addButton = canAdd ? (
    <span className="flex flex-wrap gap-2">
      <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/assets/new?like=${assetId}`} />} data-testid="add-same-model">
        <Copy aria-hidden />
        Add another of this model
      </Button>
      <Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/assets/receive?like=${assetId}`} />} data-testid="add-several-same-model">
        <CopyPlus aria-hidden />
        Add several of this model
      </Button>
    </span>
  ) : null;
  return (
    <CalmCard
      icon={Layers}
      title="Same model"
      headingLevel={3}
      meta={others > 0 ? <span className="text-xs text-muted-foreground">{others + 1} in all</span> : undefined}
    >
      <div className="space-y-3 text-sm" data-testid="same-model">
        {others > 0 ? (
          <div className="space-y-1.5 rounded-lg bg-muted/50 px-3 py-2.5" data-testid="model-stock">
            <p className="font-medium tabular-nums">{modelStockLine(view.counts)}</p>
            {view.counts.storePlaces.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                In store: {view.counts.storePlaces.map((p) => `${p.place} ${p.count}`).join(" · ")}
              </p>
            ) : null}
            {canDeploy && view.counts.inStore > 0 ? (
              <Button nativeButton={false} size="sm" render={<Link href={`/assets/deploy?like=${assetId}`} />} data-testid="deploy-model">
                <Send aria-hidden />
                Deploy from store
              </Button>
            ) : null}
          </div>
        ) : null}
        {others === 0 ? (
          <p className="text-muted-foreground">
            This is the only <span className="font-medium text-foreground">{view.label}</span>. When you buy another, add it from here: the model&apos;s details are filled in and you add its serial number.
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {view.rows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2" data-testid="same-model-row">
                <div className="min-w-0">
                  {r.isThis ? (
                    <span className="font-medium">
                      {r.assetNumber} <span className="text-xs font-normal text-muted-foreground">(this one)</span>
                    </span>
                  ) : (
                    <Link href={`/assets/${r.id}`} className="font-medium underline-offset-2 hover:underline">
                      {r.assetNumber}
                    </Link>
                  )}
                  <div className="truncate text-xs text-muted-foreground">
                    {[r.serialNumber ? `Serial ${r.serialNumber}` : "No serial yet", r.whereabouts ?? "Not placed"].join(" · ")}
                  </div>
                </div>
                <div className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {r.issues === 0 ? "No stock issued" : `Stock issued ${r.issues === 1 ? "once" : `${r.issues} times`}`}
                  {view.showsCost && r.value ? (
                    <div className="font-medium text-foreground">
                      <MoneyAmount value={r.value} currency={currency} size="sm" />
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {canManageFits && view.narrowFits.length > 0 ? (
          <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5" data-testid="narrow-fits">
            {view.narrowFits.map((f) => (
              <div key={f.ruleId} className="space-y-1.5">
                <p className="text-xs">
                  <span className="font-medium">{f.itemName}</span> is set to fit {f.assetNumber} only. Make it fit every {view.label}, so the others show it too?
                </p>
                <WidenFitButton ruleId={f.ruleId} label={`Fit every ${view.label}`} />
              </div>
            ))}
          </div>
        ) : null}
        {addButton}
      </div>
    </CalmCard>
  );
}
