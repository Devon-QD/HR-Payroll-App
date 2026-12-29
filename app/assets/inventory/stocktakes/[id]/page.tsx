import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck, Download, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDateTime } from "@/src/lib/format";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { AddFoundItemForm, CountDecisions, CountSheet } from "@/src/modules/inventory/components/stocktake-forms";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { listStockLocations } from "@/src/modules/inventory/data/get-inventory";
import { countsWithin, getStocktake, listCountableItems } from "@/src/modules/inventory/data/get-stocktakes";
import { STOCKTAKE_STATUS_LABELS } from "@/src/modules/inventory/lib/stocktakes";

export const metadata: Metadata = { title: "Stocktake" };
export const dynamic = "force-dynamic";

const TONE = { COUNTING: "neutral", SUBMITTED: "neutral", APPROVED: "success", CANCELLED: "neutral" } as const;

export default async function InventoryStocktakePage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireStockPage(), params]);
  const canCount = access.can("inventory.stocktake");
  if (!canCount && !access.can("inventory.stocktake.approve")) notFound();
  const s = await getStocktake(access.organizationId, id, countsWithin(access));
  if (!s) notFound();
  const mayApprove = access.can("inventory.stocktake.approve") && s.lines.every((l) => access.canFor("inventory.stocktake.approve", l.item.categoryId));
  // Someone who manages a register counts its stock too, so another person approves and a blind count stays blind.
  const byRegister = access.within("inventory.stocktake.approve") !== null;
  const needsSomeoneElse = mayApprove && byRegister && s.countedByUserIds.includes(access.userId);
  const canApprove = mayApprove && !needsSomeoneElse;
  const counting = s.status === "COUNTING";
  const [items, places] = await Promise.all([
    counting && canCount ? listCountableItems(access.organizationId, access.within("inventory.stocktake")) : Promise.resolve([]),
    counting && canCount ? listStockLocations(access.organizationId) : Promise.resolve([]),
  ]);
  const placeOptions = places
    .filter((p) => p.holdsStock && (s.locationIds.length === 0 || s.locationIds.includes(p.locationId)))
    .map((p) => ({ id: p.locationId, label: p.path }));
  const { summary } = s;
  const changes = summary.over + summary.short;

  return (
    <PageShell size={ASSETS_SHELL_SIZE} template="record">
      <BreadcrumbRecordName href={`/assets/inventory/stocktakes/${s.id}`} name={s.number} />
      <RecordBand
        eyebrow="Stocktake"
        title={s.title}
        icon={<ClipboardCheck />}
        subtitle={[s.number, s.places ? s.places.join(", ") : "Every stock location"].join(" · ")}
        chips={
          <>
            <RecordBandChip label={STOCKTAKE_STATUS_LABELS[s.status]} tone={TONE[s.status]} />
            <RecordBandChip label={`${summary.counted} of ${summary.lines} counted`} />
            {s.blind ? <RecordBandChip label="Blind count" /> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/stocktakes/${s.id}/print`} />}>
              <Printer data-icon="inline-start" />
              Count sheet
            </Button>
            {access.can("inventory.export") ? (
              <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/stocktakes/${s.id}/export?format=xlsx`} />}>
                <Download data-icon="inline-start" />
                Download Excel
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="mt-4 space-y-4">
        {s.stale > 0 && (counting || s.status === "SUBMITTED") ? (
          <div className="rounded-xl border border-warning/40 bg-warning-bg px-4 py-3 text-sm text-warning-ink" role="status">
            Stock moved on {s.stale} line{s.stale === 1 ? "" : "s"} since the count started (something was received, issued or moved). Count {s.stale === 1 ? "it" : "them"} again before approval.
          </div>
        ) : null}

        {s.status === "SUBMITTED" || s.status === "APPROVED" ? (
          <CalmCard title={s.status === "APPROVED" ? "Result" : "Ready for approval"}>
            <DetailList columns={2}>
              <DetailItem label="Lines" value={String(summary.lines)} />
              <DetailItem label="Matched" value={String(summary.matching)} />
              <DetailItem label="More than recorded" value={summary.over ? `${summary.over} (${summary.gained / 1000} in all)` : "None"} />
              <DetailItem label="Fewer than recorded" value={summary.short ? `${summary.short} (${summary.lost / 1000} in all)` : "None"} />
            </DetailList>
            {s.status === "APPROVED" ? (
              <p className="mt-3 text-sm">
                {s.movements.length ? (
                  <>
                    Stock was set to the count by{" "}
                    {s.movements.map((m, index) => (
                      <span key={m.id}>
                        {index ? " and " : ""}
                        <Link href={`/assets/inventory/movements/${m.id}`} className="font-medium text-primary hover:underline">
                          {m.number}
                        </Link>
                      </span>
                    ))}
                    .
                  </>
                ) : (
                  "Everything matched; stock did not change."
                )}
              </p>
            ) : null}
          </CalmCard>
        ) : null}

        {s.status === "COUNTING" || s.status === "SUBMITTED" ? (
          <CountDecisions
            stocktakeId={s.id}
            number={s.number}
            status={s.status}
            stale={s.stale}
            canApprove={canApprove}
            canCount={canCount}
            selfApproval={s.submittedByUserId === access.userId}
            changes={changes}
          />
        ) : null}

        {s.status === "SUBMITTED" && needsSomeoneElse ? (
          <p className="text-sm text-muted-foreground" data-testid="count-needs-someone-else">
            You took part in this count, so someone else approves it: another person who manages this register, or an Asset Officer.
          </p>
        ) : null}

        <CalmCard title={counting ? "Count" : "Lines"}>
          <CountSheet
            stocktakeId={s.id}
            lines={s.lines}
            blind={s.blind && counting && !(canApprove && !byRegister)}
            editable={counting && canCount}
          />
        </CalmCard>

        {counting && canCount && placeOptions.length ? (
          <CalmCard title="Found something not on the list?">
            <AddFoundItemForm stocktakeId={s.id} items={items} places={placeOptions} />
          </CalmCard>
        ) : null}

        <CalmCard title="Who did what">
          <DetailList columns={3}>
            <DetailItem label="Started" value={`${formatDisplayDateTime(s.startedAt)}${s.startedBy ? ` by ${s.startedBy}` : ""}`} />
            <DetailItem label="Sent for approval" value={s.submittedAt ? `${formatDisplayDateTime(s.submittedAt)}${s.submittedBy ? ` by ${s.submittedBy}` : ""}` : null} />
            <DetailItem
              label={s.status === "CANCELLED" ? "Cancelled" : "Approved"}
              value={s.decidedAt ? `${formatDisplayDateTime(s.decidedAt)}${s.decidedBy ? ` by ${s.decidedBy}` : ""}` : null}
            />
            {s.decisionNote ? <DetailItem label="Note" value={s.decisionNote} span="full" /> : null}
            {s.notes ? <DetailItem label="Notes" value={s.notes} span="full" /> : null}
          </DetailList>
        </CalmCard>
      </div>
    </PageShell>
  );
}
