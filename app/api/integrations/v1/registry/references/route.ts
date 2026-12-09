import { apiJson, requestMeta, withApiKey } from "@/src/modules/registry/lib/integration-http";
import { apiGenerate, apiListReferences, type ApiGenerateBody } from "@/src/modules/registry/services/registry-integration";

export const dynamic = "force-dynamic";

/** GET /api/integrations/v1/registry/references?q=&type=&since=&limit=&cursor= */
export async function GET(request: Request) {
  return withApiKey(request, "READ", async (caller, origin) => {
    const params = new URL(request.url).searchParams;
    const limit = params.get("limit");
    return apiJson(
      await apiListReferences(caller, origin, {
        query: params.get("q"),
        type: params.get("type"),
        since: params.get("since"),
        limit: limit ? Number.parseInt(limit, 10) || null : null,
        cursor: params.get("cursor"),
      }),
    );
  });
}

/** POST /api/integrations/v1/registry/references — generate a reference. */
export async function POST(request: Request) {
  return withApiKey(request, "GENERATE", async (caller, origin) => {
    let body: ApiGenerateBody;
    try {
      body = (await request.json()) as ApiGenerateBody;
    } catch {
      return apiJson({ error: "invalid_json" }, 400);
    }
    if (!body || typeof body !== "object") return apiJson({ error: "invalid_json" }, 400);
    const result = await apiGenerate(caller, origin, body, requestMeta(request));
    const { status, ...rest } = result;
    return apiJson(rest, status);
  });
}
