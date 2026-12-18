import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck } from "lucide-react";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { formatDisplayDate } from "@/src/lib/format";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { CancelCountButton, CountSheet, DecideCountForm } from "@/src/modules/consumables/components/count-sheet";
import { requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { getCount } from "@/src/modules/consumables/data/get-counts";
import { COUNT_STATUS_LABELS, countDifference } from "@/src/modules/consumables/lib/count-rules";

export const metadata: Metadata = { title: "Stock count" };
export const dynamic = "force-dynamic";

const TONE = { OPEN: "neutral", SUBMITTED: "warning", APPROVED: "success", CANCELLED: "neutral" } as const;

export default async function CountPage({ params }: { params: Promise<{ id: string }> }) {
  const [access, { id }] = await Promise.all([requireConsumablesView(), params]);
  const count = await getCount(access.organizationId, id);
  if (!count) notFound();
  const me = access.capabilities.userId;
  const corrections = count.lines.filter((l) => countDifference(l.expected, l.counted) !== 0).length;
  const canDecide = access.canManage && count.status === "SUBMITTED" && count.startedByUserId !== me && count.submittedByUserId !== me;
  const title = `Count of ${count.store.name}`;
  return (
    <PageShell size="lg" template="record">
      <BreadcrumbRecordName href={`/assets/consumables/counts/${count.id}`} name={title} />
      <RecordBand
        eyebrow="Stock count"
        title={title}
        icon={<ClipboardCheck />}
        subtitle={`Started ${formatDisplayDate(count.startedAt)} · ${count.lines.length} items`}
        chips={<RecordBandChip label={COUNT_STATUS_LABELS[count.status] ?? count.status} tone={TONE[count.status as keyof typeof TONE] ?? "neutral"} />}
      />
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {count.status === "OPEN" ? (
            <p className="mb-3 text-sm text-muted-foreground">
              Keep issuing and receiving as usual while you count. Approving corrects only the difference found against what the system expected when the count started.
            </p>
          ) : null}
          <CountSheet count={count} canEdit={access.canManage} />
        </div>
        <div className="space-y-4">
          {canDecide ? (
            <CalmCard title="Your decision">
              <DecideCountForm countId={count.id} corrections={corrections} />
            </CalmCard>
          ) : count.status === "SUBMITTED" ? (
            <CalmCard title="Waiting for approval">
              <p className="text-sm text-muted-foreground">Someone who did not count the store approves it. They have been told.</p>
            </CalmCard>
          ) : null}
          <CalmCard title="Steps">
            <WhoDidWhat steps={count.steps} stacked waiting={count.status === "SUBMITTED" ? ["Approval"] : []} />
          </CalmCard>
          {access.canManage && (count.status === "OPEN" || count.status === "SUBMITTED") ? <CancelCountButton countId={count.id} /> : null}
          {access.canManage && count.status !== "APPROVED" ? <RemoveRecordButton kind="consumableCount" id={count.id} name={title} label="Delete count" /> : null}
        </div>
      </div>
    </PageShell>
  );
}
