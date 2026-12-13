import { expect, test, type Page } from "playwright/test";

/**
 * The manager cards on STAGING (read-only): Approvals & authority and Team
 * availability show only to someone with people reporting straight to them,
 * and count the people on My team who have started. Everyone else sees neither card.
 */
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const PEOPLE = [
  ...new Set(
    [
      process.env.E2E_GM_EMAIL,
      process.env.E2E_APPROVER_EMAIL,
      process.env.E2E_EMPLOYEE_EMAIL,
      process.env.E2E_CASES_HR_EMAIL,
      process.env.E2E_ADMIN_EMAIL,
    ].filter((email): email is string => Boolean(email)),
  ),
];

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || PEOPLE.length < 2 || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("the cards follow who reports straight to each person", async ({ browser }) => {
  test.setTimeout(300_000);
  let managers = 0;
  let others = 0;
  for (const [index, email] of PEOPLE.entries()) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await signIn(page, email);

    // My team sends people without reports away.
    await page.goto("/me/team");
    await page.waitForLoadState("networkidle");
    const isManager = new URL(page.url()).pathname === "/me/team";
    const reports = isManager
      ? Number(await page.locator('section[aria-labelledby="team-roster-heading"] [data-slot="badge"]').first().innerText())
      : 0;

    // Home, or My profile for someone with only the Employee role.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const approvals = page.getByTestId("dashboard-approvals");
    const team = page.getByTestId("dashboard-team");
    console.log(`person ${index + 1}: ${reports} report(s), cards on ${new URL(page.url()).pathname}`);
    if (!isManager) {
      others += 1;
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(approvals).toHaveCount(0);
      await expect(team).toHaveCount(0);
    } else {
      managers += 1;
      await expect(approvals).toBeVisible();
      // My team also lists people who have not started yet; the card leaves them out.
      const total = Number(await team.locator(".nx-team-ring strong").innerText());
      console.log(`person ${index + 1}: ${total} on the card`);
      expect(total).toBeLessThanOrEqual(reports);
      const parts = await team.locator(".nx-team-legend dd strong").allInnerTexts();
      expect(parts.map(Number).reduce((sum, n) => sum + n, 0)).toBe(total);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-cards-${index + 1}.png`, fullPage: true });
      for (const width of [1100, 820, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        const spill = await page.evaluate(() => {
          const root = document.documentElement;
          const cut = [...document.querySelectorAll<HTMLElement>(".nx-team-card")].filter(
            (card) => card.scrollWidth > card.clientWidth + 1,
          ).length;
          return { page: root.scrollWidth > root.clientWidth, cut };
        });
        expect(spill, `width ${width}`).toEqual({ page: false, cut: 0 });
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-cards-${index + 1}-phone.png`, fullPage: true });
    }
    await context.close();
  }
  expect(managers, "someone with reports was checked").toBeGreaterThan(0);
  expect(others, "someone without reports was checked").toBeGreaterThan(0);
});
