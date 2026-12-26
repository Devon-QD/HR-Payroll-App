import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { ArrowDown, CheckCircle2, Download, Info, PenLine } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { signPolicy } from "@/src/modules/signoff/actions/manage-policies";
import {
  NewVersionDrawer,
  PolicyDetailsDrawer,
} from "@/src/modules/signoff/components/policy-forms";
import { AcknowledgeForm, AskQuestion, CheckList, QuestionList } from "@/src/modules/signoff/components/policy-reader";
import { SignDialog } from "@/src/modules/signoff/components/sign-dialog";
import { DeletePolicyButton, PolicyAdminButtons, STATE_BADGE } from "@/src/modules/signoff/components/sign-off-lists";
import { getPolicyDetail } from "@/src/modules/signoff/data/get-sign-off";
import { ACTION_BUTTON, doneLabel, MODE_LABEL, stepsFor } from "@/src/modules/signoff/lib/policy-modes";
import { PolicySteps } from "@/src/modules/signoff/components/policy-steps";
import {
  SIGN_OFF_STATE_LABEL,
  signedPercent,
} from "@/src/modules/signoff/lib/sign-off";

export const metadata: Metadata = { title: "Policy" };
export const dynamic = "force-dynamic";

export default async function PolicyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, capabilities] = await Promise.all([
    params,
    requireAuthenticatedCapabilities(),
  ]);
  const policy = await getPolicyDetail(id, capabilities);
  if (!policy) notFound();
  const organizationId = await getSessionOrganizationId();
  const deletionAllowed = organizationId ? await isRecordDeletionAllowed(organizationId) : false;

  const current = policy.versions[0]!;
  const fileHref = `/announcements/policies/${policy.id}/file?version=${current.version}`;
  const signedCount = policy.roster.filter((r) => r.state === "signed").length;
  const waitingCount = policy.roster.filter((r) => (r.state === "waiting" || r.state === "overdue") && !r.questionOpen).length;
  const mine = policy.mine;
  const canSign = Boolean(
    mine && (mine.state === "waiting" || mine.state === "overdue") && policy.status === "ACTIVE",
  );
  const steps = stepsFor(policy.mode, { questions: policy.quiz.length, passMark: policy.passMark, verifyBy: policy.verifyBy });
  const signDialog = (trigger?: ReactElement) =>
    mine ? (
      <SignDialog
        title={`Sign ${policy.title}`}
        subject={`Version ${current.version}${current.changeNote ? ` · ${current.changeNote}` : ""}`}
        documentHref={`${fileHref}&inline=1`}
        agreement={policy.statement}
        expectedName={mine.expectedName}
        fields={{ id: policy.id, version: String(current.version) }}
        action={signPolicy}
        trigger={trigger}
      />
    ) : null;
  const facts = [
    policy.reference,
    policy.category,
    policy.departmentName ? `Responsible: ${policy.departmentName}` : null,
    policy.contactName ? `Questions: ${policy.contactName}` : null,
    current.effectiveOn ? `Applies from ${formatDisplayDate(current.effectiveOn)}` : null,
    policy.reviewOn ? `Review on ${formatDisplayDate(policy.reviewOn)}` : null,
  ].filter(Boolean);

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{ [`/announcements/policies/${policy.id}`]: policy.title }}
    >
      <PageShell size="lg">
        <PageHeader
          title={policy.title}
          description={
            policy.summary ??
            `Version ${policy.currentVersion} · for ${policy.audience.toLowerCase()}`
          }
          actions={
            policy.isAdmin && policy.audienceOptions ? (
              <div className="flex flex-wrap gap-2">
                {policy.status === "ACTIVE" ? (
                  <NewVersionDrawer
                    policyId={policy.id}
                    nextVersion={policy.currentVersion + 1}
                    current={{ mode: policy.mode, quiz: policy.quizDraft, passMark: policy.passMark, verifyBy: policy.verifyBy }}
                    doneCount={policy.roster.filter((r) => r.state === "signed" || r.state === "checking").length}
                  />
                ) : null}
                <PolicyDetailsDrawer
                  options={policy.audienceOptions}
                  today={policy.today}
                  policy={{
                    id: policy.id,
                    title: policy.title,
                    summary: policy.summary,
                    audienceKind: policy.audienceKind,
                    audienceIds: policy.audienceIds,
                    signBy: policy.signBy,
                    required: policy.required,
                    reference: policy.reference,
                    category: policy.category,
                    departmentId: policy.departmentId,
                    contactUserId: policy.contactUserId,
                    reviewOn: policy.reviewOn,
                  }}
                />
              </div>
            ) : null
          }
        />

        {facts.length ? <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p> : null}

        {policy.checks.length ? (
          <PageSection aria-labelledby="policy-checks" className="space-y-3">
            <SectionHeading id="policy-checks">To check · {policy.checks.length}</SectionHeading>
            <CheckList checks={policy.checks} />
          </PageSection>
        ) : null}

        {policy.questions.length ? (
          <PageSection aria-labelledby="questions" className="space-y-3">
            <SectionHeading id="questions">Questions</SectionHeading>
            <QuestionList questions={policy.questions} />
          </PageSection>
        ) : null}

        {mine ? (
          <PageSection aria-label="Your part" className="space-y-3">
            {mine.returnNote ? <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">Sent back to you: {mine.returnNote}</p> : null}
            {mine.state === "signed" || mine.state === "checking" ? (
              <p
                className="flex flex-wrap items-center gap-2 text-sm text-success"
                data-testid="policy-signed-note"
              >
                <CheckCircle2 className="size-4" aria-hidden />
                {mine.signedMode === "SIGN"
                  ? `You signed version ${mine.signedVersion} as “${mine.signedName}” on ${formatDisplayDate(mine.signedAt!)}.`
                  : `${doneLabel(mine.signedMode)}, version ${mine.signedVersion}, on ${formatDisplayDate(mine.signedAt!)}.`}
                {mine.state === "checking" ? <span className="text-muted-foreground">Still to be checked.</span> : null}
                <a href={`/announcements/policies/${policy.id}/record/${mine.signatureId}`} className="text-primary hover:underline">See the record</a>
              </p>
            ) : canSign ? (
              <div
                className={`space-y-3 rounded-xl border p-4 ${mine.state === "overdue" ? "border-destructive/40 bg-destructive/5" : "border-primary/30 bg-primary/5"}`}
                data-testid="policy-sign-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-heading">What you need to do</h2>
                  <span className="flex flex-wrap items-center gap-2 text-sm">
                    {mine.due ? (
                      <span className={mine.state === "overdue" ? "font-medium text-destructive" : "text-muted-foreground"}>
                        {mine.state === "overdue" ? "Was due" : "Finish by"} {formatDisplayDate(mine.due)}
                      </span>
                    ) : null}
                    <Badge variant={mine.state === "overdue" ? "destructive" : mine.optional ? "secondary" : "warning"}>
                      {mine.state === "overdue" ? "Overdue" : mine.optional ? "Optional" : "To do"}
                    </Badge>
                  </span>
                </div>
                {mine.questionOpen ? (
                  <p className="text-sm">You asked a question about this policy. You can finish it once you have the answer.</p>
                ) : (
                  <>
                    {mine.signedVersion && mine.signedVersion < current.version ? (
                      <p className="text-sm">This policy changed since you did version {mine.signedVersion}. Please do version {current.version}.</p>
                    ) : mine.signedVersion ? (
                      <p className="text-sm">You are asked to do this policy again.</p>
                    ) : null}
                    <PolicySteps steps={steps} />
                    <div className="flex flex-wrap gap-2">
                      {policy.mode === "SIGN" ? signDialog() : (
                        <Button nativeButton={false} render={<a href="#policy-action" />} data-testid="go-to-policy-action">
                          <ArrowDown />
                          {policy.mode === "QUIZ" ? "Go to the questions" : `Go to ${ACTION_BUTTON[policy.mode]}`}
                        </Button>
                      )}
                      <AskQuestion policyId={policy.id} contactName={policy.contactName} />
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </PageSection>
        ) : null}

        {!mine && policy.mode === "INFO" && policy.status === "ACTIVE" ? (
          <p className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm" data-testid="policy-info-note">
            <Info className="size-4 text-muted-foreground" aria-hidden />
            For your information. Nothing is asked of you.
          </p>
        ) : null}

        {policy.status === "ARCHIVED" ? (
          <p className="text-sm text-muted-foreground">
            This policy is archived: nobody is asked to do it, and records are
            kept.
          </p>
        ) : null}

        <PageSection aria-labelledby="policy-document" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SectionHeading id="policy-document">
              Version {current.version}
            </SectionHeading>
            <Button
              nativeButton={false}
              variant="ghost"
              size="sm"
              render={<a href={fileHref} />}
            >
              <Download />
              Download PDF
            </Button>
          </div>
          <iframe
            src={`${fileHref}&inline=1`}
            title={`${policy.title}, version ${current.version}`}
            className="h-[70vh] min-h-96 w-full rounded-lg border border-border bg-card"
            data-testid="policy-viewer"
          />
          {canSign && mine && !mine.questionOpen && policy.mode !== "INFO" ? (
            <div id="policy-action" className="scroll-mt-24 space-y-2">
              <h2 className="text-base font-semibold text-heading">Finished reading?</h2>
              {policy.mode === "SIGN" ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
                  <p className="text-sm">Sign it to say you agree to follow it. You will type your full name.</p>
                  {signDialog(<Button type="button" data-testid="open-sign-dialog-below"><PenLine />Sign</Button>)}
                </div>
              ) : (
                <AcknowledgeForm key={current.version} policyId={policy.id} version={current.version} mode={policy.mode} statement={policy.statement} quiz={policy.quiz} passMark={policy.passMark} />
              )}
            </div>
          ) : null}
        </PageSection>

        {policy.isAdmin && policy.mode !== "INFO" ? (
          <PageSection aria-labelledby="policy-roster" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionHeading id="policy-roster">
                Done {signedCount} of {policy.roster.length} ·{" "}
                {signedPercent(signedCount, policy.roster.length)}%
              </SectionHeading>
              <PolicyAdminButtons
                policyId={policy.id}
                archived={policy.status === "ARCHIVED"}
                waiting={waitingCount}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {MODE_LABEL[policy.mode]} · for {policy.audience.toLowerCase()}
              {policy.required ? "" : " · optional"}
              {policy.signBy
                ? ` · by ${formatDisplayDate(policy.signBy)}`
                : ""}
              . Version {policy.baselineVersion} or later counts.
            </p>
            <details className="rounded-lg border border-border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium">What staff are asked to do</summary>
              <PolicySteps steps={steps} className="mt-2" />
            </details>
            {policy.roster.length ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="phone-cards w-full text-sm" data-testid="policy-roster">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Department</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Done</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {policy.roster.map((row) => (
                      <tr key={row.employeeId}>
                        <td className="px-3 py-2 font-medium text-heading">
                          {row.name}
                        </td>
                        <td data-label="Department" className="px-3 py-2 text-muted-foreground">
                          {row.department ?? "—"}
                        </td>
                        <td data-label="Status" className="px-3 py-2">
                          <Badge variant={STATE_BADGE[row.state]}>
                            {SIGN_OFF_STATE_LABEL[row.state]}
                          </Badge>
                          {row.questionOpen ? <Badge variant="warning" className="ml-1">Question asked</Badge> : null}
                        </td>
                        <td data-label="Done" className="px-3 py-2 text-muted-foreground">
                          {row.signedAt ? (
                            <a href={`/announcements/policies/${policy.id}/record/${row.signatureId}`} className="hover:underline">
                              {`Version ${row.signedVersion} · ${formatDisplayDate(row.signedAt)}`}
                            </a>
                          ) : "—"}
                          {row.score ? ` · ${row.score} right` : ""}
                          {row.failedTries ? ` · ${row.failedTries} ${row.failedTries === 1 ? "try" : "tries"} not passed` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Nobody is in this group right now.
              </p>
            )}
          </PageSection>
        ) : null}

        <PageSection aria-labelledby="policy-versions" className="space-y-3">
          <SectionHeading id="policy-versions">Versions</SectionHeading>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {policy.versions.map((v) => (
              <li
                key={v.version}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-heading">
                    Version {v.version}
                    {v.version > 1 && !v.asksAgain ? (
                      <span className="font-normal text-muted-foreground">
                        {" "}
                        · small correction
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {formatDisplayDate(v.publishedAt)} · {MODE_LABEL[v.mode]}
                    {v.changeNote ? ` · ${v.changeNote}` : ""}
                    {policy.isAdmin
                      ? ` · fingerprint ${v.sha256.slice(0, 12)}…`
                      : ""}
                  </span>
                </span>
                <a
                  href={`/announcements/policies/${policy.id}/file?version=${v.version}`}
                  className="text-sm text-primary hover:underline"
                >
                  {v.fileName}
                </a>
              </li>
            ))}
          </ul>
        </PageSection>
        {policy.isAdmin && policy.mode === "INFO" ? <PolicyAdminButtons policyId={policy.id} archived={policy.status === "ARCHIVED"} waiting={0} /> : null}
        {policy.isAdmin && deletionAllowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <DeletePolicyButton policyId={policy.id} title={policy.title} signed={signedCount} />
          </div>
        ) : null}
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
