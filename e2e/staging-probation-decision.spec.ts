import { expect, test, type Page } from "playwright/test";

/**
 * Probation decisions on STAGING: confirm from Home, withdraw, extend, plan a
 * last day, and leave the contract as it was found.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/probation-${name}.png`, fullPage: true });
}

async function withdraw(page: Page) {
  const panel = page.getByTestId("probation-decisions");
  await panel.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Staging test");
  await page.getByRole("button", { name: "Withdraw decision" }).click();
  // Not the toast: an earlier withdrawal's toast may still be showing.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
}

test("a probation is decided once, with its authority, and can be withdrawn", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/");
  // A link, or the button that opens Home's side panel (the link is its data-href).
  const link = page.locator('a[href$="/probation"], [data-href$="/probation"]').first();
  await expect(link, "run-e2e.sh sets up probations ending soon").toBeAttached();
  const decisionUrl = ((await link.getAttribute("href")) ?? (await link.getAttribute("data-href")))!;
  const contractUrl = decisionUrl.replace(/\/probation$/, "");
  const form = page.getByTestId("probation-decision-form");
  // Newest decision first; earlier runs may have left withdrawn ones below it.
  const panel = page.getByTestId("probation-decisions");

  await page.goto(decisionUrl);
  await form.getByRole("radio", { name: /Confirm appointment/ }).check();
  await form.getByLabel("Type").selectOption("BOARD");
  await form.getByLabel("Number").fill("BD 14/2026");
  await shot(page, "confirm");
  await form.getByRole("button", { name: "Confirm appointment" }).click();
  await page.waitForURL(`**${contractUrl}`);
  await expect(panel.getByText("Appointment confirmed").first()).toBeVisible();
  await expect(panel.getByText("Board decision BD 14/2026").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Record decision" })).toHaveCount(0);
  await shot(page, "confirmed");
  await page.goto("/");
  await expect(page.locator(`a[href="${decisionUrl}"], [data-href="${decisionUrl}"]`)).toHaveCount(0);

  await page.goto(contractUrl);
  await withdraw(page);
  await page.getByRole("button", { name: "Record decision" }).click();
  await form.getByRole("radio", { name: /Extend probation/ }).check();
  await form.getByRole("button", { name: /^1 month$/ }).click();
  await form.getByLabel("Reason").fill("Staging test: more time");
  await shot(page, "extend");
  await form.getByRole("button", { name: "Extend probation" }).click();
  await page.waitForURL(`**${contractUrl}`);
  await expect(panel.getByText(/Probation extended from/).first()).toBeVisible();
  await withdraw(page);

  await page.goto(decisionUrl);
  await form.getByRole("radio", { name: /Do not continue/ }).check();
  // Suggested even when the probation is overdue: a day that has not passed.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
  const lastDay = await form.getByRole("textbox", { name: "Last working day" }).inputValue();
  expect(lastDay >= today, `${lastDay} is today or later`).toBe(true);
  await expect(form.getByText(/closes as soon as you save/)).toHaveCount(0);
  await form.getByLabel("Reason").fill("Staging test: not continuing");
  await shot(page, "end");
  await form.getByRole("button", { name: "Record last day" }).click();
  await page.waitForURL(`**${contractUrl}`);
  await expect(page.getByText(/Not continuing after probation\. Last working day/)).toBeVisible();
  await shot(page, "planned-end");
  await withdraw(page);
  await expect(page.getByText(/Not continuing after probation\. Last working day/)).toHaveCount(0);
});
