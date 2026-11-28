import { expect, test } from "playwright/test";

/**
 * Local smoke against `npm run dev` on :3100.
 * Demo credentials from prisma seed / seed-auth-passwords only.
 */
const DEMO_EMAIL = process.env.E2E_DEMO_EMAIL ?? "admin@q-nxus.local";
const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD ?? "ChangeMe123!";

test.describe("HR smoke", () => {
  test("login → dashboard → people → payroll", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(DEMO_EMAIL);
    await page.getByLabel(/password/i).fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: /sign in|log in/i }).click();

    await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
      timeout: 30_000,
    });

    // Must-change-password gate: complete if shown.
    if (page.url().includes("/account/change-password")) {
      test.skip(true, "Demo admin requires password change before smoke");
    }

    await page.goto("/");
    await expect(page.getByText(/dashboard|needs you|needs attention|all clear/i).first()).toBeVisible({
      timeout: 20_000,
    });

    await page.goto("/people");
    await expect(page.getByRole("heading", { name: /people|employees/i }).first()).toBeVisible({
      timeout: 20_000,
    });

    const firstEmployee = page.locator('a[href^="/people/employees/"]').first();
    if (await firstEmployee.count()) {
      await firstEmployee.click();
      await expect(page).toHaveURL(/\/people\/employees\//);
    }

    await page.goto("/payroll");
    await expect(
      page.getByRole("heading", { name: /payroll|readiness|salaries|pay runs/i }).first(),
    ).toBeVisible({ timeout: 20_000 });
  });
});
