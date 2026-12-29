import { expect, test, type Page } from "playwright/test";

/**
 * Critical-path checks against STAGING (anonymised data), run before every
 * production release:
 *
 *   PLAYWRIGHT_BASE_URL=https://10.1.1.40:3443 \
 *   E2E_ADMIN_EMAIL=… E2E_EMPLOYEE_EMAIL=… E2E_PASSWORD=… \
 *   npx playwright test e2e/staging-critical.spec.ts
 *
 * deploy/staging/run-e2e.sh fills these in from ~/.config/hr-staging/credentials.txt.
 * Read-only: no records are created or changed.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!ADMIN || !PASSWORD, "Set E2E_ADMIN_EMAIL and E2E_PASSWORD (staging only)");
test.use({ ignoreHTTPSErrors: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test.describe("administrator", () => {
  test("dashboard, people directory and an employee record", async ({ page }) => {
    await signIn(page, ADMIN);
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto("/people");
    await expect(page.getByRole("heading", { name: /people/i }).first()).toBeVisible();
    await expect(page.getByText(/@staging\.invalid/).filter({ visible: true }).first()).toBeVisible();
    await page.locator('a[href^="/people/employees/"]').filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/people\/employees\/[^/]+/);
  });

  test("pay runs, a run's payments and the ACH preview", async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto("/payroll/runs");
    const run = page.locator('a[href^="/payroll/runs/c"]').filter({ visible: true }).first();
    await expect(run).toBeVisible();
    const href = await run.getAttribute("href");
    const runPath = href!.match(/^\/payroll\/runs\/[^/?#]+/)![0];
    await page.goto(`${runPath}/payments`);
    await expect(page.locator("main")).toContainText(/payment|batch/i);
    // Staging only: the browser now and then gives up re-opening its TLS
    // connection to the staging proxy (net::ERR_TOO_MANY_RETRIES) before the
    // request reaches it — the proxy logs no request at all, and the page
    // loads on the next try. Retry that one network error once; any HTTP or
    // page error still fails the check.
    const ach = await page.goto(`${runPath}/ach`).catch(async (error: Error) => {
      if (!/ERR_TOO_MANY_RETRIES/.test(error.message)) throw error;
      console.log("staging: ACH preview hit ERR_TOO_MANY_RETRIES; retrying once");
      return page.goto(`${runPath}/ach`);
    });
    expect(ach?.status()).toBeLessThan(400);
    await expect(page.locator("main")).not.toContainText(/application error|something went wrong/i);
  });

  test("theme picker switches light, dark and system, and remembers the choice", async ({ page }) => {
    await signIn(page, ADMIN);
    const html = page.locator("html");
    const pick = async (scheme: "light" | "dark" | "system") => {
      await page.getByTestId("profile-badge").filter({ visible: true }).first().click();
      // It shows at once and is saved in the background: a reload before that would lose it.
      const saved = page.waitForResponse((response) => response.request().method() === "POST" && Boolean(response.request().headers()["next-action"]));
      await page.getByTestId(`color-scheme-${scheme}`).click();
      await saved;
      await page.keyboard.press("Escape");
    };
    await pick("dark");
    await expect(html).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(html).toHaveAttribute("data-color-scheme", "dark");

    await page.emulateMedia({ colorScheme: "light" });
    await pick("system");
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveClass(/\bdark\b/);

    await pick("light");
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).toHaveAttribute("data-color-scheme", "light");
  });

  test("NIS settings show the 2026 and 2027 schedules", async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto("/payroll/settings/nis");
    await expect(page.locator("main")).toContainText(/2027/);
    await expect(page.locator("main")).toContainText(/2026/);
  });

  test("reports hub lists people and payroll reports", async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto("/reports?category=people");
    await expect(page.locator("main")).toContainText(/headcount/i);
    await page.goto("/reports?category=payroll");
    await expect(page.locator("main")).toContainText(/remittance/i);
  });
});

test.describe("employee self-service", () => {
  test.skip(!EMPLOYEE, "Set E2E_EMPLOYEE_EMAIL");

  test("own profile, leave and payslips are reachable", async ({ page }) => {
    await signIn(page, EMPLOYEE);
    for (const path of ["/me", "/me/leave", "/me/payslips"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBeLessThan(400);
      await expect(page.locator("main")).not.toContainText(/application error|something went wrong/i);
    }
    await page.goto("/me/leave/new");
    await expect(page.locator("form").first()).toBeVisible();
  });

  test("cannot open payroll or administration", async ({ page }) => {
    await signIn(page, EMPLOYEE);
    for (const path of ["/payroll/runs", "/administration/access", "/payroll/settings/nis"]) {
      await page.goto(path, { waitUntil: "networkidle" });
      // Blocked = none of the protected data renders (other people's accounts,
      // pay runs, statutory tables). Known gap: some pages render an empty
      // frame instead of an explicit "no access" message (UI work L2).
      const text = await page.locator("body").innerText();
      const otherAccounts = (text.match(/[a-z0-9.]+@staging\.invalid/g) ?? []).filter((e) => e !== EMPLOYEE);
      expect(otherAccounts, `${path} shows other users' accounts`).toHaveLength(0);
      expect(text, `${path} shows pay runs`).not.toMatch(/PAY-\d{6}/);
      expect(text, `${path} shows NIS class amounts`).not.toMatch(/Class\s+XVI/);
    }
  });
});
