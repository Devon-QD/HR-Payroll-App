import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave } from "./governance-helpers";

/**
 * Moving leave onto the governance engine, on the fictional organisation made
 * with `scripts/governance/demo.ts --plain`. Needs a fresh database.
 */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.setTimeout(240_000);

async function signIn(browser: Browser, who: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(30_000);
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(`${who}@example.test`);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

test("prepare, compare, switch on and go back", async ({ page, browser }) => {
  page.setDefaultTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1400 });
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill("alicia@example.test");
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  // Somebody applies before the switch. That request must finish where it began.
  const maya = await signIn(browser, "maya");
  const early = await applyForLeave(maya, 6);
  await page.goto("/settings/approvals?tab=advanced");
  const panel = page.getByTestId("activation");
  const on = panel.getByRole("button", { name: "Use for new leave requests" });
  await expect(on).toBeDisabled();
  await panel.getByRole("button", { name: "Make workflows" }).click();
  await panel.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(panel).toContainText(/\d+ of 48 routes are exactly the same/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gov-activation.png`, fullPage: true });
  console.log((await panel.innerText()).slice(0, 2500));
  // Published, but nothing uses it yet, and the Studio says so.
  await page.goto("/governance/studio");
  await expect(page.getByTestId("studio-not-in-use")).toBeVisible();
  await expect(page.locator("main")).toContainText("Published, version 1");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gov-studio-before.png` });
  await page.goto("/settings/approvals?tab=advanced");
  await panel.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(panel).toContainText(/\d+ of 48 routes are exactly the same/);
  await panel.getByLabel("Reason").fill("Trial on fictional data");
  await on.click();
  // The sample organisation has two-step verification on, and nobody enrolled.
  if (!process.env.GOVERNANCE_DEMO_MFA_OFF) {
    await expect(panel.getByRole("alert")).toContainText(/two-step/i);
    return;
  }
  await expect(page.getByText("Leave uses these workflows")).toBeVisible();
  const late = await applyForLeave(maya, 12);
  const sam = await signIn(browser, "sam");
  // The new one has governance stages; the early one keeps its earlier form.
  await sam.goto(`/people/leave/${late}`);
  await expect(sam.getByTestId("governed-decision")).toBeVisible();
  await sam.goto(`/people/leave/${early}`);
  await expect(sam.locator("main")).toContainText("Maya James");
  await expect(sam.getByTestId("governed-decision")).toHaveCount(0);
  await sam.getByRole("button", { name: /^approve/i }).first().click();
  await expect(sam.getByRole("button", { name: /^approve/i })).toHaveCount(0);
  await page.reload();
  await expect(panel).toContainText("1 on the earlier process, 1 on this one");
  await page.goto("/governance/studio");
  await expect(page.locator("main")).toContainText("Live, version 1");
  await expect(page.getByTestId("studio-not-in-use")).toHaveCount(0);
  await page.goto("/settings/approvals?tab=advanced");
  await panel.getByLabel("Reason").fill("End of the trial");
  await panel.getByRole("button", { name: "Go back to the earlier process" }).click();
  await expect(page.getByText("Move leave to these workflows")).toBeVisible();
});
