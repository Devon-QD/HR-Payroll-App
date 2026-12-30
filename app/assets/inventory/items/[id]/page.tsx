import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileText, History, Package, Pencil, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import {
  ArchiveItemButton,
  DeleteItemButton,
  MergeItemForm,
  ItemFileUpload,
  ItemFitForm,
  ItemSupplierForm,
  PackUnitForm,
  RemoveDocumentButton,
  RemoveItemFitButton,
  RemoveItemSupplierButton,
  RemovePackButton,
} from "@/src/modules/inventory/components/item-panels";
import { ItemThumb, LevelBar, LevelLegend, money, STATUS_CHIP_TONE, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { LevelsForm } from "@/src/modules/inventory/components/settings-forms";
import { MovementList } from "@/src/modules/inventory/components/movement-list";
import { ItemActionButtons } from "@/src/modules/inventory/components/item-actions";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { getFitOptions, listItemFits } from "@/src/modules/inventory/data/get-fits";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getItemActions } from "@/src/modules/inventory/data/get-item-actions";
import { getItemDetail, getItemHistory, listMergeCandidates, listSuppliers, listUnits } from "@/src/modules/inventory/data/get-inventory";
import { quantityLabel, STOCK_STATUS_LABELS } from "@/src/modules/inventory/lib/levels";
import { OnOrderNote } from "@/src/modules/inventory/components/on-order-note";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";

export const metadata: Metadata = { title: "Inventory item" };
export const dynamic = "force-dynamic";

const SOURCE_LABEL = { location: "this location", item: "this item", category: "its category", organisation: "the organisation default" } as const;

