import { expect, test } from "playwright/test";

/**
 * Moving leave onto the governance engine, on the fictional organisation made
 * with `scripts/governance/demo.ts --plain`. Needs a fresh database.
 */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.setTimeout(240_000);

test("prepare, compare, switch on and go back", async ({ page }) => {
  page.setDefaultTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 1400 });
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill("alicia@example.test");
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("/governance/settings");
  const panel = page.getByTestId("activation");
  const on = panel.getByRole("button", { name: "Use for new leave requests" });
  await expect(on).toBeDisabled();
  await panel.getByRole("button", { name: "Make workflows" }).click();
  await panel.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(panel).toContainText(/\d+ of 48 routes are exactly the same/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gov-activation.png`, fullPage: true });
  console.log((await panel.innerText()).slice(0, 2500));
  await panel.getByLabel("Reason").fill("Trial on fictional data");
  await on.click();
  // The sample organisation has two-step verification on, and nobody enrolled.
  if (!process.env.GOVERNANCE_DEMO_MFA_OFF) {
    await expect(panel.getByRole("alert")).toContainText(/two-step/i);
    return;
  }
  await expect(page.getByText("Leave uses these workflows")).toBeVisible();
  await panel.getByLabel("Reason").fill("End of the trial");
  await panel.getByRole("button", { name: "Go back to the earlier process" }).click();
  await expect(page.getByText("Move leave to these workflows")).toBeVisible();
});
