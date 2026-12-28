import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { money, movementDay } from "@/src/modules/inventory/components/inventory-ui";
import { InventoryPrintToolbar } from "@/src/modules/inventory/components/print-toolbar";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getMovement } from "@/src/modules/inventory/data/get-movements";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { isTransactionType } from "@/src/modules/inventory/lib/ledger-rules";
import { DOCUMENT_TITLE } from "@/src/modules/inventory/lib/movements";

export const metadata: Metadata = { title: "Stock note (print)" };
export const dynamic = "force-dynamic";

/** Who signs each note. */
const SIGNATURES: Record<string, [string, string]> = {
  RECEIPT: ["Received by", "Checked by"],
  ISSUE: ["Issued by", "Received by"],
  TRANSFER: ["Sent by", "Received by"],
  RETURN: ["Returned by", "Received by"],
  OPENING: ["Counted by", "Checked by"],
};

/**
 * Goods received note, issue receipt, transfer or return note: printed or
 * saved as PDF from the browser, with lines to sign.
 */
export default async function InventoryMovementPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireStockPage(), params]);
  const [m, chrome] = await Promise.all([getMovement(access.organizationId, id, access.within("inventory.view")), getApplicationChrome()]);
  if (!m || !isTransactionType(m.type) || !DOCUMENT_TITLE[m.type]) notFound();
  const showCost = m.lines.every((l) => access.canFor("inventory.cost.view", l.item.categoryId)) && (m.type === "RECEIPT" || m.type === "OPENING");
  const anyBatch = m.lines.some((l) => l.batch);
  const [leftSign, rightSign] = SIGNATURES[m.type] ?? ["Signed", "Signed"];

  const rows: [string, string][] = [
    ["Number", m.number],
    ["Date", movementDay(m.occurredAt)],
    ...(m.supplier ? ([["Supplier", [m.supplier.name, m.supplier.contactName, m.supplier.phone].filter(Boolean).join(" · ")]] as [string, string][]) : []),
    ...(m.reference ? ([["Delivery note or invoice", m.reference]] as [string, string][]) : []),
    ...(m.target ? ([[m.type === "RETURN" ? "Returned by" : "Issued to", m.target]] as [string, string][]) : []),
    ...(m.parts.equipmentType ? ([["Equipment type", [m.parts.equipmentType, m.parts.brand].filter(Boolean).join(" · ")]] as [string, string][]) : []),
    ...(m.parts.department ? ([["Department", m.parts.department]] as [string, string][]) : []),
    ...(m.type === "TRANSFER" && m.from && m.to ? ([["From → to", `${m.from} → ${m.to}`]] as [string, string][]) : []),
    ...(m.type !== "TRANSFER" && (m.to ?? m.from) ? ([[m.to ? "Into" : "From", (m.to ?? m.from)!]] as [string, string][]) : []),
    ...(m.reason ? ([["Reason", m.reason]] as [string, string][]) : []),
    ["Recorded", `${m.postedAt ? formatDisplayDateTime(m.postedAt) : ""}${m.by ? ` by ${m.by}` : ""}`],
  ];

  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <InventoryPrintToolbar closeHref={`/assets/inventory/movements/${m.id}`} />
      <article className="mx-auto max-w-[210mm] space-y-6 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="inventory-print-document">
        <header className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{chrome.organizationName ?? ""}</p>
            <h1 className="mt-1 text-xl font-semibold">{DOCUMENT_TITLE[m.type]}</h1>
          </div>
          <p className="text-right font-mono text-base font-semibold">{m.number}</p>
        </header>
        {m.reversedBy ? <p className="font-medium text-destructive">This movement was reversed by {m.reversedBy.number}.</p> : null}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="py-1.5 pr-2">#</th>
              <th className="py-1.5 pr-2">Item</th>
              <th className="py-1.5 pr-2">Code</th>
              {anyBatch ? <th className="py-1.5 pr-2">Batch</th> : null}
              <th className="py-1.5 pr-2 text-right">Quantity</th>
              {showCost ? <th className="py-1.5 pr-2 text-right">Cost each</th> : null}
              {showCost ? <th className="py-1.5 text-right">Value</th> : null}
            </tr>
          </thead>
          <tbody>
            {m.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-border/60 break-inside-avoid">
                <td className="py-1.5 pr-2 tabular-nums">{i + 1}</td>
                <td className="py-1.5 pr-2">{l.item.name}</td>
                <td className="py-1.5 pr-2 font-mono">{l.item.sku}</td>
                {anyBatch ? (
                  <td className="py-1.5 pr-2">
                    {l.batch ? `${l.batch.number}${l.batch.expiresOn ? ` (exp. ${formatDisplayDate(l.batch.expiresOn)})` : ""}` : ""}
                  </td>
                ) : null}
                <td className="py-1.5 pr-2 text-right tabular-nums">
                  {quantityLabel(l.quantity, l.item.baseUnit)}
                  {l.isPack && l.enteredUnit ? ` (${quantityLabel(l.entered, l.enteredUnit)})` : ""}
                </td>
                {showCost ? <td className="py-1.5 pr-2 text-right tabular-nums">{l.unitCost === null ? "" : money(l.unitCost)}</td> : null}
                {showCost ? <td className="py-1.5 text-right tabular-nums">{l.value === null ? "" : money(l.value)}</td> : null}
              </tr>
            ))}
          </tbody>
          {showCost && m.totalValue !== null ? (
            <tfoot>
              <tr className="font-semibold">
                <td className="pt-2" colSpan={anyBatch ? 6 : 5}>
                  Total
                </td>
                <td className="pt-2 text-right tabular-nums">{money(m.totalValue)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>

        {m.notes ? (
          <div>
            <p className="text-xs text-muted-foreground">Notes</p>
            <p className="whitespace-pre-line">{m.notes}</p>
          </div>
        ) : null}

        <section className="grid grid-cols-2 gap-10 pt-8 break-inside-avoid">
          {[leftSign, rightSign].map((label) => (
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
