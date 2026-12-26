import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { stepUpRedirectForDownload } from "@/src/modules/auth/data/require-recent-mfa";
import {
  markAchPaymentBatchExported,
  resolveAchExportAbsolutePath,
} from "@/src/modules/payroll/services/ach-payment-batch";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string; batchId: string }>;
};

export async function GET(request: Request, { params }: RouteContext) {
  const capabilities = await getUserCapabilities();
  const canDownload =
    capabilities?.can("payroll.ach.download") ||
    capabilities?.can("payroll.manage") ||
    capabilities?.can("payroll.bank_accounts.view_sensitive") ||
    capabilities?.can("payroll.payment_batches.export");
  if (!capabilities || !canDownload) {
    return new Response("Not found", { status: 404 });
  }

  // Step-up: this file contains full bank account numbers.
  const stepUp = await stepUpRedirectForDownload(request);
  if (stepUp) {
    return stepUp;
  }

  const { id: payRunId, batchId } = await params;
  const batch = await prisma.achPaymentBatch.findFirst({
    where: { id: batchId, payRunId, organizationId: (await getSessionOrganizationId()) ?? "" },
  });

  if (!batch?.fileStorageKey || !batch.fileName) {
    return new Response("Export file not found", { status: 404 });
  }

  if (batch.status === "INVALIDATED") {
    return new Response(
      "This ACH file was invalidated because payroll amounts changed. Regenerate from the ACH preview page.",
      { status: 409 },
    );
  }

  if (batch.status === "CANCELLED") {
    return new Response(
      "This bank file was cancelled, so it can't be downloaded. Make a new one under Payments.",
      { status: 409 },
    );
  }

  const absolute = resolveAchExportAbsolutePath(batch.fileStorageKey);
  const content = await readFile(absolute, "utf8");

  if (
    capabilities.can("payroll.manage") ||
    capabilities.can("payroll.ach.download")
  ) {
    const audit = await getAuditRequestMetadata();
    await markAchPaymentBatchExported({
      batchId: batch.id,
      actorUserId: capabilities.userId,
      audit,
    });
  }

  return new Response(content, {
    headers: {
      "content-type": batch.fileMimeType ?? "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${batch.fileName}"`,
    },
  });
}
