import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { isPolicyAdmin, policySigners } from "@/src/modules/signoff/data/get-sign-off";
import { readPolicyFile } from "@/src/modules/signoff/lib/store-policy-file";

export const dynamic = "force-dynamic";

/**
 * A policy version's PDF (?version=N, default the newest): HR, the people
 * asked to sign it, and anyone who signed it before.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const policy = await prisma.policy.findFirst({
    where: { id, organizationId, status: { not: "DELETED" } },
    select: { id: true, status: true, audienceKind: true, audienceIds: true, currentVersion: true },
  });
  if (!policy) return new Response("Not found", { status: 404 });

  const admin = isPolicyAdmin(capabilities);
  if (!admin) {
    const employeeId = capabilities.employeeId;
    if (!employeeId) return new Response("Not found", { status: 404 });
    const signedBefore = await prisma.policySignature.count({ where: { policyId: policy.id, employeeId } });
    const asked =
      policy.status === "ACTIVE" &&
      policySigners(await loadAudienceCandidates(organizationId), policy).some((c) => c.employeeId === employeeId);
    if (!signedBefore && !asked) return new Response("Not found", { status: 404 });
  }

  const requested = Number(new URL(request.url).searchParams.get("version") ?? policy.currentVersion);
  const version = await prisma.policyVersion.findUnique({
    where: { policyId_version: { policyId: policy.id, version: Number.isInteger(requested) ? requested : policy.currentVersion } },
    select: { fileStorageKey: true, fileName: true, mimeType: true },
  });
  if (!version) return new Response("Not found", { status: 404 });
  const bytes = await readPolicyFile(version.fileStorageKey);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": version.mimeType,
      "content-disposition": storedFileContentDisposition(version.fileName, request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
