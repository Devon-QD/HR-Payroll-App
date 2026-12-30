import { expect, test, type Page } from "playwright/test";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Settings menu on STAGING: every link opens, pages that share a link have
 * tabs between them, old addresses still land somewhere, and each setting is
 * changed in one place. What it saves, it puts back.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-${name}.png` });
}

const TAB_SETS: Record<string, string[]> = {
  "Statutory rates pages": [
    "/payroll/settings",
    "/payroll/settings/nis",
    "/payroll/settings/nis/class-z",
    "/payroll/settings/paye",
    "/payroll/settings/health",
    "/payroll/settings/minimum-wage",
    "/payroll/settings/overtime",
    "/payroll/settings/pay-rules",
    "/payroll/settings/deductions-by-group",
    "/payroll/settings/what-if",
  ],
  "Employer & TD4 filing pages": ["/payroll/settings/filing", "/payroll/settings/td4"],
  "Salary payment files pages": ["/payroll/settings/ach", "/payroll/settings/export-profiles"],
  "Email pages": [
    "/administration/notifications/email",
    "/administration/notifications/email/setup",
    "/administration/notifications/email/digest",
  ],
  "Leave year & holidays pages": ["/people/leave/holidays", "/people/leave/year"],
  // Once leave follows the policies, these all lead to Approvals.
  ...(LEAVE_GOVERNED ? {} : { "Leave approval options pages": ["/people/leave/workflow", "/people/leave/workflow/routing", "/people/leave/workflow/profiles"] }),
};

const MOVED: [string, RegExp][] = [
  ["/governance/relationships", /\/settings\/approvals\?tab=exceptions$/],
  ["/governance/settings", /\/settings\/approvals\?tab=away$/],
  ...(LEAVE_GOVERNED ? [["/people/leave/workflow", /\/settings\/approvals$/], ["/people/leave/workflow/routing", /\/settings\/approvals$/]] as [string, RegExp][] : []),
  ["/settings/two-step-verification", /\/settings\/security/],
  ["/settings/deletion", /\/settings\/security/],
  ["/settings/changelog", /\/whats-new$/],
  ["/contracts/workflow", /\/settings\/approvals\/contract-employment$/],
  ["/appraisals?tab=templates", /\/appraisals\/templates$/],
  ["/payroll/settings/institutions", /\/payroll\/settings\/ach\/banks$/],
];

test("every Settings link opens a page", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: SETTLE });
  await shot(page, "hub");
  const hrefs = await page
    .locator("main section[id] a[href^='/']")
    .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!))]);
  console.log(`settings: ${hrefs.length} links`);
  expect(hrefs.length).toBeGreaterThanOrEqual(45);
  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBeLessThan(400);
    await expect(page.locator("h1").filter({ visible: true }).first(), href).toBeVisible({ timeout: SETTLE });
    await expect(page.getByRole("heading", { name: /not found|went wrong/i }), href).toHaveCount(0);
  }
});

test("pages that share a link have tabs between them", async ({ page }) => {
  await signIn(page);
  for (const [name, paths] of Object.entries(TAB_SETS)) {
    for (const path of paths) {
      await page.goto(path);
      const tabs = page.getByRole("navigation", { name });
      await expect(tabs, path).toBeVisible({ timeout: SETTLE });
      await expect(tabs.getByRole("link"), path).toHaveCount(paths.length);
      await expect(tabs.locator('[aria-current="page"]'), path).toHaveAttribute("href", path);
    }
    await page.goto(paths[0]!);
    await page.getByRole("navigation", { name }).getByRole("link").nth(1).click();
    await page.waitForURL((url) => url.pathname === paths[1], { timeout: SETTLE });
    await shot(page, paths[1]!.split("/").filter(Boolean).join("-"));
  }
  await page.goto("/payroll/settings/paye/new");
  await expect(page.getByRole("navigation", { name: "Statutory rates pages" })).toHaveCount(0);
});

test("old addresses go to the combined pages", async ({ page }) => {
  await signIn(page);
  for (const [from, to] of MOVED) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to, { timeout: SETTLE });
  }
  await page.goto("/settings/security");
  await expect(page.getByTestId("mfa-switch-toggle")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("record-deletion-toggle")).toBeVisible();
  await shot(page, "security");
  await page.goto("/payroll/settings/ach/banks");
  await expect(page.getByRole("heading", { name: "Banks & routing", level: 1 })).toBeVisible({ timeout: SETTLE });
  await shot(page, "banks");
});

test("each setting is changed in one place", async ({ page }) => {
  await signIn(page);

  // The bank file switch is on the bank file page only.
  await page.goto("/payroll/settings");
  await expect(page.getByRole("heading", { name: "Statutory rates", level: 1 })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("ACH bank file export")).toHaveCount(0);
  await shot(page, "statutory-rates");
  await page.goto("/payroll/settings/ach");
  await expect(page.getByLabel("Enable FCB ACH salary file export")).toBeVisible({ timeout: SETTLE });

  // Who approves leave is changed on the Approvals page.
  await page.goto("/settings/approvals");
  await expect(page.getByTestId("policy-cards")).toContainText("Vacation leave", { timeout: SETTLE });
  await shot(page, "approvals");
  if (!LEAVE_GOVERNED) {
    await page.goto("/people/leave/workflow");
    const routes = page.getByTestId("leave-routes");
    await expect(routes.getByRole("listitem")).toHaveCount(4, { timeout: SETTLE });
    await routes.getByRole("listitem").first().locator("a").click();
    await page.waitForURL(/\/settings\/approvals\/leave/, { timeout: SETTLE });
  }

  // Stored values with their own page are links, not boxes to type in.
  await page.goto("/administration/settings");
  await expect(page.getByRole("link", { name: "Security switches" }).filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await shot(page, "advanced");
  await page.goto("/administration/settings/edit");
  await expect(page.getByRole("heading", { name: "Edit advanced settings" })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("leave.workflow", { exact: true })).toHaveCount(0);

  await page.goto("/administration/numbering-sequences");
  await expect(page.getByRole("heading", { name: "Record numbers" })).toBeVisible({ timeout: SETTLE });
  await shot(page, "numbers");
});

test("use-or-lose alerts, the daily digest and leave cover limits save", async ({ page }) => {
  await signIn(page);

  await page.goto("/people/leave/rules");
  // A press before the page is ready saves nothing: press again.
  await expect(async () => {
    await page.getByTestId("leave-forfeiture-form").getByRole("button", { name: "Save use-it-or-lose-it alerts" }).click({ timeout: 5_000 });
    await expect(page.getByText("Use-or-lose alerts saved.").first()).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: SETTLE });

  await page.goto("/administration/notifications/email/digest");
  const hour = page.getByLabel("Hour (Trinidad time)");
  const was = await hour.inputValue();
  await hour.fill(was === "8" ? "9" : "8");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Daily digest (on|off)/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(hour).toHaveValue(was === "8" ? "9" : "8");
  await hour.fill(was);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Daily digest (on|off)/).first()).toBeVisible({ timeout: SETTLE });

  // A department's number, saved here, shows on the department itself.
  await page.goto("/people/leave/cover");
  const minimum = page.getByTestId("department-minimums").getByRole("spinbutton").first();
  await expect(minimum).toBeVisible({ timeout: SETTLE });
  const before = await minimum.inputValue();
  const next = before === "1" ? "2" : "1";
  await minimum.fill(next);
  await page.getByRole("button", { name: "Save departments" }).click();
  await expect(page.getByText("1 department saved.")).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(minimum).toHaveValue(next);
  await shot(page, "leave-cover");
  await minimum.fill(before);
  await page.getByRole("button", { name: "Save departments" }).click();
  await expect(page.getByText("1 department saved.")).toBeVisible({ timeout: SETTLE });

  // The limit on people away keeps the rest of the approval policy as it was.
  const limit = page.getByLabel("Most people away at once in a department");
  const limitWas = await limit.inputValue();
  await limit.fill("7");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Leave limits saved.")).toBeVisible({ timeout: SETTLE });
  await page.goto("/settings/approvals?tab=away");
  await page.getByRole("button", { name: "Save policy" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible({ timeout: SETTLE });
  await page.goto("/people/leave/cover");
  await expect(limit).toHaveValue("7", { timeout: SETTLE });
  await limit.fill(limitWas);
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Leave limits saved.")).toBeVisible({ timeout: SETTLE });
});
