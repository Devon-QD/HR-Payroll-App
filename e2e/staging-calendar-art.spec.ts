import { expect, test, type Page } from "playwright/test";

/**
 * Calendar pictures on STAGING:
 *  - the month picture above Who's Out, naming the month's holidays
 *  - a holiday's card opens with its picture
 *  - Settings → Branding & sign-in page: upload a picture over December, it
 *    is served, then removed again (the drawing comes back)
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

/** A 2 × 2 PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGPQ3rwYiBggFAAoSgYFf/+eDAAAAABJRU5ErkJggg==",
  "base64",
);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("the month picture and a holiday card", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/calendar?view=month&anchor=2026-12-01");
  const strip = page.getByTestId("whos-out-month-art");
  await expect(strip).toBeVisible();
  await expect(strip.locator('[data-art-slot="month-12"]')).toBeVisible();
  await expect(strip).toContainText("December 2026");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-art-month.png` });

  const christmas = strip.getByRole("button", { name: /Christmas/ });
  test.skip((await christmas.count()) === 0, "no Christmas holiday on staging");
  await christmas.first().click();
  const card = page.getByTestId("whos-out-holiday-card");
  await expect(card).toBeVisible();
  await expect(card.locator('[data-art-slot="holiday-christmas"]')).toBeVisible();
  await expect(card).toContainText("public holiday, not a working day");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-art-holiday.png` });
  await page.keyboard.press("Escape");

  // The holiday's name on the calendar opens the same card.
  await page.getByTestId("whos-out-holiday-name").filter({ hasText: /Christmas/ }).first().click();
  await expect(page.getByTestId("whos-out-holiday-card")).toBeVisible();
});

test("upload and remove a picture in Settings", async ({ page }) => {
  await signIn(page);
  await page.goto("/administration/appearance");
  const tile = page.getByTestId("calendar-art-slot-month-12");
  await expect(page.getByTestId("calendar-art-form")).toBeVisible();
  await expect(tile).toContainText("Drawn picture");

  await page.getByLabel("Picture for December", { exact: true }).setInputFiles({ name: "december.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText("Saved the picture for December.")).toBeVisible({ timeout: 20_000 });
  await expect(tile).toContainText("Your picture");

  const response = await page.request.get("/calendar-art?slot=month-12");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");

  await tile.getByRole("button", { name: "Remove your picture for December" }).click();
  await expect(page.getByText("Removed your picture for December.")).toBeVisible({ timeout: 20_000 });
  await expect(tile).toContainText("Drawn picture");
  expect((await page.request.get("/calendar-art?slot=month-12")).status()).toBe(404);
});
