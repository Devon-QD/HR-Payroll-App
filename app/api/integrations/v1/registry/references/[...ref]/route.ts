import { apiJson, withApiKey } from "@/src/modules/registry/lib/integration-http";
import { apiGetReference } from "@/src/modules/registry/services/registry-integration";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/v1/registry/references/{id or reference}
 * A reference with slashes may be sent as path segments (BRD/2026/014) or encoded (BRD%2F2026%2F014).
 */
export async function GET(request: Request, context: { params: Promise<{ ref: string[] }> }) {
  const { ref } = await context.params;
  const value = ref.map((part) => decodeURIComponent(part)).join("/");
  return withApiKey(request, "READ", async (caller, origin) => {
    const reference = await apiGetReference(caller, origin, value);
    return reference ? apiJson({ reference }) : apiJson({ error: "not_found" }, 404);
  });
}
