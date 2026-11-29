import { chromium, type Browser } from "playwright";

import { AsyncSemaphore } from "@/src/lib/async-semaphore";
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
const DEFAULT_MAX_PROCESS_PAGES = 3;
const BROWSER_IDLE_CLOSE_MS = 60_000;

function resolveMaxProcessPages(): number {
  const raw = Number(process.env.PAYSLIP_PDF_MAX_CONCURRENT_PAGES);
  return Number.isInteger(raw) && raw >= 1 ? raw : DEFAULT_MAX_PROCESS_PAGES;
}

/**
 * One Chromium per server process, shared by every user's download, with a
 * process-wide cap on open pages. Launching a browser per request let a few
 * simultaneous ZIP downloads exhaust memory. Kept on globalThis so dev HMR
 * does not orphan browsers.
 */
type PdfRuntime = {
  browser: Promise<Browser> | null;
  pages: AsyncSemaphore;
  inFlight: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
};

const globalScope = globalThis as typeof globalThis & {
  __qnxusPayslipPdfRuntime?: PdfRuntime;
};

function runtime(): PdfRuntime {
  globalScope.__qnxusPayslipPdfRuntime ??= {
    browser: null,
    pages: new AsyncSemaphore(resolveMaxProcessPages()),
    inFlight: 0,
    idleTimer: null,
  };
  return globalScope.__qnxusPayslipPdfRuntime;
}

async function sharedBrowser(state: PdfRuntime): Promise<Browser> {
  if (!state.browser) {
    const dockerArgs =
      process.env.PLAYWRIGHT_DOCKER === "true"
        ? [
            "--no-sandbox",
            "--disable-setuid-sandbox",
            "--disable-dev-shm-usage",
          ]
        : ["--disable-dev-shm-usage"];
    const launching = chromium
      .launch({ headless: true, args: dockerArgs })
      .then((browser) => {
        browser.on("disconnected", () => {
          if (state.browser === launching) {
            state.browser = null;
          }
        });
        return browser;
      })
      .catch((error: unknown) => {
        state.browser = null;
        const message =
          error instanceof Error ? error.message : "Chromium failed to launch.";
        throw new Error(
          `Payslip PDF generation requires Playwright Chromium. Run \`npx playwright install chromium\`. (${message})`,
        );
      });
    state.browser = launching;
  }
  return state.browser;
}

function beginUse(state: PdfRuntime): void {
  state.inFlight += 1;
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
}

function endUse(state: PdfRuntime): void {
  state.inFlight -= 1;
  if (state.inFlight > 0 || state.idleTimer) {
    return;
  }
  state.idleTimer = setTimeout(() => {
    state.idleTimer = null;
    if (state.inFlight > 0 || !state.browser) {
      return;
    }
    const closing = state.browser;
    state.browser = null;
    void closing.then((browser) => browser.close()).catch(() => undefined);
  }, BROWSER_IDLE_CLOSE_MS);
  state.idleTimer.unref?.();
}

/** Resolve public origin for headless print navigation (proxy-aware). */
export function resolvePayslipPdfOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedHost) {
    const proto =
      forwardedProto?.split(",")[0]?.trim() ||
      (url.protocol === "https:" ? "https" : "http");
    return `${proto}://${forwardedHost}`;
  }
  return url.origin;
}

/**
 * Render each payslip with the same compact Letter print layout as browser
 * Print / Save PDF (one slip per Letter page). Org watermark / branding
 * come from the authenticated print page (`?pdf=1`).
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

  const state = runtime();
  beginUse(state);

  try {
    const browser = await sharedBrowser(state);

    const concurrency = Math.max(
      1,
      Math.min(input.concurrency ?? DEFAULT_CONCURRENCY, 3),
    );
    const results: RenderedPayslipPdf[] = new Array(input.documents.length);
    let nextIndex = 0;

    async function renderOne(doc: PayslipPdfSource): Promise<RenderedPayslipPdf> {
      // Separate context per page so cookies never leak between users
      // sharing the browser.
      const context = await browser.newContext({
        extraHTTPHeaders: {
          Cookie: input.cookieHeader,
        },
      });
      try {
        const page = await context.newPage();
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
        return {
          fileName: buildPayslipPdfFileName({
            employeeName: doc.employeeName,
            periodKey: doc.periodKey,
            periodName: doc.periodName,
            employeeNumber: doc.employeeNumber,
          }),
          bytes: Buffer.from(bytes),
        };
      } finally {
        await context.close();
      }
    }

    async function worker(): Promise<void> {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= input.documents.length) {
          return;
        }
        const doc = input.documents[index]!;
        results[index] = await state.pages.run(() => renderOne(doc));
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(concurrency, input.documents.length) }, () =>
        worker(),
      ),
    );
    return results;
  } finally {
    endUse(state);
  }
}
