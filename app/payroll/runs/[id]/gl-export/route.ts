import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { journalFileResponse } from "@/src/modules/payroll/data/journal-file-response";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/** Older per-run GL CSV link: now the payroll journal with the organisation's account mapping. */
export async function GET(request: Request, { params }: RouteContext) {
  const capabilities = await getUserCapabilities();
  if (!capabilities?.can("payroll.manage")) {
    return new Response("Not found", { status: 404 });
  }
  const { id } = await params;
  return journalFileResponse({ userId: capabilities.userId, runId: id, format: new URL(request.url).searchParams.get("format") });
}
