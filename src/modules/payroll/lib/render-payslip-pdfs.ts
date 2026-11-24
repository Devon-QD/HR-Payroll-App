import { chromium, type Browser } from "playwright";

import {
  buildPayslipPdfDocumentTitle,
  buildPayslipPdfFileName,
} from "@/src/modules/payroll/lib/payslip-pdf-filename";

export type PayslipPdfSource = {
  payslipId: string;
  employeeNumber: string;
  employeeName: string;
  periodKey?: string | null;
  periodName?: string | null;
};

export type RenderedPayslipPdf = {
  fileName: string;
  bytes: Buffer;
};

const DEFAULT_CONCURRENCY = 2;
const PAGE_TIMEOUT_MS = 60_000;

/**
 * Render each payslip with the same compact Letter print layout as browser
 * Print / Save PDF (one slip per Letter page).
 */
export async function renderPayslipPdfs(input: {
  origin: string;
  payRunId: string;
  cookieHeader: string;
  documents: readonly PayslipPdfSource[];
  concurrency?: number;
}): Promise<RenderedPayslipPdf[]> {
  if (input.documents.length === 0) {
    return [];
  }

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({
      headless: true,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Chromium failed to launch.";
    throw new Error(
      `Payslip PDF generation requires Playwright Chromium. Run \`npx playwright install chromium\`. (${message})`,
    );
  }

  const concurrency = Math.max(
    1,
    Math.min(input.concurrency ?? DEFAULT_CONCURRENCY, 3),
  );
  const results: RenderedPayslipPdf[] = new Array(input.documents.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= input.documents.length) {
        return;
      }
      const doc = input.documents[index]!;
      const page = await browser!.newPage({
        extraHTTPHeaders: {
          Cookie: input.cookieHeader,
        },
      });
      try {
        const url = new URL(
          `/payroll/runs/${input.payRunId}/payslips/${doc.payslipId}/print`,
          input.origin,
        );
        // Hide on-screen toolbar only — print CSS / Letter layout unchanged.
        url.searchParams.set("pdf", "1");
        await page.goto(url.toString(), {
          waitUntil: "networkidle",
          timeout: PAGE_TIMEOUT_MS,
        });
        await page.locator(".payslip-sheet").first().waitFor({
          state: "visible",
          timeout: PAGE_TIMEOUT_MS,
        });

        const title = buildPayslipPdfDocumentTitle({
          employeeName: doc.employeeName,
          periodKey: doc.periodKey,
          periodName: doc.periodName,
        });
        await page.evaluate((nextTitle) => {
          document.title = nextTitle;
        }, title);

        await page.emulateMedia({ media: "print" });
        // Prefer CSS @page (inline Letter + 0.5in). Zero Playwright margins so
        // we don't stack engine margins on top of CSS and force a blank page 2.
        const bytes = await page.pdf({
          printBackground: true,
          preferCSSPageSize: true,
          margin: { top: "0", right: "0", bottom: "0", left: "0" },
        });
        results[index] = {
          fileName: buildPayslipPdfFileName({
            employeeName: doc.employeeName,
            periodKey: doc.periodKey,
            periodName: doc.periodName,
            employeeNumber: doc.employeeNumber,
          }),
          bytes: Buffer.from(bytes),
        };
      } finally {
        await page.close();
      }
    }
  }

  try {
    await Promise.all(
      Array.from({ length: Math.min(concurrency, input.documents.length) }, () =>
        worker(),
      ),
    );
    return results;
  } finally {
    await browser.close();
  }
}
