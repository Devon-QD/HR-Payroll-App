import { warmScanner } from "@/src/lib/virus-scan";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";

export const dynamic = "force-dynamic";

/** Someone is about to upload a file: wake the virus scanner, and don't wait for it. */
export async function POST() {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 });
  void warmScanner();
  return new Response(null, { status: 204 });
}
