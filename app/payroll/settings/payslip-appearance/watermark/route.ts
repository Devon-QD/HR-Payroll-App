import { readFile } from "node:fs/promises";

import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { loadPayslipAppearanceSettings } from "@/src/modules/payroll/data/get-payslip-appearance";
import { resolvePayslipWatermarkAbsolutePath } from "@/src/modules/payroll/lib/store-payslip-watermark";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user?.isActive || !user.organizationId) {
    return new Response("Not found", { status: 404 });
  }

  const settings = await loadPayslipAppearanceSettings(user.organizationId);
  if (
    settings.watermarkMode !== "custom" ||
    !settings.customStorageKey
  ) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const absolutePath = resolvePayslipWatermarkAbsolutePath(
      settings.customStorageKey,
    );
    const bytes = await readFile(absolutePath);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": settings.customMimeType || "image/png",
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return new Response("File missing", { status: 404 });
  }
}
