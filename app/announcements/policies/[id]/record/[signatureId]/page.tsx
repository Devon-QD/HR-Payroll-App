import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { formatDisplayDateTime } from "@/src/lib/format";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";
import { isPolicyAdmin } from "@/src/modules/signoff/data/get-sign-off";
import { doneLabel, MODE_LABEL, parseMode } from "@/src/modules/signoff/lib/policy-modes";

export const metadata: Metadata = { title: "Policy record" };
export const dynamic = "force-dynamic";

/** One acknowledgement, to print or keep: HR, or the person themself. */
export default async function PolicyRecordPage({ params }: { params: Promise<{ id: string; signatureId: string }> }) {
  const [{ id, signatureId }, viewer, organizationId] = await Promise.all([params, requireAuthenticatedCapabilities(), getSessionOrganizationId()]);
  if (!organizationId) notFound();
  const isHr = isPolicyAdmin(viewer);
  if (!isHr && !viewer.employeeId) notFound();
  const row = await prisma.policySignature.findFirst({
    where: { id: signatureId, policyId: id, policy: { organizationId, ...(isHr ? {} : { status: { not: "DELETED" } }) }, employee: staffOnlyEmployeeWhere(), ...(isHr ? {} : { employeeId: viewer.employeeId! }) },
    include: {
      policy: { select: { title: true, reference: true } },
      policyVersion: { select: { publishedAt: true, fileName: true } },
      employee: { select: { firstName: true, lastName: true, employeeNumber: true } },
    },
  });
  if (!row) notFound();
  const [checker, onboarding] = await Promise.all([
    row.verifiedByUserId ? prisma.user.findUnique({ where: { id: row.verifiedByUserId }, select: { firstName: true, lastName: true } }) : null,
    row.onboardingCaseId ? prisma.employeeOnboardingCase.findUnique({ where: { id: row.onboardingCaseId }, select: { caseNumber: true } }) : null,
  ]);
  const mode = parseMode(row.mode);
  const lines: [string, string][] = [
    ["Employee", `${row.employee.firstName} ${row.employee.lastName} (${row.employee.employeeNumber})`],
    ["Policy", `${row.policy.title}${row.policy.reference ? ` (${row.policy.reference})` : ""}`],
    ["Version", `${row.version}, published ${formatDisplayDateTime(row.policyVersion.publishedAt)}`],
    ["What was asked", MODE_LABEL[mode]],
    ["Statement", row.statement ?? "The wording was not stored at the time."],
    [doneLabel(mode), formatDisplayDateTime(row.signedAt)],
    ...(mode === "SIGN" ? [["Signed as", row.signedName] as [string, string]] : []),
    ...(row.score != null ? [["Questions right", `${row.score} of ${row.scoreOutOf}`] as [string, string]] : []),
    ...(row.verifyBy
      ? [["Checked", row.verifiedAt ? `${formatDisplayDateTime(row.verifiedAt)}${checker ? ` by ${checker.firstName} ${checker.lastName}` : ""}` : row.returnedAt ? `Sent back ${formatDisplayDateTime(row.returnedAt)}` : "Not yet"] as [string, string]]
      : []),
    ...(onboarding ? [["Onboarding", onboarding.caseNumber] as [string, string]] : []),
    ["Document", row.policyVersion.fileName],
    ["Document fingerprint", row.documentSha256],
  ];
  return (
    <ReportPrintPage title="Policy record">
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm" data-testid="policy-record">
        {lines.map(([label, value]) => <div key={label} className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value}</dd></div>)}
      </dl>
    </ReportPrintPage>
  );
}
