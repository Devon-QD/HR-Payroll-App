import { apiJson, withApiKey } from "@/src/modules/registry/lib/integration-http";
import { apiListTypes } from "@/src/modules/registry/services/registry-integration";

export const dynamic = "force-dynamic";

/** GET /api/integrations/v1/registry/types — active reference types. */
export async function GET(request: Request) {
  return withApiKey(request, "READ", async (caller) => apiJson({ types: await apiListTypes(caller) }));
}
