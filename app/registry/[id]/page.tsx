import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookMarked, FileText, Gavel, Hash, History, Landmark, Link2, Paperclip, Pencil, Settings2, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList, QuickFact, QuickFacts, QuickFactsGroup } from "@/src/components/record/detail";
import { RecordBand, RecordBandChip } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { CopyReferenceButton } from "@/src/modules/registry/components/copy-reference";
import { AddUpdateForm, ArchiveButton, CancelReferenceDialog } from "@/src/modules/registry/components/record-actions";
import {
  AttachmentsPanel,
  CorrectReferenceDialog,
  LegalHoldDialog,
  MoveToBinDialog,
  ReleaseReservationDialog,
  RestoreFromBinButton,
  SupersedeDialog,
  UseReservationDialog,
} from "@/src/modules/registry/components/record-lifecycle-actions";
import { getRegistryRecord } from "@/src/modules/registry/data/get-registry";
import { canEditRecord, canUseLinkTarget, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { RecordGovernanceCards } from "@/src/modules/registry/components/record-governance-cards";
import { RelatedRecordsPanel } from "@/src/modules/registry/components/registry-links-ui";
import { listRecordLinks } from "@/src/modules/registry/services/registry-links";
import {
  ACTIVITY_KIND_LABELS,
  APPROVAL_STATUS_LABELS,
  CONFIDENTIALITY_LABELS,
  DECISION_OUTCOME_LABELS,
  IMPLEMENTATION_STATUS_LABELS,
  ISSUANCE_STATUS_LABELS,
  LINK_TARGET_LABELS,
  LINK_TARGET_TYPES,
  REFERENCE_SOURCE_LABELS,
  TRACKING_MODE_LABELS,
  coerceApprovalStatus,
  coerceConfidentiality,
  coerceImplementationStatus,
  coerceOutcome,
  coerceSource,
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

function fileSize(bytes: number | null): string | null {
  if (!bytes) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Status values in the history read as their labels, not codes. */
function historyValue(field: string | null, value: string | null): string | null {
  if (!value) return value;
  if (field === "approvalStatus") return APPROVAL_STATUS_LABELS[coerceApprovalStatus(value) ?? "NOT_REQUIRED"] ?? value;
  if (field === "implementationStatus") return IMPLEMENTATION_STATUS_LABELS[coerceImplementationStatus(value) ?? "NOT_APPLICABLE"] ?? value;
  if (field === "confidentiality") return CONFIDENTIALITY_LABELS[coerceConfidentiality(value)];
  return value;
}

export default async function RegistryRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistryViewer(), params]);
  const record = await getRegistryRecord(viewer, id);
  if (!record) notFound();
  const links = await listRecordLinks(viewer, record.id);

  const mode = coerceTrackingMode(record.referenceType.trackingMode);
  const approval = coerceApprovalStatus(record.approvalStatus) ?? "NOT_REQUIRED";
  const implementation = coerceImplementationStatus(record.implementationStatus) ?? "NOT_APPLICABLE";
  const source = coerceSource(record.referenceSource) ?? "GENERATED";
  const deleted = Boolean(record.deletedAt);
  const outcome = coerceOutcome(record.outcome);
  const issuance = (record.issuanceStatus as IssuanceStatus) ?? "DRAFT";
  const editable = canEditRecord(viewer, record) && !deleted;
  const live = issuance === "ISSUED" || issuance === "REGISTERED" || issuance === "IMPORTED";
  const reference = record.referenceNumber;
  const name = (userId: string | null) => (userId ? record.names[userId] ?? "Former user" : null);

  const hasSubmission = Boolean(record.submittedAt || record.meetingDate || record.agendaItem);
  const hasDecision = Boolean(
    record.decisionDate || record.decisionReference || record.minuteNumber || record.outcome || record.conditions,
  );
  const hasMoney = Boolean(record.estimatedAmount || record.approvedAmount || record.fundingSource || record.budgetReference);
  const tracking = mode !== "NUMBERING_ONLY";

  // Governance actions sit in their own card, so the header keeps room
  // for the title (R1 follow-up: eight buttons squeezed it).
  const manageActions = deleted ? null : (
    <>
          {viewer.canCancel && live && reference ? (
            <CancelReferenceDialog recordId={record.id} reference={reference} />
          ) : null}
          {viewer.canCorrect && live && reference && !record.legalHold ? (
            source !== "GENERATED" && !record.issuance ? (
              <CorrectReferenceDialog recordId={record.id} reference={reference} version={record.version} />
            ) : issuance !== "IMPORTED" ? (
              <SupersedeDialog recordId={record.id} reference={reference} />
            ) : null
          ) : null}
          {viewer.canManage || viewer.canCancel ? <ArchiveButton recordId={record.id} archived={Boolean(record.archivedAt)} /> : null}
          {viewer.canLegalHold ? <LegalHoldDialog recordId={record.id} held={record.legalHold} /> : null}
          {viewer.canDelete ? (
            <MoveToBinDialog
              recordId={record.id}
              reference={reference ?? "this draft"}
              blocked={record.legalHold ? "Under legal hold: it cannot be deleted." : null}
              linkCount={links.length}
            />
          ) : null}
          {viewer.canDelete && !record.legalHold ? (
            <RemoveRecordButton kind="registryRecord" id={record.id} name={record.subject} label="Remove permanently" />
          ) : null}
    </>
  );

  const band = (
    <RecordBand
      title={record.subject}
      eyebrow={
        record.issuingAuthority ? `${record.referenceType.name} · issued by ${record.issuingAuthority.name}` : record.referenceType.name
      }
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
            tone={
              issuance === "ISSUED" || issuance === "REGISTERED"
                ? "success"
                : issuance === "CANCELLED" || issuance === "VOIDED"
                  ? "danger"
                  : issuance === "RESERVED"
                    ? "warning"
                    : "neutral"
            }
          />
          {approval !== "NOT_REQUIRED" ? <RecordBandChip label={APPROVAL_STATUS_LABELS[approval]} /> : null}
          {implementation !== "NOT_APPLICABLE" ? <RecordBandChip label={IMPLEMENTATION_STATUS_LABELS[implementation]} /> : null}
          {record.legalHold ? <RecordBandChip label="Legal hold" tone="warning" /> : null}
          {deleted ? <RecordBandChip label="In recycle bin" tone="danger" /> : null}
          {record.confidentiality !== "NORMAL" ? (
            <RecordBandChip label={CONFIDENTIALITY_LABELS[coerceConfidentiality(record.confidentiality)]} tone="warning" />
          ) : null}
          {record.archivedAt ? <RecordBandChip label="Archived" tone="neutral" /> : null}
        </>
      }
      actions={
        deleted ? (
          viewer.canRestore ? <RestoreFromBinButton recordId={record.id} /> : null
        ) : (
        <>
          {reference ? <CopyReferenceButton reference={reference} /> : null}
          {issuance === "RESERVED" && reference && (editable || viewer.canManage) ? (
            <UseReservationDialog
              recordId={record.id}
              reference={reference}
              until={record.reservedUntil ? formatDisplayDate(record.reservedUntil) : null}
            />
          ) : null}
          {issuance === "RESERVED" && reference ? <ReleaseReservationDialog recordId={record.id} reference={reference} /> : null}
          {editable && issuance !== "RESERVED" ? (
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/registry/${record.id}/edit`} />}>
              <Pencil />
              Edit particulars
            </Button>
          ) : null}
        </>
        )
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
        <QuickFact label="Source" value={REFERENCE_SOURCE_LABELS[source]} />
        {record.issuingAuthority ? <QuickFact label="Issued by" value={record.issuingAuthority.name} /> : null}
        <QuickFact label="Approval" value={APPROVAL_STATUS_LABELS[approval]} />
        <QuickFact
          label={source === "GENERATED" ? "Generated" : "Registered"}
          value={formatDisplayDate(record.createdAt)}
        />
        <QuickFact label={source === "GENERATED" ? "Generated by" : "Registered by"} value={name(record.createdByUserId) ?? "—"} />
        {record.recordDate ? <QuickFact label="Document date" value={formatDisplayDate(record.recordDate)} /> : null}
        <QuickFact label="Department" value={record.department?.name ?? "—"} />
        {record.destination ? <QuickFact label="Sent to" value={record.destination.name} /> : null}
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
          {deleted ? (
            <p role="note" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
              In the recycle bin since {record.deletedAt ? formatDisplayDateTime(record.deletedAt) : "—"} (deleted by{" "}
              {name(record.deletedByUserId) ?? "—"}): {record.deleteReason}. It is hidden from the register and search; its number stays
              retired.
            </p>
          ) : null}
          {record.legalHold ? (
            <p role="note" className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2.5 text-sm">
              Under legal hold since {record.legalHoldAt ? formatDisplayDate(record.legalHoldAt) : "—"} ({name(record.legalHoldByUserId) ?? "—"}):{" "}
              {record.legalHoldReason}. It cannot be deleted and its documents cannot be removed.
            </p>
          ) : null}
          {issuance === "RESERVED" ? (
            <p role="note" className="rounded-lg border border-warning/40 bg-warning-bg px-3 py-2.5 text-sm">
              Reserved{record.reservedUntil ? ` until ${formatDisplayDate(record.reservedUntil)}` : ""}. Use it when the document is ready; if it is
              not used in time it lapses and the number is retired.
            </p>
          ) : null}
          {record.supersededBy ? (
            <p role="note" className="rounded-lg border px-3 py-2.5 text-sm">
              Superseded by{" "}
              <Link className="font-mono font-medium text-primary hover:underline" href={`/registry/${record.supersededBy.id}`}>
                {record.supersededBy.referenceNumber}
              </Link>
              . This number stays in the register and will not be issued again.
            </p>
          ) : null}
          {record.supersedes.length > 0 ? (
            <p role="note" className="rounded-lg border px-3 py-2.5 text-sm">
              Replaces{" "}
              {record.supersedes.map((row, index) => (
                <span key={row.id}>
                  {index > 0 ? ", " : ""}
                  <Link className="font-mono font-medium text-primary hover:underline" href={`/registry/${row.id}`}>
                    {row.referenceNumber}
                  </Link>
                </span>
              ))}
              .
            </p>
          ) : null}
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
              <DetailItem label="Source" value={REFERENCE_SOURCE_LABELS[source]} />
              <DetailItem label="Issuing authority" value={record.issuingAuthority?.name ?? (source === "EXTERNAL" ? null : "This organisation")} />
              <DetailItem label="Originating department" value={record.department?.name} />
              <DetailItem label="Responsible department" value={record.responsibleDepartment?.name} />
              <DetailItem label="Sent to" value={record.destination?.name} />
              <DetailItem label="Category" value={record.category?.name} />
              <DetailItem label="Location" value={record.location?.name} />
              <DetailItem label="Branch" value={record.businessUnit?.name} />
              <DetailItem label="Responsible officer" value={record.responsibleOfficer} />
              <DetailItem label="Document date" value={date(record.recordDate)} />
              <DetailItem label="Approval status" value={APPROVAL_STATUS_LABELS[approval]} />
              <DetailItem label="Implementation" value={IMPLEMENTATION_STATUS_LABELS[implementation]} />
              {record.financialPeriod ? <DetailItem label="Financial year" value={record.financialPeriod} /> : null}
              {record.retentionClass ? <DetailItem label="Retention class" value={record.retentionClass} /> : null}
              {record.tags.length ? <DetailItem label="Tags" value={record.tags.join(", ")} span="full" /> : null}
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

          <CalmCard icon={Paperclip} title="Documents">
            <AttachmentsPanel
              recordId={record.id}
              canEdit={editable}
              legalHold={record.legalHold}
              attachments={record.attachments.map((attachment) => ({
                id: attachment.id,
                label: attachment.label,
                fileName: attachment.storedFile.fileName,
                size: fileSize(attachment.storedFile.fileSize),
                addedBy: name(attachment.addedByUserId),
                addedOn: formatDisplayDate(attachment.createdAt),
              }))}
            />
          </CalmCard>

          {!deleted ? (
            <RecordGovernanceCards
              viewer={viewer}
              recordId={record.id}
              recordKind={record.referenceType.recordKind}
              editable={editable}
              legalHold={record.legalHold}
            />
          ) : null}

          <CalmCard icon={Link2} title="Related records">
            <RelatedRecordsPanel
              recordId={record.id}
              canLink={editable}
              targetTypes={LINK_TARGET_TYPES.filter((type) => canUseLinkTarget(viewer, type)).map((type) => ({
                value: type,
                label: LINK_TARGET_LABELS[type],
              }))}
              rows={links.map((link) => ({
                linkId: link.linkId,
                direction: link.direction,
                relationLabel: link.relationLabel,
                typeLabel: link.typeLabel,
                label: link.target?.label ?? null,
                secondary: link.target?.secondary ?? null,
                href: link.target?.href ?? null,
                note: link.note,
                canUnlink: link.direction === "out" && editable && !record.legalHold,
              }))}
            />
          </CalmCard>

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
                      : source !== "GENERATED"
                        ? "Registered as written; not taken from a sequence here"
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

          {manageActions ? (
            <CalmCard icon={Settings2} title="Manage this reference">
              <div className="flex flex-wrap gap-2" data-testid="record-manage-actions">
                {manageActions}
              </div>
            </CalmCard>
          ) : null}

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
                  {activity.kind === "AMENDED" || activity.kind === "STATUS" || activity.kind === "CORRECTED" ? (
                    <div className="mt-1 grid gap-1 text-xs sm:grid-cols-2">
                      <p>
                        <span className="text-muted-foreground">Before: </span>
                        <span className="whitespace-pre-line">{historyValue(activity.field, activity.previousValue) || "—"}</span>
                      </p>
                      <p>
                        <span className="text-muted-foreground">After: </span>
                        <span className="whitespace-pre-line">{historyValue(activity.field, activity.newValue) || "—"}</span>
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
