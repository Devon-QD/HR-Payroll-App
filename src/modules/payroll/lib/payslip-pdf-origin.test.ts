import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { resolvePayslipPdfOrigin } from "@/src/modules/payroll/lib/render-payslip-pdfs";

describe("resolvePayslipPdfOrigin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the app's internal address, never the public HTTPS one", () => {
    vi.stubEnv("PAYSLIP_PDF_ORIGIN", "");
    vi.stubEnv("PORT", "3000");
    const request = new Request("http://app:3000/x", {
      headers: { "x-forwarded-host": "10.1.1.40", "x-forwarded-proto": "https" },
    });
    expect(resolvePayslipPdfOrigin(request)).toBe("http://127.0.0.1:3000");
  });

  it("can be overridden", () => {
    vi.stubEnv("PAYSLIP_PDF_ORIGIN", "http://app:3000/");
    expect(resolvePayslipPdfOrigin()).toBe("http://app:3000");
  });
});
