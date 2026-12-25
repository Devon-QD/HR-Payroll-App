import { expect, test, type Page } from "playwright/test";

/**
 * Long forms on STAGING: Cancel and Save stay at the bottom from edge to
 * edge, the bar says when there are unsaved changes, leaving asks first, and
 * a refused save keeps what was typed. Nothing is saved.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

for (const [name, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["laptop", { width: 1280, height: 800 }],
] as const) {
  test(`${name}: a long form keeps its buttons in reach and what was typed`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signIn(page, ADMIN);
    await page.goto("/people/leave/types/new");
    const bar = page.locator('[data-slot="form-bottom-bar"]');
    await expect(bar.getByRole("status")).toHaveText("No changes yet");

    // The bar sits on the bottom edge and is as wide as the page's own area.
    const edges = await bar.evaluate((node) => {
      const own = node.getBoundingClientRect();
      const shell = node.closest('[data-slot="page-shell"], form')!.getBoundingClientRect();
      return { left: own.left - shell.left, right: shell.right - own.right, below: window.innerHeight - own.bottom };
    });
    expect(Math.abs(edges.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(edges.right)).toBeLessThanOrEqual(1);
    expect(edges.below).toBeLessThanOrEqual(1);

    // A name that is already used is refused by the server.
    await page.locator('input[name="code"]').fill("E2E-REFUSED");
    await page.locator('input[name="name"]').fill("Vacation Leave");
    await page.locator('textarea[name="description"]').fill("Typed before the refusal");
    await page.locator('select[name="category"]').selectOption("SICK");
    await expect(bar.getByRole("status")).toHaveText("You have unsaved changes");
    await bar.getByRole("button", { name: "Save" }).click();
    await expect(bar.getByRole("status")).toHaveText("Not saved. What you typed is still here.");
    await expect(page.locator('input[name="code"]')).toHaveValue("E2E-REFUSED");
    await expect(page.locator('input[name="name"]')).toHaveValue("Vacation Leave");
    await expect(page.locator('textarea[name="description"]')).toHaveValue("Typed before the refusal");
    await expect(page.locator('select[name="category"]')).toHaveValue("SICK");

    // Cancel asks first; the page and its values stay until the answer.
    await bar.getByText("Cancel").click();
    await expect(page.getByText("Leave without saving?")).toBeVisible();
    await expect(page).toHaveURL(/\/people\/leave\/types\/new$/);
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await page.waitForURL(/\/people\/leave\/types$/);
  });
}
