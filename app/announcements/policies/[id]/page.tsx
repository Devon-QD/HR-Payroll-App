import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Download } from "lucide-react";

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
import { SignDialog } from "@/src/modules/signoff/components/sign-dialog";
import { DeletePolicyButton, PolicyAdminButtons } from "@/src/modules/signoff/components/sign-off-lists";
import { getPolicyDetail } from "@/src/modules/signoff/data/get-sign-off";
import {
  SIGN_OFF_STATE_LABEL,
  signedPercent,
} from "@/src/modules/signoff/lib/sign-off";

export const metadata: Metadata = { title: "Policy" };
export const dynamic = "force-dynamic";

const STATE_BADGE = {
  signed: "success",
  waiting: "secondary",
  overdue: "destructive",
} as const;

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
  const waitingCount = policy.roster.length - signedCount;
  const mine = policy.mine;
  const canSign = Boolean(
    mine && mine.state !== "signed" && policy.status === "ACTIVE",
  );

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
                  }}
                />
              </div>
            ) : null
          }
        />

        {mine ? (
          <PageSection aria-label="Your signature" className="space-y-3">
            {mine.state === "signed" ? (
              <p
                className="flex items-center gap-2 text-sm text-success"
                data-testid="policy-signed-note"
              >
                <CheckCircle2 className="size-4" aria-hidden />
                You signed version {mine.signedVersion} as “{mine.signedName}”
                on {formatDisplayDate(mine.signedAt!)}.
              </p>
            ) : canSign ? (
              <div
                className="flex flex-wrap items-center justify-between gap-3"
                data-testid="policy-sign-panel"
              >
                <p className="text-sm">
                  {mine.signedVersion
                    ? `This policy changed since you signed version ${mine.signedVersion}. Please read version ${current.version} and sign again.`
                    : "Please read the policy below, then sign it."}
                  {policy.signBy ? (
                    <span
                      className={
                        mine.state === "overdue"
                          ? "font-medium text-destructive"
                          : "text-muted-foreground"
                      }
                    >
                      {" "}
                      Sign by {formatDisplayDate(policy.signBy)}.
                    </span>
                  ) : null}
                </p>
                <SignDialog
                  title={`Sign ${policy.title}`}
                  subject={`Version ${current.version}${current.changeNote ? ` · ${current.changeNote}` : ""}`}
                  documentHref={`${fileHref}&inline=1`}
                  agreement={`I have read ${policy.title} (version ${current.version}) and I agree to follow it.`}
                  expectedName={mine.expectedName}
                  fields={{ id: policy.id, version: String(current.version) }}
                  action={signPolicy}
                />
              </div>
            ) : null}
          </PageSection>
        ) : null}

        {policy.status === "ARCHIVED" ? (
          <p className="text-sm text-muted-foreground">
            This policy is archived: nobody is asked to sign it, and signatures
            are kept.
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
        </PageSection>

        {policy.isAdmin ? (
          <PageSection aria-labelledby="policy-roster" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionHeading id="policy-roster">
                Signed {signedCount} of {policy.roster.length} ·{" "}
                {signedPercent(signedCount, policy.roster.length)}%
              </SectionHeading>
              <PolicyAdminButtons
                policyId={policy.id}
                archived={policy.status === "ARCHIVED"}
                waiting={waitingCount}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              For {policy.audience.toLowerCase()}
              {policy.signBy
                ? ` · sign by ${formatDisplayDate(policy.signBy)}`
                : ""}
              . Signatures of version {policy.baselineVersion} or later count.
            </p>
            {policy.roster.length ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-sm" data-testid="policy-roster">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium">Department</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Signed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {policy.roster.map((row) => (
                      <tr key={row.employeeId}>
                        <td className="px-3 py-2 font-medium text-heading">
                          {row.name}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {row.department ?? "—"}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant={STATE_BADGE[row.state]}>
                            {SIGN_OFF_STATE_LABEL[row.state]}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {row.signedAt
                            ? `Version ${row.signedVersion} · ${formatDisplayDate(row.signedAt)}`
                            : "—"}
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
                    {formatDisplayDate(v.publishedAt)}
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
        {policy.isAdmin && deletionAllowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <DeletePolicyButton policyId={policy.id} title={policy.title} signed={signedCount} />
          </div>
        ) : null}
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
