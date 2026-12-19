import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AlertTriangle, EyeOff, Lock, Paperclip, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  AddEntryForm,
  AppealDecisionForm,
  AppealForm,
  CaseEntryBody,
  DeleteCaseForm,
  EditCaseDrawer,
  HandlerForm,
  NotifyEmployeeForm,
  OutcomeForm,
  StageForm,
} from "@/src/modules/cases/components/case-forms";
import { getCaseDetail } from "@/src/modules/cases/data/get-cases";
import {
  APPEAL_RESULT_LABEL,
  APPEAL_WINDOW_DAYS,
  canRecordOutcome,
  CASE_OUTCOME_LABEL,
  CASE_STAGE_LABEL,
  CASE_STAGE_ORDER,
  CASE_STAGE_TONE,
  CASE_TYPE_LABEL,
  CLOSED_CASE_EDIT_REASON,
  isOpen,
  nextStages,
  SEVERITY_LABEL,
  type CaseEntryKind,
  type CaseSeverity,
} from "@/src/modules/cases/lib/case-rules";

export const metadata: Metadata = { title: "Case" };
export const dynamic = "force-dynamic";

const BADGE = { info: "info", warning: "warning", success: "success", neutral: "secondary" } as const;
const ENTRY_LABEL: Record<CaseEntryKind, string> = {
  NOTE: "Note",
  MEETING: "Meeting",
  STAGE: "Stage",
  OUTCOME: "Outcome",
  APPEAL: "Appeal",
  DOCUMENT: "Document",
  EMPLOYEE: "From the employee",
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-heading">{children}</dd>
    </div>
  );
}

