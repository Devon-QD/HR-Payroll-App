import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { expect, test, type Page } from "playwright/test";

/**
 * An automatic check of the main pages, on STAGING, against the WCAG 2.1 A and
 * AA rules a machine can judge: names for boxes and buttons, contrast, order
 * of headings, roles. It only looks. It cannot judge everything a person
 * would, so it is a floor, not a promise.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const AXE = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");

const EMPLOYEE_PAGES = ["/me", "/me/leave/new", "/me/payslip", "/me/documents", "/me/thanks", "/notifications", "/notifications/phone", "/guides", "/messages"];
const ADMIN_PAGES = ["/", "/people", "/people/leave", "/payroll", "/payroll/runs", "/reports", "/settings", "/settings/approvals", "/administration/appearance", "/people/leave/rules"];

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, reducedMotion: "reduce", viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

type Finding = { id: string; impact: string | null; help: string; nodes: { target: unknown[]; failureSummary?: string }[] };

/** Serious and critical findings on the page as it stands, one line each. */
async function problems(page: Page): Promise<string[]> {
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(AXE);
  const found = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (root: Document, options: object) => Promise<{ violations: Finding[] }> } }).axe;
    return (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"], resultTypes: ["violations"] })).violations;
  });
  return found
    .filter((finding) => finding.impact === "serious" || finding.impact === "critical")
    .flatMap((finding) => finding.nodes.slice(0, 5).map((node) => `${finding.id}: ${finding.help} at ${node.target.join(" ")} (${(node.failureSummary ?? "").split("\n")[1]?.trim() ?? ""})`));
}

test("the sign-in page", async ({ page }) => {
  await page.goto("/login");
  expect(await problems(page)).toEqual([]);
});

for (const [who, email, paths] of [["an employee", EMPLOYEE, EMPLOYEE_PAGES], ["an administrator", ADMIN, ADMIN_PAGES]] as const) {
  test(`the main pages for ${who}, on a computer and a phone`, async ({ page }) => {
    test.setTimeout(300_000);
    await signIn(page, email);
    for (const path of paths) {
      for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        await page.goto(path);
        await expect(page.locator("main").first()).toBeVisible({ timeout: SETTLE });
        // Every page is reported, not only the first with something wrong.
        expect.soft(await problems(page), `${path} at ${size.width}px`).toEqual([]);
      }
    }
  });
}
