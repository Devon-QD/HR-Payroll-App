import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeftRight, FileText, PackageCheck, PackageMinus, PackagePlus, Printer, Undo2, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { ReverseMovementForm } from "@/src/modules/inventory/components/reverse-movement";
import { money, movementDay } from "@/src/modules/inventory/components/inventory-ui";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getMovement } from "@/src/modules/inventory/data/get-movements";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { DOCUMENT_TITLE } from "@/src/modules/inventory/lib/movements";
import { isTransactionType } from "@/src/modules/inventory/lib/ledger-rules";

export const metadata: Metadata = { title: "Stock movement" };
export const dynamic = "force-dynamic";

const ICON: Record<string, LucideIcon> = { RECEIPT: PackageCheck, ISSUE: PackageMinus, TRANSFER: ArrowLeftRight, RETURN: Undo2, OPENING: PackagePlus };
const DOC_KIND: Record<string, string> = { DELIVERY_NOTE: "Delivery note", INVOICE: "Invoice", PURCHASE_ORDER: "Purchase order", OTHER: "Other" };

export default async function InventoryMovementPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireStockPage(), params]);
  const m = await getMovement(access.organizationId, id, access.within("inventory.view"), access.assets?.where("view"));
  if (!m) notFound();
  const showCost = m.lines.every((l) => access.canFor("inventory.cost.view", l.item.categoryId));
  const canReverse = m.hiddenLines === 0 && m.lines.every((l) => access.canFor("inventory.adjust", l.item.categoryId));
  const Icon = ICON[m.type] ?? FileText;
  const printable = isTransactionType(m.type) && DOCUMENT_TITLE[m.type] && !m.reverses;
  const anyBatch = m.lines.some((l) => l.batch);

  return (
    <PageShell size={ASSETS_SHELL_SIZE} template="record">
      <BreadcrumbRecordName href={`/assets/inventory/movements/${m.id}`} name={m.number} />
      <RecordBand
        eyebrow={m.typeLabel}
        title={m.number}
        icon={<Icon />}
        subtitle={[movementDay(m.occurredAt), m.recipient ? `for ${m.recipient}` : null, m.supplier ? `from ${m.supplier.name}` : null].filter(Boolean).join(" · ")}
        chips={
          <>
            <RecordBandChip label={`${m.lines.length} line${m.lines.length === 1 ? "" : "s"}`} />
            {m.reversedBy ? <RecordBandChip label={`Reversed by ${m.reversedBy.number}`} tone="warning" /> : null}
            {m.reverses ? <RecordBandChip label={`Reverses ${m.reverses.number}`} tone="warning" /> : null}
          </>
        }
        actions={
          printable ? (
            <Button nativeButton={false} render={<Link href={`/assets/inventory/movements/${m.id}/print`} />}>
              <Printer data-icon="inline-start" />
              Print or save {DOCUMENT_TITLE[m.type as keyof typeof DOCUMENT_TITLE]?.toLowerCase()}
            </Button>
          ) : null
        }
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <CalmCard title="Items">
          {m.hiddenLines > 0 ? (
            <p className="mb-3 text-sm text-muted-foreground">
              {m.hiddenLines} other {m.hiddenLines === 1 ? "item is" : "items are"} looked after by someone else, so {m.hiddenLines === 1 ? "it is" : "they are"} not shown.
            </p>
          ) : null}
          <div className="overflow-x-auto">
            <table className="phone-cards w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 text-right font-medium">Quantity</th>
                  {anyBatch ? <th className="py-2 pr-3 font-medium">Batch</th> : null}
                  <th className="py-2 pr-3 font-medium">Where</th>
                  {showCost ? <th className="py-2 pr-3 text-right font-medium">Cost each</th> : null}
                  {showCost ? <th className="py-2 text-right font-medium">Value</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {m.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3">
                      <Link href={`/assets/inventory/items/${l.item.id}`} className="font-medium text-foreground hover:underline">
                        {l.item.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{l.item.sku}</span>
                      {l.reason ? <span className="block text-xs text-muted-foreground">{l.reason}</span> : null}
                    </td>
                    <td data-label="Quantity" className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                      {quantityLabel(l.quantity, l.item.baseUnit)}
                      {l.isPack && l.enteredUnit ? <span className="block text-xs text-muted-foreground">{quantityLabel(l.entered, l.enteredUnit)}</span> : null}
                    </td>
                    {anyBatch ? (
                      <td data-label="Batch" className="py-2 pr-3 text-xs">
                        {l.batch ? (
                          <>
                            {l.batch.number}
                            {l.batch.expiresOn ? <span className="block text-muted-foreground">exp. {formatDisplayDate(l.batch.expiresOn)}</span> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    ) : null}
                    <td data-label="Where" className="py-2 pr-3 text-xs">{l.from && l.to ? `${l.from} → ${l.to}` : (l.to ?? l.from)}</td>
                    {showCost ? <td data-label="Cost each" className="py-2 pr-3 text-right tabular-nums">{l.unitCost === null ? "—" : money(l.unitCost)}</td> : null}
                    {showCost ? <td data-label="Value" className="py-2 text-right tabular-nums">{l.value === null ? "—" : money(l.value)}</td> : null}
                  </tr>
                ))}
              </tbody>
              {showCost && m.totalValue !== null ? (
                <tfoot>
                  <tr className="border-t border-border font-semibold">
                    <td className="py-2 pr-3" colSpan={anyBatch ? 5 : 4}>
                      Total
                    </td>
                    <td data-label="Value" className="py-2 text-right tabular-nums">{money(m.totalValue)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        </CalmCard>

        <div className="space-y-4">
          <CalmCard title="Details">
            <DetailList columns={1}>
              <DetailItem label="Date" value={movementDay(m.occurredAt)} />
              {m.supplier ? <DetailItem label="Supplier" value={m.supplier.name} /> : null}
              {m.target ? <DetailItem label={m.type === "RETURN" ? "From" : "For"} value={m.target} /> : null}
              {m.parts.equipmentType ? <DetailItem label="Equipment type" value={[m.parts.equipmentType, m.parts.brand].filter(Boolean).join(" · ")} /> : null}
              {m.parts.department ? <DetailItem label="Department" value={m.parts.department} /> : null}
              {m.together.length ? (
                <DetailItem
                  label="Given out with"
                  value={m.together.map((asset) => (
                    <Link key={asset.id} href={`/assets/${asset.id}`} className="block text-primary hover:underline">
                      {[asset.assetNumber, asset.label].filter(Boolean).join(" · ")}
                    </Link>
                  ))}
                />
              ) : null}
              {m.reference ? <DetailItem label="Delivery note or invoice" value={m.reference} /> : null}
              {m.reason ? <DetailItem label={m.type === "RETURN" ? "Why it came back" : "Reason"} value={m.reason} /> : null}
              {m.notes ? <DetailItem label="Notes" value={m.notes} /> : null}
              <DetailItem label="Recorded" value={`${m.postedAt ? formatDisplayDateTime(m.postedAt) : ""}${m.by ? ` by ${m.by}` : ""}`} />
              {m.reverses ? (
                <DetailItem
                  label="Reverses"
                  value={
                    <Link href={`/assets/inventory/movements/${m.reverses.id}`} className="text-primary hover:underline">
                      {m.reverses.number}
                    </Link>
                  }
                />
              ) : null}
              {m.reversedBy ? (
                <DetailItem
                  label="Reversed by"
                  value={
                    <Link href={`/assets/inventory/movements/${m.reversedBy.id}`} className="text-primary hover:underline">
                      {m.reversedBy.number}
                    </Link>
                  }
                />
              ) : null}
            </DetailList>
          </CalmCard>
          {canReverse && !m.reverses && !m.reversedBy && m.type !== "STOCKTAKE" ? (
            <CalmCard title="Recorded by mistake?">
              <p className="mb-3 text-sm text-muted-foreground">Reversing puts the stock back as it was. It is refused if the stock has since been used.</p>
              <ReverseMovementForm transactionId={m.id} number={m.number} />
            </CalmCard>
          ) : null}
          {m.documents.length && (access.within("inventory.view") === null || (showCost && m.hiddenLines === 0)) ? (
            <CalmCard title="Papers" icon={FileText}>
              <ul className="space-y-2 text-sm">
                {m.documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2">
                    <Link href={`/assets/inventory/movements/${m.id}/files/${d.storedFileId}`} className="min-w-0 truncate text-primary hover:underline">
                      {d.storedFile.fileName}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">{DOC_KIND[d.kind] ?? d.kind}</span>
                  </li>
                ))}
              </ul>
            </CalmCard>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}
