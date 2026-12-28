import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { InventoryPrintToolbar } from "@/src/modules/inventory/components/print-toolbar";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getStocktake } from "@/src/modules/inventory/data/get-stocktakes";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { STOCKTAKE_STATUS_LABELS, VARIANCE_REASON_LABELS, isVarianceReason } from "@/src/modules/inventory/lib/stocktakes";

export const metadata: Metadata = { title: "Count sheet (print)" };
export const dynamic = "force-dynamic";

/** A paper count sheet (blank while counting; with results once counted), grouped by place. */
export default async function StocktakePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireStockPage(), params]);
  if (!access.can("inventory.stocktake") && !access.can("inventory.stocktake.approve")) notFound();
  const [s, chrome] = await Promise.all([getStocktake(access.organizationId, id, access.can("inventory.stocktake.approve") ? null : access.within("inventory.stocktake")), getApplicationChrome()]);
  if (!s) notFound();
  const counting = s.status === "COUNTING";
  const showExpected = !(s.blind && counting);
  const places = [...new Set(s.lines.map((l) => l.place))];

  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <InventoryPrintToolbar closeHref={`/assets/inventory/stocktakes/${s.id}`} />
      <article className="mx-auto max-w-[210mm] space-y-5 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="count-sheet-print">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{chrome.organizationName ?? ""}</p>
            <h1 className="mt-1 text-xl font-semibold">{counting ? "Count sheet" : "Stocktake result"}</h1>
            <p className="text-muted-foreground">
              {s.title} · started {formatDisplayDate(isoDateInTimeZone(s.startedAt))} · {STOCKTAKE_STATUS_LABELS[s.status]}
            </p>
          </div>
          <p className="text-right font-mono text-base font-semibold">{s.number}</p>
        </header>
        {places.map((place) => (
          <section key={place} className="break-inside-avoid-page">
            <h2 className="mb-1 font-semibold">{place}</h2>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="py-1.5 pr-2">Item</th>
                  <th className="py-1.5 pr-2">Code</th>
                  <th className="py-1.5 pr-2">Batch</th>
                  {showExpected ? <th className="py-1.5 pr-2 text-right">Expected</th> : null}
                  <th className="w-24 py-1.5 pr-2 text-right">Counted</th>
                  {!counting ? <th className="py-1.5 pr-2 text-right">Difference</th> : null}
                  {!counting ? <th className="py-1.5">Why</th> : null}
                </tr>
              </thead>
              <tbody>
                {s.lines
                  .filter((l) => l.place === place)
                  .map((l) => {
                    const diff = l.counted === null ? null : (l.counted - l.expected) / 1000;
                    return (
                      <tr key={l.id} className="border-b border-border/60 break-inside-avoid">
                        <td className="py-2 pr-2">{l.item.name}</td>
                        <td className="py-2 pr-2 font-mono">{l.item.sku}</td>
                        <td className="py-2 pr-2">{l.batch?.number ?? ""}</td>
                        {showExpected ? <td className="py-2 pr-2 text-right tabular-nums">{quantityLabel(l.expected / 1000, l.item.unit)}</td> : null}
                        <td className="py-2 pr-2 text-right tabular-nums">{counting ? <span className="inline-block h-4 w-20 border-b border-foreground/50" /> : l.counted === null ? "" : l.counted / 1000}</td>
                        {!counting ? <td className="py-2 pr-2 text-right tabular-nums">{diff === null || diff === 0 ? "" : diff > 0 ? `+${diff}` : `−${-diff}`}</td> : null}
                        {!counting ? <td className="py-2">{isVarianceReason(l.reason) ? VARIANCE_REASON_LABELS[l.reason] : ""}{l.note ? ` (${l.note})` : ""}</td> : null}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </section>
        ))}
        {s.lines.length === 0 ? <p className="text-muted-foreground">Nothing on the list yet.</p> : null}
        <section className="grid grid-cols-2 gap-10 pt-6 break-inside-avoid">
          {["Counted by", counting ? "Checked by" : "Approved by"].map((label) => (
            <div key={label}>
              <div className="h-12 border-b border-foreground/60" />
              <p className="mt-1 text-xs text-muted-foreground">{label}: name, signature and date</p>
            </div>
          ))}
        </section>
        <DocumentBrandFooter />
      </article>
    </div>
  );
}
