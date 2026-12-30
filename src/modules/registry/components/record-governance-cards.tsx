import Link from "next/link";
import { RecordFunds } from "@/src/modules/registry/components/record-funds";
import { getFunds } from "@/src/modules/registry/services/registry-finance";
import { templatesFor } from "@/src/modules/registry/services/registry-templates";
import { CalendarDays, ClipboardCheck, Gavel, ListChecks, Mail, Plus, ScrollText, Wallet, FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { EditDetailsDialog, RecordActionsPanel, RecordReplyDialog } from "@/src/modules/registry/components/registry-governance-ui";
import { RequisitionPanel } from "@/src/modules/registry/components/requisition-panel";
import { getOrderContext } from "@/src/modules/inventory/data/get-order-context";
import { RequisitionRoute } from "@/src/modules/registry/components/requisition-route";
import { toRequisitionView } from "@/src/modules/registry/data/requisition-view";
import { getRequisition } from "@/src/modules/registry/services/registry-requisitions";
import type { KindFieldValues } from "@/src/modules/registry/components/registry-kind-fields";
import { ownerNames, toActionViews } from "@/src/modules/registry/data/governance-view";
import { canIssueType, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import {
  CORRESPONDENCE_CHANNEL_LABELS,
  CORRESPONDENCE_DIRECTION_LABELS,
  DECISION_CLASSIFICATION_LABELS,
  DECISION_OUTCOME_LABELS,
  MEETING_STATUS_LABELS,
  coerceChannel,
  coerceDirection,
  coerceMeetingStatus,
  coerceOutcome,
  coerceRecordKind,
  capabilityOn,
  kindOn,
} from "@/src/modules/registry/lib/registry-rules";
import {
  getRecordGovernance,
  kindRecordOptions,
  registryPeopleOptions,
  todayUtc,
} from "@/src/modules/registry/services/registry-governance";

function iso(value: Date | null | undefined): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

/**
 * Correspondence, meeting, decision and submission details plus the
 * actions of a reference (R3). Server component for the record page.
 */
export async function RecordGovernanceCards({
  viewer,
  recordId,
  recordKind,
  editable,
  legalHold,
}: {
  viewer: RegistryViewer;
  recordId: string;
  recordKind: string | null;
  editable: boolean;
  legalHold: boolean;
}) {
  const declared = coerceRecordKind(recordKind);
  // A switched-off kind shows as General (requisitions stay, so approvals in progress can finish).
  const kind = declared === "REQUISITION" || kindOn(viewer.settings, declared) ? declared : "GENERAL";
  const actionsOn = capabilityOn(viewer.settings, "actions");
  const canChange = editable && !legalHold;
  const governance = await getRecordGovernance(viewer, recordId, kind);
  const [people, departments, meetings, submissions, decisionTypes] = await Promise.all([
    canChange || governance.actions.some((row) => row.canManage) ? registryPeopleOptions(viewer.organizationId) : [],
    canChange
      ? prisma.department.findMany({ where: { organizationId: viewer.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } })
      : [],
    canChange && kind === "DECISION" ? kindRecordOptions(viewer, "MEETING") : [],
    canChange && kind === "DECISION" ? kindRecordOptions(viewer, "SUBMISSION") : [],
    kind === "MEETING" || kind === "SUBMISSION"
      ? prisma.registryReferenceType.findMany({
          where: { organizationId: viewer.organizationId, recordKind: "DECISION", isActive: true, sequenceId: { not: null } },
          select: { id: true, name: true, issuingDepartmentIds: true, issuingUserIds: true, isActive: true, sequenceId: true, issuerMode: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        })
      : [],
  ]);
  const actions = await toActionViews(viewer.organizationId, governance.actions);
  const [funds, record] = await Promise.all([
    getFunds(prisma, viewer.organizationId, recordId, viewer),
    prisma.registryRecord.findFirst({ where: { id: recordId, organizationId: viewer.organizationId }, select: { referenceTypeId: true } }),
  ]);
  const documents = record ? await templatesFor(viewer.organizationId, record.referenceTypeId) : [];
  const documentsCard =
    documents.length > 0 ? (
      <CalmCard icon={FileText} title="Documents">
        <ul className="space-y-1 text-sm" data-testid="record-documents">
          {documents.map((row) => (
            <li key={row.id}>
              <Link href={`/registry/${recordId}/document/${row.id}`} className="text-primary underline">
                {row.name}
              </Link>
            </li>
          ))}
        </ul>
      </CalmCard>
    ) : null;
  const fundsCard = funds ? (
    <CalmCard icon={Wallet} title="Funds">
      <RecordFunds recordId={recordId} funds={funds} canChange={canChange} />
    </CalmCard>
  ) : null;
  const options = {
    people,
    meetings: meetings.map((row) => ({ id: row.id, name: row.label })),
    submissions: submissions.map((row) => ({ id: row.id, name: row.label })),
  };
  const decisionType = viewer.canGenerate ? decisionTypes.find((type) => canIssueType(viewer, type)) : undefined;
  const today = iso(todayUtc());

  let details: React.ReactNode = null;
  if (kind === "CORRESPONDENCE") {
    const row = governance.correspondence;
    const direction = coerceDirection(row?.direction) ?? "INCOMING";
    const names = row?.assignedToUserId ? await ownerNames(viewer.organizationId, [row.assignedToUserId], []) : null;
    const values: KindFieldValues = row
      ? {
          direction: row.direction,
          channel: row.channel,
          counterpartName: row.counterpartName,
          counterpartOrganisation: row.counterpartOrganisation,
          theirReference: row.theirReference,
          theirDate: iso(row.theirDate),
          transmittedOn: iso(row.transmittedOn),
          responseRequired: row.responseRequired,
          responseDueDate: iso(row.responseDueDate),
          assignedToUserId: row.assignedToUserId,
        }
      : {};
    const overdue = Boolean(row?.responseRequired && !row.respondedAt && row.responseDueDate && iso(row.responseDueDate) < today);
    details = (
      <CalmCard icon={Mail} title="Correspondence">
        {row ? (
          <div className="space-y-4" data-testid="correspondence-details">
            <DetailList columns={3}>
              <DetailItem label="Direction" value={CORRESPONDENCE_DIRECTION_LABELS[direction]} />
              <DetailItem label={direction === "INCOMING" ? "From" : "To"} value={row.counterpartName} />
              <DetailItem label="Organisation" value={row.counterpartOrganisation} />
              <DetailItem label="Their reference" value={row.theirReference} />
              <DetailItem label="Dated" value={row.theirDate ? formatDisplayDate(row.theirDate) : null} />
              <DetailItem label={direction === "INCOMING" ? "Received" : "Sent"} value={row.transmittedOn ? formatDisplayDate(row.transmittedOn) : null} />
              <DetailItem label="How" value={CORRESPONDENCE_CHANNEL_LABELS[coerceChannel(row.channel)]} />
              <DetailItem
                label="Reply"
                value={
                  !row.responseRequired ? (
                    "Not needed"
                  ) : row.respondedAt ? (
                    <span>
                      Replied {formatDisplayDate(row.respondedAt)}
                      {row.responseRecord ? (
                        <>
                          {" "}
                          by{" "}
                          <Link href={`/registry/${row.responseRecord.id}`} className="font-mono text-primary hover:underline">
                            {row.responseRecord.referenceNumber ?? "Draft"}
                          </Link>
                        </>
                      ) : null}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      Due {row.responseDueDate ? formatDisplayDate(row.responseDueDate) : "—"}
                      {overdue ? <Badge variant="destructive">Overdue</Badge> : <Badge variant="outline">Awaiting reply</Badge>}
                    </span>
                  )
                }
              />
              <DetailItem label="Handled by" value={row.assignedToUserId ? names?.user.get(row.assignedToUserId) ?? "Former user" : null} />
            </DetailList>
            {canChange ? (
              <div className="flex flex-wrap gap-2">
                {row.responseRequired && !row.respondedAt ? <RecordReplyDialog recordId={recordId} today={today} /> : null}
                <EditDetailsDialog recordId={recordId} kind={kind} title="Correspondence details" values={values} options={options} />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">No correspondence details yet.</p>
            {canChange ? <EditDetailsDialog recordId={recordId} kind={kind} title="Correspondence details" values={values} options={options} /> : null}
          </div>
        )}
      </CalmCard>
    );
  } else if (kind === "MEETING" || kind === "SUBMISSION") {
    const row = governance.meeting;
    const values: KindFieldValues = row
      ? {
          bodyName: row.bodyName,
          meetingNumber: row.meetingNumber,
          meetingDate: iso(row.meetingDate),
          location: row.location,
          status: row.status,
          minutesConfirmedOn: iso(row.minutesConfirmedOn),
        }
      : {};
    const addHref = decisionType
      ? `/registry/new?type=${decisionType.id}&${kind === "MEETING" ? "meeting" : "submission"}=${recordId}`
      : null;
    details = (
      <>
        {kind === "MEETING" ? (
          <CalmCard icon={CalendarDays} title="Meeting">
            {row ? (
              <div className="space-y-4" data-testid="meeting-details">
                <DetailList columns={3}>
                  <DetailItem label="Body" value={row.bodyName} />
                  <DetailItem label="Meeting number" value={row.meetingNumber} />
                  <DetailItem label="Date" value={formatDisplayDate(row.meetingDate)} />
                  <DetailItem label="Where" value={row.location} />
                  <DetailItem label="Status" value={MEETING_STATUS_LABELS[coerceMeetingStatus(row.status)]} />
                  <DetailItem label="Minutes confirmed" value={row.minutesConfirmedOn ? formatDisplayDate(row.minutesConfirmedOn) : null} />
                </DetailList>
                {canChange ? <EditDetailsDialog recordId={recordId} kind={kind} title="Meeting details" values={values} options={options} /> : null}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">No meeting details yet.</p>
                {canChange ? <EditDetailsDialog recordId={recordId} kind={kind} title="Meeting details" values={values} options={options} /> : null}
              </div>
            )}
          </CalmCard>
        ) : null}
        <CalmCard icon={Gavel} title={kind === "MEETING" ? "Decisions taken" : "Decisions on this submission"}>
          <div className="space-y-3">
            {governance.decisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No decisions recorded yet.</p>
            ) : (
              <ul className="divide-y rounded-lg border" data-testid="meeting-decisions">
                {governance.decisions.map((decision) => {
                  const outcome = coerceOutcome(decision.outcome);
                  return (
                    <li key={decision.recordId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                      {decision.agendaOrder != null ? <span className="text-xs text-muted-foreground">Item {decision.agendaOrder}</span> : null}
                      <Link href={`/registry/${decision.recordId}`} className="font-mono font-medium text-primary hover:underline">
                        {decision.reference}
                      </Link>
                      <span className="min-w-0 flex-1 truncate">{decision.subject}</span>
                      <Badge variant="outline">{DECISION_CLASSIFICATION_LABELS[decision.classification]}</Badge>
                      {outcome ? <Badge variant="secondary">{DECISION_OUTCOME_LABELS[outcome]}</Badge> : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {addHref ? (
              <Button nativeButton={false} size="sm" variant="secondary" render={<Link href={addHref} />}>
                <Plus />
                Add decision
              </Button>
            ) : null}
          </div>
        </CalmCard>
      </>
    );
  } else if (kind === "REQUISITION") {
    const requisition = await getRequisition(viewer, recordId, viewer);
    const orderContext = requisition ? await getOrderContext(requisition) : null;
    details = (
      <>
      <CalmCard icon={ClipboardCheck} title="Requisition">
        {requisition ? (
          <RequisitionPanel view={toRequisitionView(requisition)} {...orderContext} />
        ) : (
          <p className="text-sm text-muted-foreground">No requisition details: this reference was issued before its type became a requisition.</p>
        )}
      </CalmCard>
      {requisition ? <RequisitionRoute detail={requisition} /> : null}
      </>
    );
  } else if (kind === "DECISION") {
    const row = governance.decision;
    const values: KindFieldValues = row
      ? {
          meetingRecordId: row.meetingRecordId,
          submissionRecordId: row.submissionRecordId,
          classification: row.classification,
          agendaOrder: row.agendaOrder != null ? String(row.agendaOrder) : "",
        }
      : {};
    details = (
      <CalmCard icon={ScrollText} title="Decision">
        <div className="space-y-4" data-testid="decision-details">
          {row ? (
            <DetailList columns={2}>
              <DetailItem
                label="Taken at"
                value={row.meeting ? <Link href={`/registry/${row.meeting.id}`} className="text-primary hover:underline">{row.meeting.label}</Link> : row.meetingRecordId ? "A meeting you do not have access to" : null}
              />
              <DetailItem
                label="On submission"
                value={row.submission ? <Link href={`/registry/${row.submission.id}`} className="text-primary hover:underline">{row.submission.label}</Link> : row.submissionRecordId ? "A submission you do not have access to" : null}
              />
              <DetailItem label="Put to the meeting" value={DECISION_CLASSIFICATION_LABELS[row.classification]} />
              <DetailItem label="Agenda item" value={row.agendaOrder != null ? String(row.agendaOrder) : null} />
            </DetailList>
          ) : (
            <p className="text-sm text-muted-foreground">Not tied to a meeting yet.</p>
          )}
          {canChange ? <EditDetailsDialog recordId={recordId} kind={kind} title="Decision details" values={values} options={options} /> : null}
        </div>
      </CalmCard>
    );
  }

  return (
    <>
      {details}
      {fundsCard}
      {documentsCard}
      {actionsOn ? (
        <CalmCard icon={ListChecks} title="Actions">
          <RecordActionsPanel
            recordId={recordId}
            actions={actions}
            canAdd={canChange}
            people={people}
            departments={departments}
          />
        </CalmCard>
      ) : null}
    </>
  );
}
