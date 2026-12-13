import { expect, test, type Page } from "playwright/test";

/**
 * The manager cards on STAGING (read-only): Approvals & authority and Team
 * availability show only to someone with people below them. Team availability
 * counts every level below, leaving out people who have not started. Checked for every staff login against the
 * reporting lines in the database. Everyone else sees neither card.
 */
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
/** Every staff login, with how many started people are below them. */
const PEOPLE = (process.env.E2E_TEAM_EXPECTED ?? "")
  .split(",")
  .filter(Boolean)
  .map((entry) => {
    const at = entry.lastIndexOf("=");
    return { email: entry.slice(0, at), reports: Number(entry.slice(at + 1)) };
  });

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

test("the cards follow who is below each person, at every level", async ({ browser }) => {
  test.setTimeout(300_000);
  let managers = 0;
  let others = 0;
  for (const [index, { email, reports }] of PEOPLE.entries()) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await signIn(page, email);

    // Home, or My profile for someone with only the Employee role.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const approvals = page.getByTestId("dashboard-approvals");
    const team = page.getByTestId("dashboard-team");
    console.log(`person ${index + 1}: ${reports} below, cards on ${new URL(page.url()).pathname}`);
    if (reports === 0) {
      others += 1;
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(approvals).toHaveCount(0);
      await expect(team).toHaveCount(0);
    } else {
      managers += 1;
      await expect(approvals).toBeVisible();
      await expect(team.locator(".nx-team-ring strong")).toHaveText(String(reports));
      const parts = await team.locator(".nx-team-legend dd strong").allInnerTexts();
      expect(parts.map(Number).reduce((sum, n) => sum + n, 0)).toBe(reports);
      // Everyone counted is named once; people still to start are listed as well.
      await expect(team.locator('[data-testid="team-person"]:not([data-status="starts"])')).toHaveCount(reports);
      // The link must lead to the team, not back to My profile.
      const link = team.getByRole("link", { name: "My team" });
      if ((await link.count()) > 0) {
        await link.click();
        await page.waitForURL((url) => url.pathname === "/me/team", { timeout: 30_000 });
        await page.goBack();
        await expect(team).toBeVisible();
        await page.waitForTimeout(1_000); // the page change fades
      }
      // A list that scrolls must show part of the next row, not stop between two.
      const clean = await team.locator(".nx-team-scroll").evaluate((box) => {
        if (box.scrollHeight <= box.clientHeight + 1) return false;
        const end = box.getBoundingClientRect().bottom;
        return ![...box.querySelectorAll(".nx-team-person")].some((row) => {
          const { top, bottom } = row.getBoundingClientRect();
          return top < end - 6 && bottom > end + 6;
        });
      });
      expect(clean, "the list looks finished but is not").toBe(false);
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
