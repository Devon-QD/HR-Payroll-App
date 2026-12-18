import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PackagePlus, ShoppingCart } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDate } from "@/src/lib/format";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ColourDot, formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import { CancelOrderForm, DecideOrderForm, PlaceOrderForm, PrintOrderButton } from "@/src/modules/consumables/components/order-actions";
import { ReceiveDrawer } from "@/src/modules/consumables/components/stock-drawers";
import { requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { getStockFormOptions } from "@/src/modules/consumables/data/get-consumables";
import { getOrder } from "@/src/modules/consumables/data/get-orders";
import { isOrderLate, ORDER_STATUS_LABELS } from "@/src/modules/consumables/lib/order-rules";

export const metadata: Metadata = { title: "Supply order" };
export const dynamic = "force-dynamic";

const TONE = { DRAFT: "neutral", SUBMITTED: "warning", APPROVED: "neutral", REJECTED: "danger", ORDERED: "neutral", RECEIVED: "success", CANCELLED: "neutral" } as const;

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireConsumablesView(), params]);
  const order = await getOrder(access.organizationId, id);
  if (!order) notFound();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
  const late = isOrderLate(order.status, order.expectedOn, today);
  const canManage = access.canManage;
  const mine = order.requestedByUserId === access.capabilities.userId;
  const receivable = canManage && (order.status === "APPROVED" || order.status === "ORDERED") && order.lines.some((l) => l.outstanding > 0);
  const options = receivable ? await getStockFormOptions(access.organizationId) : null;
  const partlyReceived = order.lines.some((l) => l.received > 0);
  const open = ["SUBMITTED", "APPROVED", "ORDERED"].includes(order.status);

  return (
    <PageShell size="lg" template="record">
      <BreadcrumbRecordName href={`/assets/consumables/orders/${order.id}`} name={order.number} />
      <RecordBand
        eyebrow="Supply order"
        title={order.number}
        icon={<ShoppingCart />}
        subtitle={`${order.supplier.name} · to ${order.store.name} · ${formatMoney(order.total)}`}
        chips={
          <>
            <RecordBandChip label={ORDER_STATUS_LABELS[order.status]} tone={TONE[order.status]} />
            {late ? <RecordBandChip label="Late" tone="danger" /> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {options ? (
              <ReceiveDrawer
                options={options}
                defaults={{
                  orderId: order.id,
                  orderNumber: order.number,
                  supplierId: order.supplier.id,
                  locationId: order.store.id,
                  lines: order.lines
                    .filter((l) => l.outstanding > 0)
                    .map((l) => ({
                      itemId: l.itemId,
                      quantity: l.outstanding,
                      ordered: l.outstanding,
                      unitCost: l.unitPrice === null ? "" : l.unitPrice.toFixed(2),
                      expiresOn: "",
                      orderLineId: l.id,
                    })),
                }}
                trigger={
                  <Button>
                    <PackagePlus data-icon="inline-start" />
                    Receive delivery
                  </Button>
                }
              />
            ) : null}
            <PrintOrderButton />
          </div>
        }
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <CalmCard title="Lines">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 text-left font-medium">Item</th>
                    <th className="py-2 text-left font-medium">Part no.</th>
                    <th className="py-2 text-right font-medium">Ordered</th>
                    <th className="py-2 text-right font-medium">Received</th>
                    <th className="py-2 text-right font-medium">Price</th>
                    <th className="py-2 text-right font-medium">Line</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((l) => (
                    <tr key={l.id} className="border-b border-border last:border-0">
                      <td className="py-2">
                        <Link href={`/assets/consumables/${l.itemId}`} className="flex items-center gap-1.5 font-medium hover:underline">
                          <ColourDot colour={l.colour} />
                          {l.itemName}
                        </Link>
                      </td>
                      <td className="py-2 font-mono text-xs">{l.partNumber ?? "—"}</td>
                      <td className="py-2 text-right tabular-nums">{l.quantity}</td>
                      <td className={`py-2 text-right tabular-nums ${l.outstanding > 0 && l.received > 0 ? "text-warning-ink" : ""}`}>{l.received}</td>
                      <td className="py-2 text-right tabular-nums">{formatMoney(l.unitPrice)}</td>
                      <td className="py-2 text-right tabular-nums">{l.unitPrice === null ? "—" : formatMoney(l.unitPrice * l.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="pt-2" colSpan={5}>
                      Total
                    </td>
                    <td className="pt-2 text-right tabular-nums">{formatMoney(order.total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CalmCard>
          {order.note || order.decisionNote ? (
            <CalmCard title="Notes">
              {order.note ? <p className="text-sm">{order.note}</p> : null}
              {order.decisionNote ? <p className="mt-1 text-sm text-muted-foreground">{order.decisionNote}</p> : null}
            </CalmCard>
          ) : null}
        </div>

        <div className="space-y-4 print:hidden">
          {canManage && order.status === "SUBMITTED" ? (
            <CalmCard title={mine ? "Waiting for approval" : "Your decision"}>
              {mine ? (
                <p className="text-sm text-muted-foreground">Someone else who manages supplies has to approve an order you asked for. They have been told.</p>
              ) : (
                <DecideOrderForm orderId={order.id} />
              )}
            </CalmCard>
          ) : null}
          {canManage && (order.status === "APPROVED" || order.status === "ORDERED") ? (
            <CalmCard title={order.status === "APPROVED" ? "Next: send it to the supplier" : "On its way"}>
              <p className="mb-3 text-sm text-muted-foreground">
                {order.status === "APPROVED"
                  ? "Print it or send it to the supplier, then mark it sent. The expected day goes on the calendar."
                  : order.expectedOn
                    ? `Expected ${formatDisplayDate(order.expectedOn)}. Change the date if the supplier gives a new one.`
                    : "Add the day the supplier expects to deliver."}
              </p>
              <PlaceOrderForm
                orderId={order.id}
                expectedOn={order.expectedOn}
                defaultLeadDays={order.supplier.leadTimeDays}
                label={order.status === "APPROVED" ? "Mark as sent to supplier" : "Change date"}
              />
            </CalmCard>
          ) : null}
          <CalmCard title="Steps">
            <WhoDidWhat steps={order.steps} stacked waiting={order.status === "SUBMITTED" ? ["Approval"] : []} />
          </CalmCard>
          <CalmCard title="Supplier">
            <DetailList columns={1}>
              <DetailItem label="Name" value={order.supplier.name} />
              <DetailItem label="Contact" value={[order.supplier.contactName, order.supplier.phone].filter(Boolean).join(" · ")} />
              <DetailItem label="Email" value={order.supplier.email} />
              <DetailItem label="Deliver to" value={order.store.name} />
            </DetailList>
          </CalmCard>
          {canManage && open ? <CancelOrderForm orderId={order.id} partlyReceived={partlyReceived} /> : null}
          {canManage && !partlyReceived ? <RemoveRecordButton kind="consumableOrder" id={order.id} name={order.number} label="Delete order" /> : null}
        </div>
      </div>
    </PageShell>
  );
}
