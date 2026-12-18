import { PackageMinus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { IssueDrawer } from "@/src/modules/consumables/components/stock-drawers";
import { ColourDot, formatMoney, StockStatusBadge } from "@/src/modules/consumables/components/consumables-ui";
import type { getMachineConsumables, StockFormOptions } from "@/src/modules/consumables/data/get-consumables";
import { COLOUR_LABELS, COLOUR_SWATCH, parseColour } from "@/src/modules/consumables/lib/consumable-rules";

type MachineSupplies = Awaited<ReturnType<typeof getMachineConsumables>>;

/** The asset page's Supplies tab: what this machine takes, how much it used, and every swap. */
export function MachineSuppliesPanel({
  assetId,
  data,
  options,
}: {
  assetId: string;
  data: MachineSupplies;
  options: StockFormOptions | null;
}) {
  const mixTotal = data.colourMix.reduce((n, c) => n + c.count, 0);
  const early = data.swaps.filter((s) => s.early).length;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Issued this year" value={String(data.totals.units)} />
        <Stat label="Cost this year" value={formatMoney(data.totals.cost)} />
        <Stat
          label="Cost per page"
          value={data.costPerPage === null ? "—" : formatMoney(data.costPerPage)}
          hint={data.costPerPage === null ? "Record page counts when issuing" : "from page counts this year"}
        />
      </div>

      <CalmCard
        title="What it takes"
        meta={
          options ? (
            <IssueDrawer
              options={options}
              defaults={{ target: "MACHINE", assetId }}
              trigger={
                <Button size="sm">
                  <PackageMinus data-icon="inline-start" />
                  Issue to this machine
                </Button>
              }
            />
          ) : null
        }
      >
        {data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing linked yet. Open a toner or other supply and add this machine&apos;s model under Fits.{" "}
            <Link href="/assets/consumables" className="text-primary underline">
              Go to Consumables
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {data.items.map((p) => (
              <li key={p.item.id} className="grid items-center gap-3 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <div className="min-w-0">
                  <Link href={`/assets/consumables/${p.item.id}`} className="flex items-center gap-1.5 font-medium hover:underline">
                    <ColourDot colour={p.item.colour} />
                    {p.item.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {[
                      p.linkedBy,
                      p.lastIssued ? `last changed ${formatDisplayDate(p.lastIssued)}` : "not issued yet",
                      p.typicalDays ? `usually lasts ${p.typicalDays} days` : null,
                      p.nextDue ? `next due about ${formatDisplayDate(p.nextDue)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {p.thisYear} this year · {p.item.onHand} in stock
                </span>
                <StockStatusBadge status={p.item.status} vendorSupplied={p.item.vendorSupplied} />
              </li>
            ))}
          </ul>
        )}
      </CalmCard>

      {mixTotal > 0 ? (
        <CalmCard title="Colours used this year">
          <div className="flex h-3 overflow-hidden rounded-full" role="img" aria-label={data.colourMix.map((c) => `${c.colour}: ${c.count}`).join(", ")}>
            {data.colourMix.map((c) => {
              const colour = parseColour(c.colour);
              return <div key={c.colour} style={{ width: `${(c.count / mixTotal) * 100}%`, background: colour ? COLOUR_SWATCH[colour] : undefined }} />;
            })}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {data.colourMix.map((c) => {
              const colour = parseColour(c.colour);
              return (
                <span key={c.colour} className="inline-flex items-center gap-1.5">
                  <ColourDot colour={c.colour} />
                  {colour ? COLOUR_LABELS[colour] : c.colour} {c.count} ({Math.round((c.count / mixTotal) * 100)}%)
                </span>
              );
            })}
          </p>
        </CalmCard>
      ) : null}

      <CalmCard
        title="Swaps"
        meta={early ? <Badge variant="warning">{early} early</Badge> : null}
        action={{ label: "All movements", href: `/assets/consumables/movements?machine=${assetId}` }}
      >
        {data.swaps.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing issued to this machine yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.swaps.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5">
                    <ColourDot colour={s.colour} />
                    <span className="font-medium">
                      {s.quantity > 1 ? `${s.quantity} × ` : ""}
                      {s.itemName}
                    </span>
                    {s.early ? <Badge variant="warning">Early</Badge> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      formatDisplayDate(s.at),
                      s.byName ? `by ${s.byName}` : null,
                      s.meterReading !== null ? `page count ${s.meterReading.toLocaleString()}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {s.pagesOnLast !== null ? (
                  <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {s.pagesOnLast.toLocaleString()} pages on the last one
                    {s.ratedYield ? <span className="block">rated {s.ratedYield.toLocaleString()}</span> : null}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CalmCard>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums text-heading">{value}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