export default async function InventoryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireStockPage(), params]);
  const detail = await getItemDetail(access.organizationId, id, access.within("inventory.view"));
  if (!detail) notFound();
  const { item } = detail;
  const canEdit = access.can("inventory.items.manage");
  const canLevels = access.canFor("inventory.thresholds.manage", item.categoryId);
  const canCost = access.canFor("inventory.cost.view", item.categoryId);
  const canMerge = canEdit && access.can("inventory.adjust") && item.status !== "ARCHIVED";
  const [itemActions, history, units, suppliers, mergeCandidates, fits, fitOptions] = await Promise.all([
    getItemActions(access, detail),
    access.can("inventory.audit.view") ? getItemHistory(access.organizationId, item.id) : Promise.resolve(null),
    canEdit ? listUnits(access.organizationId) : Promise.resolve([]),
    canEdit ? listSuppliers(access.organizationId) : Promise.resolve([]),
    canMerge ? listMergeCandidates(access.organizationId, item.id, item.baseUnitId) : Promise.resolve([]),
    listItemFits(access.organizationId, item.id),
    canEdit && item.status !== "ARCHIVED" ? getFitOptions(access.organizationId) : Promise.resolve(null),
  ]);
  const unit = { name: item.baseUnit.name, plural: item.baseUnit.plural };
  const archived = item.status === "ARCHIVED";
  const fieldValues = detail.fields
    .map((f) => ({ f, v: item.attributes[f.key] }))
    .filter(({ v }) => v !== undefined && v !== null && v !== "");

  return (
    <PageShell size={ASSETS_SHELL_SIZE} template="record">
      <BreadcrumbRecordName href={`/assets/inventory/items/${item.id}`} name={item.name} />
      <RecordBand
        eyebrow={item.categoryPath}
        title={item.name}
        icon={item.photoFileId ? <ItemThumb itemId={item.id} photoFileId={item.photoFileId} name={item.name} /> : <Package />}
        subtitle={[item.sku, item.brand, item.model].filter(Boolean).join(" · ")}
        chips={
          <>
            <RecordBandChip label={STOCK_STATUS_LABELS[detail.status]} tone={STATUS_CHIP_TONE[detail.status]} />
            <RecordBandChip label={`${quantityLabel(detail.available, unit)} available`} />
            {archived ? <RecordBandChip label={item.mergedInto ? `Merged into ${item.mergedInto.name}` : "Archived"} /> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {archived ? null : (
              <>
                <ItemActionButtons data={itemActions} compact />
                <MovementButtons access={access} itemId={item.id} categoryId={item.categoryId} kinds={["return", "adjust"]} primary={null} />
              </>
            )}
            {canEdit ? (
            <>
              {archived ? null : (
                <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}/edit`} />}>
                  <Pencil data-icon="inline-start" />
                  Edit
                </Button>
              )}
              <ArchiveItemButton id={item.id} name={item.name} archived={archived} />
              {!detail.hasMovements && access.can("inventory.delete") ? <DeleteItemButton id={item.id} name={item.name} /> : null}
            </>
            ) : null}
          </div>
        }
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <CalmCard title="Stock" meta={<StockStatusBadge status={detail.status} />}>
            {detail.stock.length === 0 ? (
              <p className="text-sm text-muted-foreground">None in stock.{detail.hasMovements ? "" : " Receive a delivery to add some."}</p>
            ) : (
              <div className="space-y-3">
                {detail.stock.map((s) => (
                  <div key={s.locationId} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
                    <p className="truncate text-sm font-medium" title={s.path}>
                      {s.path}
                    </p>
                    <LevelBar available={s.available} levels={s.levels ?? detail.levels} status={s.status ?? detail.status} />
                    <p className="text-sm tabular-nums">
                      <span className="font-semibold">{quantityLabel(s.onHand, unit)}</span>
                      {s.reserved ? <span className="text-xs text-muted-foreground"> · {s.reserved} reserved</span> : null}
                    </p>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
                  <span>
                    In all: <span className="font-semibold tabular-nums">{quantityLabel(detail.onHand, unit)}</span>
                    {detail.reserved ? ` · ${detail.reserved} reserved · ${detail.available} available` : ""}
                  </span>
                  {canCost && detail.lastCost !== null ? (
                    <span className="text-muted-foreground">
                      Last cost {money(detail.lastCost)} each · value about {money(detail.lastCost * detail.onHand)}
                    </span>
                  ) : null}
                </div>
                <LevelLegend />
              </div>
            )}
          </CalmCard>

          <CalmCard
            title="Movements"
            icon={History}
            meta={
              detail.hasMovements ? (
                <Link href={`/assets/activity?view=supplies&item=${item.id}`} className="text-xs text-primary hover:underline">
                  All movements
                </Link>
              ) : null
            }
          >
            <MovementList rows={detail.movements} unit={unit} showCost={canCost} />
          </CalmCard>

          <CalmCard title="Details">
            <DetailList columns={3}>
              <DetailItem label="Item code" value={item.sku} />
              <DetailItem label="Counted in" value={item.baseUnit.name} />
              <DetailItem label="Barcode" value={item.barcode} />
              <DetailItem label="Brand" value={item.brand} />
              <DetailItem label="Model or part number" value={item.model} />
              <DetailItem label="Department" value={item.responsibleDepartment?.name} />
              <DetailItem label="Looked after by" value={item.lookedAfterBy} />
              <DetailItem label="Batches" value={item.tracksBatches ? "Tracked" : "Not tracked"} />
              <DetailItem label="Expiry dates" value={item.tracksExpiry ? "Recorded" : "Not recorded"} />
              <DetailItem label="Added" value={formatDisplayDate(item.createdAt)} />
              {fieldValues.map(({ f, v }) => (
                <DetailItem key={f.id} label={f.label} value={`${typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}${f.unit && typeof v !== "boolean" ? ` ${f.unit}` : ""}`} />
              ))}
              {item.description ? <DetailItem label="Description" value={item.description} span="full" /> : null}
              {item.notes ? <DetailItem label="Notes" value={item.notes} span="full" /> : null}
            </DetailList>
          </CalmCard>

          <CalmCard title="Documents" icon={FileText}>
            {item.documents.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">No documents.</p> : null}
            <ul className="mb-3 divide-y divide-border">
              {item.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <a href={`/assets/inventory/items/${item.id}/files/${d.storedFileId}`} className="min-w-0 truncate text-primary hover:underline">
                    {d.storedFile.fileName}
                  </a>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {d.kind === "SAFETY" ? "Safety data sheet" : d.kind === "DATASHEET" ? "Datasheet" : "Other"}
                    {canEdit ? <RemoveDocumentButton id={d.id} name={d.storedFile.fileName} /> : null}
                  </span>
                </li>
              ))}
            </ul>
            {canEdit ? (
              <div className="space-y-3">
                <ItemFileUpload itemId={item.id} />
                <ItemFileUpload itemId={item.id} photo />
              </div>
            ) : null}
          </CalmCard>
        </div>

        <div className="space-y-4">
          <CalmCard title="Stock levels">
            {detail.levels ? (
              <dl className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Early warning</dt>
                <dd className="tabular-nums">{detail.levels.earlyWarnAt ?? "—"}</dd>
                <dt className="text-muted-foreground">Reorder at</dt>
                <dd className="tabular-nums">{detail.levels.reorderAt ?? "—"}</dd>
                <dt className="text-muted-foreground">Critical</dt>
                <dd className="tabular-nums">{detail.levels.criticalAt ?? detail.levels.minLevel ?? "—"}</dd>
                <dt className="text-muted-foreground">Maximum</dt>
                <dd className="tabular-nums">{detail.levels.maxLevel ?? "—"}</dd>
              </dl>
            ) : (
              <p className="mb-3 text-sm text-muted-foreground">No levels set, so no low-stock alerts for this item.</p>
            )}
            {detail.levelSource ? <p className="mb-3 text-xs text-muted-foreground">From {SOURCE_LABEL[detail.levelSource]}.</p> : null}
            {detail.suggested ? (
              <p className="mb-3 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink">Time to reorder: about {quantityLabel(detail.suggested, unit)}.</p>
            ) : null}
            <OnOrderNote onOrder={detail.onOrder} unit={unit} className="mb-3" />
            <OrderWhy advice={detail.advice} open className="mb-3" />
            {canLevels ? (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-primary">Set this item&apos;s levels</summary>
                <div className="mt-3">
                  <LevelsForm scope={{ itemId: item.id }} values={detail.ownLevels} inherited={detail.levels} compact />
                </div>
                {detail.stock.length > 1 || detail.locationLevels.length ? (
                  <div className="mt-4 space-y-3 border-t border-border pt-3">
                    <p className="text-xs text-muted-foreground">Different levels at one location:</p>
                    {detail.stock.map((s) => (
                      <details key={s.locationId} open={detail.locationLevels.some((l) => l.locationId === s.locationId)}>
                        <summary className="cursor-pointer text-sm">{s.path}</summary>
                        <div className="mt-2">
                          <LevelsForm
                            scope={{ itemId: item.id, locationId: s.locationId }}
                            values={detail.locationLevels.find((l) => l.locationId === s.locationId) ?? null}
                            inherited={detail.levels}
                            compact
                          />
                        </div>
                      </details>
                    ))}
                  </div>
                ) : null}
              </details>
            ) : null}
          </CalmCard>

          <CalmCard title="Fits these machines" icon={Printer}>
            {fits.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">No machines listed. Add the printer (or other asset) this is for, so it shows on that asset&apos;s page.</p> : null}
            <ul className="mb-3 divide-y divide-border text-sm">
              {fits.map((f) => (
                <li key={f.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    {f.assetId ? (
                      <Link href={`/assets/${f.assetId}`} className="font-medium text-primary hover:underline">
                        {f.label}
                      </Link>
                    ) : (
                      <p className="font-medium">{f.label}</p>
                    )}
                    {f.kind === "model" ? (
                      <p className="text-xs text-muted-foreground">{f.assetCount === 1 ? "1 asset in the register" : `${f.assetCount} assets in the register`}</p>
                    ) : null}
                  </div>
                  {canEdit ? <RemoveItemFitButton id={f.id} name={f.label} /> : null}
                </li>
              ))}
            </ul>
            {fitOptions ? <ItemFitForm itemId={item.id} options={fitOptions} /> : null}
          </CalmCard>

          <CalmCard title="Packs">
            <ul className="mb-3 space-y-1 text-sm">
              <li>
                1 {item.baseUnit.name.toLowerCase()} <span className="text-muted-foreground">(counted in)</span>
              </li>
              {item.units.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2">
                  <span>
                    1 {u.name.toLowerCase()} = {quantityLabel(u.factor, unit)}
                  </span>
                  {canEdit ? <RemovePackButton id={u.id} name={u.name} /> : null}
                </li>
              ))}
            </ul>
            {canEdit && !archived ? (
              <PackUnitForm itemId={item.id} baseUnitName={item.baseUnit.name} units={units.filter((u) => u.isActive && u.id !== item.baseUnitId && !item.units.some((p) => p.unitId === u.id))} />
            ) : null}
          </CalmCard>

          <CalmCard title="Suppliers">
            {item.suppliers.length === 0 ? <p className="mb-3 text-sm text-muted-foreground">None recorded.</p> : null}
            <ul className="mb-3 divide-y divide-border text-sm">
              {item.suppliers.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {s.supplier.name}
                      {s.isPreferred ? <span className="ml-1 text-xs font-normal text-muted-foreground">(usual)</span> : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[s.supplierCode, canCost && s.lastPrice !== null ? `${money(s.lastPrice)} each` : null, s.leadTimeDays ?? s.supplier.leadTimeDays ? `${s.leadTimeDays ?? s.supplier.leadTimeDays} days` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {canEdit ? <RemoveItemSupplierButton id={s.id} name={s.supplier.name} /> : null}
                </li>
              ))}
            </ul>
            {canEdit ? <ItemSupplierForm itemId={item.id} suppliers={suppliers.filter((s) => s.isActive && !item.suppliers.some((x) => x.supplierId === s.id))} /> : null}
          </CalmCard>

          {canMerge ? (
            <CalmCard title="Duplicate of another item?">
              <MergeItemForm id={item.id} name={item.name} candidates={mergeCandidates} />
            </CalmCard>
          ) : null}

          {history ? (
            <CalmCard title="Record history">
              {history.length === 0 ? <p className="text-sm text-muted-foreground">No changes recorded.</p> : null}
              <ol className="space-y-2 text-sm">
                {history.map((h) => (
                  <li key={h.id}>
                    <p>{h.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDisplayDateTime(h.createdAt)}
                      {h.user ? ` · ${h.user.firstName} ${h.user.lastName}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </CalmCard>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}
