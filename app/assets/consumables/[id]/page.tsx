import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Pencil, Printer } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDate } from "@/src/lib/format";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { ConsumablesActions } from "@/src/modules/consumables/components/consumables-actions";
import {
  ColourDot,
  CoverBadge,
  formatMoney,
  LevelBar,
  LevelLegend,
  StockStatusBadge,
} from "@/src/modules/consumables/components/consumables-ui";
import { MovementList } from "@/src/modules/consumables/components/movement-list";
import {
  AddFitForm,
  ItemSupplierForm,
  RemoveFitButton,
  RemoveItemSupplierButton,
} from "@/src/modules/consumables/components/setup-forms";
import { UsageBars } from "@/src/modules/consumables/components/usage-bars";
import { requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import {
  getConsumableItem,
  getStockFormOptions,
  listRegisterModels,
  listSuppliers,
} from "@/src/modules/consumables/data/get-consumables";
import { COLOUR_LABELS, parseColour, quantityLabel, STOCK_STATUS_LABELS } from "@/src/modules/consumables/lib/consumable-rules";

export const metadata: Metadata = { title: "Supply item" };
export const dynamic = "force-dynamic";

const CHIP_TONE = { out: "danger", low: "warning", reorder: "warning", ok: "success", over: "neutral", untracked: "neutral" } as const;

export default async function ConsumableItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireConsumablesView(), params]);
  const data = await getConsumableItem(access.organizationId, id);
  if (!data) notFound();
  const { item } = data;
  const [options, register, suppliers] = access.canManage
    ? await Promise.all([
        getStockFormOptions(access.organizationId),
        listRegisterModels(access.organizationId),
        listSuppliers(access.organizationId),
      ])
    : [null, null, null];
  const colour = parseColour(item.colour);
  const issuedThisYear = data.machines.reduce((n, m) => n + m.thisYear, 0);
  const maxMachine = Math.max(1, ...data.machines.map((m) => m.thisYear));
  const totalUsed = data.months.reduce((n, m) => n + m.used, 0);

  return (
    <PageShell size={ASSETS_SHELL_SIZE} template="record">
      <BreadcrumbRecordName href={`/assets/consumables/${item.id}`} name={item.name} />
      <RecordBand
        eyebrow={item.categoryName}
        title={item.name}
        icon={colour ? <ColourDot colour={colour} className="size-5" /> : <Printer />}
        subtitle={[item.partNumber, colour ? COLOUR_LABELS[colour] : null, item.ratedYield ? `${item.ratedYield.toLocaleString()} pages` : null]
          .filter(Boolean)
          .join(" · ")}
        chips={
          <>
            {item.vendorSupplied ? (
              <RecordBandChip label="Vendor supplied" />
            ) : (
              <RecordBandChip label={STOCK_STATUS_LABELS[item.status]} tone={CHIP_TONE[item.status]} />
            )}
            {item.isActive ? null : <RecordBandChip label="Switched off" />}
          </>
        }
        actions={
          options ? (
            <ConsumablesActions
              options={options}
              issue={{ itemId: item.id }}
              receive={{ itemId: item.id, supplierId: item.preferredSupplierId ?? undefined }}
              adjust={{ itemId: item.id }}
              menu={[
                { key: "edit", label: "Edit item", href: `/assets/consumables/${item.id}/edit`, separatorBefore: true },
                { key: "levels", label: "Stock levels", href: "/assets/consumables/setup/levels" },
                { key: "movements", label: "All movements", href: `/assets/consumables/movements?item=${item.id}` },
              ]}
            />
          ) : null
        }
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <CalmCard title="Stock" meta={<CoverBadge days={item.coverDays} />}>
            {item.stores.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not in any store yet. Receive a delivery to start.</p>
            ) : (
              <div className="space-y-3">
                {item.stores.map((s) => (
                  <div key={s.locationId} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                    <div>
                      <p className="font-medium">{s.storeName}</p>
                      {s.shelf ? <p className="text-xs text-muted-foreground">Shelf {s.shelf}</p> : null}
                    </div>
                    <LevelBar onHand={s.onHand} levels={s.levels} status={s.status} />
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-semibold tabular-nums">{quantityLabel(s.onHand, item.unit)}</span>
                      {s.onOrder ? <span className="text-xs text-info">+{s.onOrder} coming</span> : null}
                      <StockStatusBadge status={s.status} vendorSupplied={item.vendorSupplied} />
                    </div>
                    {s.levels ? (
                      <p className="text-xs text-muted-foreground sm:col-start-2">
                        Low {s.levels.lowLevel} · reorder at {s.levels.reorderPoint} · max {s.levels.maxLevel || "—"}
                        {s.reorder ? ` · suggest ordering ${s.suggestedQty}` : ""}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground sm:col-start-2">
                        No levels set, so no alerts.{" "}
                        {access.canManage ? (
                          <Link href={`/assets/consumables/setup/levels?store=${s.locationId}`} className="text-primary underline">
                            Set levels
                          </Link>
                        ) : null}
                      </p>
                    )}
                  </div>
                ))}
                <LevelLegend />
              </div>
            )}
          </CalmCard>

          <CalmCard title="Used in the last 12 months" meta={<span className="text-xs text-muted-foreground">{quantityLabel(totalUsed, item.unit)}</span>}>
            <UsageBars months={data.months} />
          </CalmCard>

          <CalmCard
            title="Machines that use it"
            meta={<span className="text-xs text-muted-foreground">{issuedThisYear} issued this year</span>}
          >
            {data.machines.length === 0 ? (
              <p className="text-sm text-muted-foreground">No machine in the register matches yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.machines
                  .slice()
                  .sort((a, b) => b.thisYear - a.thisYear)
                  .map((m) => (
                    <li key={m.id} className="grid items-center gap-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_8rem_7rem]">
                      <div className="min-w-0">
                        <Link href={`/assets/${m.id}?section=consumables`} className="font-medium hover:underline">
                          {m.label}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {[m.assetNumber, m.locationName, m.holderName].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(m.thisYear / maxMachine) * 100}%` }} />
                      </div>
                      <p className="text-right text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground tabular-nums">{m.thisYear}</span> this year
                        {m.lastIssued ? <span className="block">last {formatDisplayDate(m.lastIssued)}</span> : null}
                      </p>
                    </li>
                  ))}
              </ul>
            )}
          </CalmCard>

          <CalmCard title="Movements" action={{ label: "All", href: `/assets/consumables/movements?item=${item.id}` }}>
            <MovementList rows={data.movements.slice(0, 15)} withItem={false} />
          </CalmCard>
        </div>

        <div className="space-y-4">
          <CalmCard
            title="Fits"
            meta={access.canManage ? <span className="text-xs text-muted-foreground">by model or one machine</span> : null}
          >
            {data.fits.length === 0 ? (
              <p className="mb-3 text-sm text-muted-foreground">Not linked to any machine yet.</p>
            ) : (
              <ul className="mb-3 space-y-1.5">
                {data.fits.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-1.5">
                      <Printer aria-hidden className="size-3.5 text-muted-foreground" />
                      {f.label}
                    </span>
                    {access.canManage ? <RemoveFitButton id={f.id} label={f.label} /> : null}
                  </li>
                ))}
              </ul>
            )}
            {access.canManage && register ? <AddFitForm itemId={item.id} models={register.models} machines={register.machines} /> : null}
          </CalmCard>

          <CalmCard title="Suppliers">
            {data.suppliers.length === 0 ? (
              <p className="mb-3 text-sm text-muted-foreground">No supplier yet.</p>
            ) : (
              <ul className="mb-3 space-y-2">
                {data.suppliers.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium">
                        {s.name} {s.isPreferred ? <Badge variant="info">Main</Badge> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[formatMoney(s.price), s.partNumber, s.leadTimeDays ? `${s.leadTimeDays} days to deliver` : null, s.phone]
                          .filter((v) => v && v !== "—")
                          .join(" · ")}
                      </p>
                    </div>
                    {access.canManage ? <RemoveItemSupplierButton id={s.id} name={s.name} /> : null}
                  </li>
                ))}
              </ul>
            )}
            {access.canManage && suppliers ? <ItemSupplierForm itemId={item.id} suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} /> : null}
          </CalmCard>

          <CalmCard title="Details" action={access.canManage ? { label: "Edit", href: `/assets/consumables/${item.id}/edit` } : undefined}>
            <DetailList columns={1}>
              <DetailItem label="Average cost" value={item.unitCost === null ? null : `${formatMoney(item.unitCost)} each`} />
              <DetailItem label="Counted in" value={item.purchaseUnit && item.unitsPerPurchase > 1 ? `${item.unit} (bought in ${item.purchaseUnit} of ${item.unitsPerPurchase})` : item.unit} />
              <DetailItem label="Barcode" value={item.barcode} />
              <DetailItem label="Notes" value={data.notes} />
            </DetailList>
          </CalmCard>

          {data.priceHistory.length ? (
            <CalmCard title="Price paid">
              <ul className="space-y-1 text-sm">
                {data.priceHistory.map((p, i) => (
                  <li key={`${p.at}-${i}`} className="flex justify-between gap-2">
                    <span className="text-muted-foreground">
                      {formatDisplayDate(p.at)}
                      {p.supplier ? ` · ${p.supplier}` : ""}
                    </span>
                    <span className="tabular-nums">{formatMoney(p.price)}</span>
                  </li>
                ))}
              </ul>
            </CalmCard>
          ) : null}

          {data.expiring.length ? (
            <CalmCard title="On the shelf by expiry" meta={<span className="text-xs text-muted-foreground">oldest goes first</span>}>
              <ul className="space-y-1 text-sm">
                {data.expiring.map((e, i) => (
                  <li key={`${e.expiresOn}-${i}`} className="flex justify-between gap-2">
                    <span>{e.expiresOn ? formatDisplayDate(e.expiresOn) : "No date"}</span>
                    <span className="tabular-nums">{e.left}</span>
                  </li>
                ))}
              </ul>
            </CalmCard>
          ) : null}

          {access.canManage ? (
            <Button variant="outline" className="w-full" nativeButton={false} render={<Link href={`/assets/consumables/${item.id}/edit`} />}>
              <Pencil data-icon="inline-start" />
              Edit item
            </Button>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}
