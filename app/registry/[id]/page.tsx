import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookMarked, FileText, Gavel, Hash, History, Landmark, Pencil, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList, QuickFact, QuickFacts, QuickFactsGroup } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { CopyReferenceButton } from "@/src/modules/registry/components/copy-reference";
import { AddUpdateForm, ArchiveButton, CancelReferenceDialog } from "@/src/modules/registry/components/record-actions";
import { getRegistryRecord } from "@/src/modules/registry/data/get-registry";
import { canEditRecord, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import {
  ACTIVITY_KIND_LABELS,
  ADMIN_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  DECISION_OUTCOME_LABELS,
  ISSUANCE_STATUS_LABELS,
  TRACKING_MODE_LABELS,
  coerceAdminStatus,
  coerceConfidentiality,
  coerceOutcome,
  coerceTrackingMode,
  type IssuanceStatus,
} from "@/src/modules/registry/lib/registry-rules";
import { FIELD_LABELS } from "@/src/modules/registry/services/registry-service";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

export const metadata: Metadata = { title: "Registry record" };
export const dynamic = "force-dynamic";

function money(value: { toFixed: (digits: number) => string } | null): string | null {
  if (!value) return null;
  const [whole, cents] = value.toFixed(2).split(".");
  return `$${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
}

function date(value: Date | null): string | null {
  return value ? formatDisplayDate(value) : null;
}

export default async function RegistryRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistryViewer(), params]);
  const record = await getRegistryRecord(viewer, id);
  if (!record) notFound();

  const mode = coerceTrackingMode(record.referenceType.trackingMode);
  const admin = coerceAdminStatus(record.adminStatus);
  const outcome = coerceOutcome(record.outcome);
  const issuance = (record.issuanceStatus as IssuanceStatus) ?? "DRAFT";
  const editable = canEditRecord(viewer, record);
  const reference = record.referenceNumber;
  const name = (userId: string | null) => (userId ? record.names[userId] ?? "Former user" : null);

  const hasSubmission = Boolean(record.submittedAt || record.meetingDate || record.agendaItem);
  const hasDecision = Boolean(
    record.decisionDate || record.decisionReference || record.minuteNumber || record.outcome || record.conditions,
  );
  const hasMoney = Boolean(record.estimatedAmount || record.approvedAmount || record.fundingSource || record.budgetReference);
  const tracking = mode !== "NUMBERING_ONLY";

  const band = (
    <RecordBand
      title={record.subject}
      eyebrow={record.referenceType.name}
      subtitle={
        reference ? (
          <span className="font-mono text-base font-semibold tracking-tight" data-testid="record-reference">
            {reference}
          </span>
        ) : (
          "Draft — no number issued yet"
        )
      }
      icon={<BookMarked />}
      chips={
        <>
          <RecordBandChip
            label={ISSUANCE_STATUS_LABELS[issuance] ?? issuance}
            tone={issuance === "ISSUED" ? "success" : issuance === "CANCELLED" || issuance === "VOIDED" ? "danger" : "neutral"}
          />
          {admin && admin !== "ISSUED" ? <RecordBandChip label={ADMIN_STATUS_LABELS[admin]} /> : null}
          {record.confidentiality !== "NORMAL" ? (
            <RecordBandChip label={CONFIDENTIALITY_LABELS[coerceConfidentiality(record.confidentiality)]} tone="warning" />
          ) : null}
          {record.archivedAt ? <RecordBandChip label="Archived" tone="neutral" /> : null}
        </>
      }
      actions={
        <>
          {reference ? <CopyReferenceButton reference={reference} /> : null}
          {editable ? (
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/registry/${record.id}/edit`} />}>
              <Pencil />
              Edit particulars
            </Button>
          ) : null}
          {viewer.canCancel && issuance === "ISSUED" && reference ? (
            <CancelReferenceDialog recordId={record.id} reference={reference} />
          ) : null}
          {viewer.canManage || viewer.canCancel ? <ArchiveButton recordId={record.id} archived={Boolean(record.archivedAt)} /> : null}
          {viewer.canManage ? <RemoveRecordButton kind="registryRecord" id={record.id} name={record.subject} /> : null}
        </>
      }
    />
  );

  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        <QuickFact
          label="Reference"
          value={
            reference ? (
              <span className="inline-flex items-center gap-1 font-mono">
                {reference}
                <CopyReferenceButton reference={reference} variant="ghost" compact />
              </span>
            ) : (
              "—"
            )
          }
        />
        <QuickFact label="Type" value={record.referenceType.name} />
        <QuickFact
          label={issuance === "IMPORTED" ? "Date issued" : "Generated"}
          value={formatDisplayDate(record.createdAt)}
        />
        <QuickFact label={issuance === "IMPORTED" ? "Imported by" : "Generated by"} value={name(record.createdByUserId) ?? "—"} />
        <QuickFact label="Department" value={record.department?.name ?? "—"} />
        <QuickFact label="Destination" value={record.destination?.name ?? "—"} />
        {record.category ? <QuickFact label="Category" value={record.category.name} /> : null}
        {record.submittedAt ? <QuickFact label="Submitted" value={formatDisplayDate(record.submittedAt)} /> : null}
        {record.decisionReference ? <QuickFact label="Decision ref." value={record.decisionReference} /> : null}
        {record.decisionDate ? <QuickFact label="Decision date" value={formatDisplayDate(record.decisionDate)} /> : null}
      </QuickFactsGroup>
    </QuickFacts>
  );

  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/registry/${record.id}`]: reference ?? "Draft" }}>
      <PageShell size="xl">
        <RecordShell band={band} rail={rail}>
          {issuance === "CANCELLED" || issuance === "VOIDED" ? (
            <p
              role="note"
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
            >
              {issuance === "VOIDED" ? "Voided" : "Cancelled"} on{" "}
              {record.issuance?.statusChangedAt ? formatDisplayDateTime(record.issuance.statusChangedAt) : "—"} by{" "}
              {name(record.issuance?.statusChangedByUserId ?? null) ?? "—"}: {record.issuance?.statusReason}. The number
              stays in the register and will not be issued again.
            </p>
          ) : null}

          <CalmCard icon={FileText} title="Description">
            {record.description ? (
              <p className="text-sm leading-relaxed whitespace-pre-line">{record.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No description recorded.</p>
            )}
          </CalmCard>

          <CalmCard
            icon={Landmark}
            title="Administrative particulars"
            action={editable ? { label: "Edit", href: `/registry/${record.id}/edit` } : undefined}
          >
            <DetailList columns={3}>
              <DetailItem label="Reference type" value={record.referenceType.name} />
              <DetailItem label="Department" value={record.department?.name} />
              <DetailItem label="Destination" value={record.destination?.name} />
              <DetailItem label="Category" value={record.category?.name} />
              <DetailItem label="Responsible officer" value={record.responsibleOfficer} />
              <DetailItem label="Administrative date" value={date(record.recordDate)} />
              <DetailItem label="Status" value={admin ? ADMIN_STATUS_LABELS[admin] : record.adminStatus} />
              <DetailItem label="Confidentiality" value={CONFIDENTIALITY_LABELS[coerceConfidentiality(record.confidentiality)]} />
              <DetailItem label="Tracking" value={TRACKING_MODE_LABELS[mode]} />
              {record.notes ? <DetailItem label="Administrative notes" value={record.notes} span="full" valueClassName="whitespace-pre-line" /> : null}
            </DetailList>
          </CalmCard>

          {tracking || hasSubmission || hasDecision ? (
            <CalmCard icon={Gavel} title="Submission and decision">
              {hasSubmission || hasDecision ? (
                <DetailList columns={3}>
                  <DetailItem label="Submission date" value={date(record.submittedAt)} />
                  <DetailItem label="Meeting date" value={date(record.meetingDate)} />
                  <DetailItem label="Agenda item" value={record.agendaItem} />
                  <DetailItem label="Decision date" value={date(record.decisionDate)} />
                  <DetailItem label="Decision reference" value={record.decisionReference} />
                  <DetailItem label="Minute number" value={record.minuteNumber} />
                  <DetailItem label="Outcome" value={outcome ? DECISION_OUTCOME_LABELS[outcome] : null} />
                  <DetailItem label="Follow-up date" value={date(record.followUpDate)} />
                  {record.conditions ? (
                    <DetailItem label="Conditions" value={record.conditions} span="full" valueClassName="whitespace-pre-line" />
                  ) : null}
                </DetailList>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nothing recorded yet. A reference being issued does not mean the matter has been submitted or decided.
                  {editable ? (
                    <>
                      {" "}
                      <Link className="text-primary" href={`/registry/${record.id}/edit`}>
                        Record submission or decision
                      </Link>
                    </>
                  ) : null}
                </p>
              )}
            </CalmCard>
          ) : null}

          {hasMoney ? (
            <CalmCard icon={Wallet} title="Financial implications">
              <DetailList columns={3}>
                <DetailItem label="Estimated" value={money(record.estimatedAmount)} />
                <DetailItem label="Approved" value={money(record.approvedAmount)} />
                <DetailItem label="Funding source" value={record.fundingSource} />
                <DetailItem label="Budget reference" value={record.budgetReference} />
              </DetailList>
              <p className="mt-3 text-xs text-muted-foreground">
                Recorded for reference only. Nothing here creates a payment or changes payroll.
              </p>
            </CalmCard>
          ) : null}

          <CalmCard icon={Hash} title="Numbering">
            <DetailList columns={3}>
              <DetailItem label="Sequence" value={record.issuance?.sequence.name ?? record.issuance?.sequence.sequenceCode} />
              <DetailItem
                label="Format used"
                value={
                  record.issuance?.schemeVersion
                    ? `v${record.issuance.schemeVersion.versionNumber} · ${record.issuance.schemeVersion.pattern}`
                    : issuance === "IMPORTED"
                      ? "Imported as written in the earlier register"
                      : null
                }
                valueClassName="font-mono text-xs"
              />
              <DetailItem label="Numbering period" value={record.issuance?.periodKey} />
              <DetailItem label="Sequence value" value={record.issuance?.sequenceValue?.toString()} />
              <DetailItem label="Issued" value={record.issuance ? formatDisplayDateTime(record.issuance.issuedAt) : null} />
              <DetailItem label="Record ID" value={record.id} valueClassName="font-mono text-xs" />
            </DetailList>
          </CalmCard>

          <CalmCard icon={History} title="Activity and history">
            {editable ? (
              <div className="mb-5">
                <AddUpdateForm recordId={record.id} />
              </div>
            ) : null}
            <ol className="space-y-3" aria-label="Activity">
              {record.activities.map((activity) => (
                <li key={activity.id} className="border-l-2 border-border pl-3 text-sm">
                  <p className="font-medium">
                    {activity.kind === "AMENDED" || activity.kind === "STATUS"
                      ? `${FIELD_LABELS[activity.field ?? ""] ?? activity.field ?? "Record"} changed`
                      : ACTIVITY_KIND_LABELS[activity.kind] ?? activity.kind}
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · {name(activity.userId) ?? "System"} · {formatDisplayDateTime(activity.createdAt)}
                    </span>
                  </p>
                  {activity.message ? <p className="mt-0.5 whitespace-pre-line">{activity.message}</p> : null}
                  {activity.kind === "AMENDED" || activity.kind === "STATUS" ? (
                    <div className="mt-1 grid gap-1 text-xs sm:grid-cols-2">
                      <p>
                        <span className="text-muted-foreground">Before: </span>
                        <span className="whitespace-pre-line">{activity.previousValue || "—"}</span>
                      </p>
                      <p>
                        <span className="text-muted-foreground">After: </span>
                        <span className="whitespace-pre-line">{activity.newValue || "—"}</span>
                      </p>
                    </div>
                  ) : null}
                  {activity.reason ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">Reason: {activity.reason}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </CalmCard>
        </RecordShell>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
