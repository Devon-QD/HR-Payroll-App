import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canViewClaim, EXPENSE_ADMIN_PERMISSIONS } from "@/src/modules/expenses/data/expense-access";
import { hadPartInClaim } from "@/src/modules/expenses/data/claim-route";
import { readReceiptFile } from "@/src/modules/expenses/lib/store-receipt";

export const dynamic = "force-dynamic";

/** A claim's receipt: the claimant, its approver, HR and payroll only. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, organizationId },
    select: { status: true, employeeId: true, approverUserId: true, receiptStorageKey: true, receiptFileName: true, receiptMimeType: true },
  });
  const admin = EXPENSE_ADMIN_PERMISSIONS.some((code) => capabilities.permissions.includes(code));
  if (!claim?.receiptStorageKey || claim.status === "DELETED" || !(canViewClaim(claim, { userId: capabilities.userId, employeeId: capabilities.employeeId, admin }) || (await hadPartInClaim({ userId: capabilities.userId, organizationId, permissions: capabilities.permissions }, id)))) {
    return new Response("Not found", { status: 404 });
  }
  const bytes = await readReceiptFile(claim.receiptStorageKey);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": claim.receiptMimeType ?? "application/octet-stream",
      "content-disposition": storedFileContentDisposition(claim.receiptFileName ?? "receipt", request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
