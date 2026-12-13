import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canOpenPolicy } from "@/src/modules/signoff/data/get-sign-off";
import { readPolicyFile } from "@/src/modules/signoff/lib/store-policy-file";

export const dynamic = "force-dynamic";

/**
 * A policy version's PDF (?version=N, default the newest), for anyone who
 * may open the policy.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const policy = await prisma.policy.findFirst({
    where: { id, organizationId, status: { not: "DELETED" } },
    select: { id: true, currentVersion: true },
  });
  if (!policy) return new Response("Not found", { status: 404 });

  if (!(await canOpenPolicy(organizationId, policy.id, capabilities))) return new Response("Not found", { status: 404 });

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