function Panel({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" data-testid={testId}>
      <h2 className="text-sm font-semibold text-heading">{title}</h2>
      {children}
    </section>
  );
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities] = await Promise.all([params, requireAuthenticatedCapabilities()]);
  const item = await getCaseDetail(id, capabilities);
  if (!item) notFound();
  const organizationId = await getSessionOrganizationId();
  const deletionAllowed = organizationId ? await isRecordDeletionAllowed(organizationId) : false;
  const manager = item.role === "manager";
  const open = isOpen(item.stage);
  const stages = nextStages(item.stage);
  const reached = item.stage === "WITHDRAWN" ? -1 : CASE_STAGE_ORDER.indexOf(item.stage);

  return (
    <BreadcrumbLabelOverridesProvider labels={{ [`/cases/${item.id}`]: item.caseNumber }}>
      <PageShell size="lg">
        <PageHeader
          title={item.summary}
          description={`${item.caseNumber} · ${CASE_TYPE_LABEL[item.type]} · ${item.category}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {item.canEditDetails ? (
                <EditCaseDrawer
                  caseId={item.id}
                  type={item.type}
                  staff={item.staff}
                  today={item.today}
                  viewerEmployeeId={capabilities.employeeId}
                  canChangePerson={item.canChangePerson}
                  current={{
                    employeeId: item.employeeId,
                    employeeName: item.employeeName,
                    respondentEmployeeId: item.respondentEmployeeId,
                    category: item.category,
                    severity: item.severity,
                    summary: item.summary,
                    details: item.details,
                    incidentDate: item.incidentDate,
                  }}
                />
              ) : null}
              <Badge variant={BADGE[CASE_STAGE_TONE[item.stage]]}>{CASE_STAGE_LABEL[item.stage]}</Badge>
            </div>
          }
        />

        {manager ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3.5" aria-hidden />
            Confidential. Private notes are never shown to the employee; only entries marked shared are.
          </p>
        ) : null}

        <ol className="flex flex-wrap gap-1.5 text-xs" aria-label="Case progress" data-testid="case-progress">
          {CASE_STAGE_ORDER.map((stage, index) => (
            <li
              key={stage}
              aria-current={stage === item.stage ? "step" : undefined}
              className={cn(
                "rounded-full px-2.5 py-1",
                stage === item.stage ? "bg-primary font-medium text-primary-foreground" : index < reached ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
              )}
            >
              {CASE_STAGE_LABEL[stage]}
            </li>
          ))}
          {item.stage === "WITHDRAWN" ? <li className="rounded-full bg-muted px-2.5 py-1 font-medium">Withdrawn</li> : null}
        </ol>

        {manager && item.otherLiveWarnings.length ? (
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-warning-ink" role="note">
            <AlertTriangle className="size-4" aria-hidden />
            {item.employeeName} has {item.otherLiveWarnings.length === 1 ? "a live warning" : `${item.otherLiveWarnings.length} live warnings`}:
            {item.otherLiveWarnings.map((w) => (
              <a key={w.id} href={`/cases/${w.id}`} className="underline">
                {CASE_OUTCOME_LABEL[w.outcome]} until {formatDisplayDate(w.warningExpiresOn)}
              </a>
            ))}
          </p>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-6">
            <PageSection aria-labelledby="case-facts" className="space-y-4">
              <SectionHeading id="case-facts">Details</SectionHeading>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-testid="case-facts">
                <Fact label={item.type === "DISCIPLINARY" ? "Employee" : "Raised by"}>{item.employeeName}</Fact>
                {manager && item.respondentName ? (
                  <Fact label="About">
                    <span className="inline-flex items-center gap-1">
                      {item.respondentName}
                      <EyeOff className="size-3.5 text-muted-foreground" aria-label="Not told" />
                    </span>
                  </Fact>
                ) : null}
                {item.severity ? <Fact label="How serious">{SEVERITY_LABEL[item.severity as CaseSeverity] ?? item.severity}</Fact> : null}
                {item.incidentDate ? <Fact label="When it happened">{formatDisplayDate(item.incidentDate)}</Fact> : null}
                <Fact label="Opened">{formatDisplayDate(item.openedAt)}</Fact>
                {item.hearingAt ? <Fact label="Hearing">{formatDisplayDateTime(item.hearingAt)}</Fact> : null}
                {manager ? <Fact label="Handled by">{item.handlerName ?? "Nobody yet"}</Fact> : null}
                {manager && item.type === "DISCIPLINARY" ? (
                  <Fact label="Employee told">{item.employeeNotifiedAt ? formatDisplayDate(item.employeeNotifiedAt) : "Not yet"}</Fact>
                ) : null}
              </dl>
              {manager || item.type === "GRIEVANCE" ? <p className="whitespace-pre-line text-sm leading-relaxed">{item.details}</p> : null}
              {manager && !item.canEditDetails ? (
                <p className="flex items-start gap-2 text-xs text-muted-foreground" data-testid="case-edit-closed">
                  <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  {CLOSED_CASE_EDIT_REASON}
                </p>
              ) : null}
            </PageSection>

            {item.outcome ? (
              <PageSection aria-labelledby="case-outcome" className="space-y-2" data-testid="case-outcome">
                <SectionHeading id="case-outcome">Outcome</SectionHeading>
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-heading">
                  {CASE_OUTCOME_LABEL[item.outcome]}
                  {item.liveWarning && item.warningExpiresOn ? <Badge variant="warning">Live until {formatDisplayDate(item.warningExpiresOn)}</Badge> : null}
                </p>
                {item.outcomeNote ? <p className="whitespace-pre-line text-sm">{item.outcomeNote}</p> : null}
                {item.appealResult ? (
                  <p className="text-sm">
                    <span className="font-medium">Appeal: {APPEAL_RESULT_LABEL[item.appealResult]}.</span> {item.appealNote}
                  </p>
                ) : item.stage === "APPEAL" ? (
                  <p className="text-sm text-muted-foreground">Appealed on {formatDisplayDate(item.appealedAt!)}. Waiting for the appeal decision.</p>
                ) : null}
              </PageSection>
            ) : null}

            <PageSection aria-labelledby="case-timeline" className="space-y-3">
              <SectionHeading id="case-timeline">Timeline</SectionHeading>
              {item.entries.length ? (
                <ol className="space-y-3" data-testid="case-timeline">
                  {item.entries.map((entry) => (
                    <li key={entry.id} className="rounded-lg border border-border px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="font-medium text-heading">{ENTRY_LABEL[entry.kind]}</span>
                        <span>{formatDisplayDate(entry.occurredAt)}</span>
                        {entry.authorName ? <span>· {entry.authorName}</span> : null}
                        {manager ? (
                          entry.sharedWithEmployee ? (
                            <Badge variant="outline" className="ml-auto">
                              <Users aria-hidden />
                              Shared
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="ml-auto">
                              <Lock aria-hidden />
                              HR only
                            </Badge>
                          )
                        ) : null}
                      </div>
                      <CaseEntryBody
                        caseId={item.id}
                        entryId={entry.id}
                        body={entry.body}
                        canEdit={entry.canEdit}
                        editedLabel={entry.editedAt ? `Edited ${formatDisplayDate(entry.editedAt)}` : null}
                      />
                      {entry.fileName ? (
                        <a href={`/cases/${item.id}/files/${entry.id}`} className="mt-1 inline-flex items-center gap-1 text-sm text-primary hover:underline">
                          <Paperclip className="size-3.5" aria-hidden />
                          {entry.fileName}
                        </a>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing yet.</p>
              )}
            </PageSection>

            {open || manager ? (
              <PageSection aria-labelledby="case-add" className="space-y-3">
                <SectionHeading id="case-add">{manager ? "Add to the timeline" : "Message HR"}</SectionHeading>
                <AddEntryForm caseId={item.id} role={item.role} today={item.today} />
              </PageSection>
            ) : null}
          </div>

          <aside className="space-y-4" aria-label="Case actions">
            {manager ? (
              <>
                <Panel title="Handler">
                  <HandlerForm caseId={item.id} handlers={item.handlers} current={item.handlerUserId} />
                </Panel>
                {item.type === "DISCIPLINARY" && !item.employeeNotifiedAt && open ? (
                  <Panel title="Tell the employee" testId="case-notify">
                    <NotifyEmployeeForm caseId={item.id} />
                  </Panel>
                ) : null}
                {stages.length ? (
                  <Panel title="Stage">
                    <StageForm caseId={item.id} stages={stages} notified={Boolean(item.employeeNotifiedAt)} />
                  </Panel>
                ) : null}
                {canRecordOutcome(item.stage) ? (
                  <Panel title="Outcome">
                    <OutcomeForm caseId={item.id} type={item.type} today={item.today} />
                  </Panel>
                ) : null}
                {item.stage === "OUTCOME" ? (
                  <Panel title="Appeal">
                    <AppealForm caseId={item.id} role="manager" />
                  </Panel>
                ) : null}
                {deletionAllowed ? (
                  <Panel title="Made in error?">
                    <DeleteCaseForm caseId={item.id} caseNumber={item.caseNumber} />
                  </Panel>
                ) : null}
                {item.stage === "APPEAL" ? (
                  <Panel title="Appeal decision">
                    {item.appealReason ? <p className="text-sm text-muted-foreground">“{item.appealReason}”</p> : null}
                    <AppealDecisionForm caseId={item.id} type={item.type} />
                  </Panel>
                ) : null}
              </>
            ) : item.canAppeal ? (
              <Panel title="Appeal">
                <p className="text-sm text-muted-foreground">You can appeal within {APPEAL_WINDOW_DAYS} days of the decision.</p>
                <AppealForm caseId={item.id} role="employee" />
              </Panel>
            ) : (
              <Panel title="Confidential">
                <p className="text-sm text-muted-foreground">Only HR sees this case. Your manager and anyone named in it do not.</p>
              </Panel>
            )}
            {!manager && item.canDelete && deletionAllowed ? (
              <Panel title="Made in error?" testId="case-delete-own">
                <p className="text-sm text-muted-foreground">You raised this case, so you can delete it.</p>
                <DeleteCaseForm caseId={item.id} caseNumber={item.caseNumber} />
              </Panel>
            ) : null}
          </aside>
        </div>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
