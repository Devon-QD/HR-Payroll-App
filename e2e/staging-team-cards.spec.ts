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
  let fullCards = 0;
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
      // On Home a card with nothing to report is a link on the All clear line instead.
      const quietApprovals = page.locator('[data-clear-item="approvals"]');
      const quietTeam = page.locator('[data-clear-item="team"]');
      await expect(approvals.or(quietApprovals)).toBeVisible();
      await expect(team.or(quietTeam)).toBeVisible();
      const fullApprovals = (await approvals.count()) > 0;
      const fullTeam = (await team.count()) > 0;
      if (!fullApprovals) {
        await expect(quietApprovals).toHaveText("Approval cover in place");
        await expect(quietApprovals.getByRole("link")).toHaveAttribute("href", /^\//);
      }
      if (!fullTeam) {
        await expect(quietTeam).toHaveText("Your whole team is in");
        await expect(quietTeam.getByRole("link")).toHaveAttribute("href", /^\/(me\/team|people)/);
      }
      const cardsPath = new URL(page.url()).pathname;
      if (fullTeam) {
        fullCards += 1;
        await expect(team.locator(".nx-team-ring strong")).toHaveText(String(reports));
        const parts = await team.locator(".nx-team-legend dd strong").allInnerTexts();
        expect(parts.map(Number).reduce((sum, n) => sum + n, 0)).toBe(reports);
        // Names only for people who are away today: none when everyone is in.
        const away = parts.slice(1).map(Number).reduce((sum, n) => sum + n, 0);
        await expect(team.getByTestId("team-away")).toHaveCount(away > 0 ? 1 : 0);
        await expect(team.locator(".nx-team-away li")).toHaveCount(Math.min(away, 6));
      }
      // A tile opens its page when something is in it, and is plain text at zero.
      for (const label of fullApprovals ? ["Awaiting action", "Delegated to me", "Cover needed"] : []) {
        const tile = approvals.locator(".nx-team-tile").filter({ hasText: label });
        const value = Number(await tile.locator("dd").innerText());
        await expect(tile.getByRole("link"), `${label}: ${value}`).toHaveCount(value > 0 ? 1 : 0);
        if (value === 0) continue;
        const target = await tile.getByRole("link").getAttribute("href");
        console.log(`  ${label} ${value} -> ${target?.replace(/[a-z0-9]{20,}/, "<id>")}`);
        // On the number, not the words: the link lies over the whole tile, so
        // click that spot rather than wait for the number itself to be on top.
        await tile.locator("dd").click({ force: true });
        await page.waitForURL((url) => url.pathname === target!.split("?")[0], { timeout: 30_000 });
        await expect(page.locator("h1").first()).toBeVisible();
        await page.goto(cardsPath);
        await page.waitForLoadState("networkidle");
      }
      // The link must lead to the team, not back to My profile.
      const link = team.getByRole("link", { name: "My team" });
      if ((await link.count()) > 0) {
        await link.click();
        await page.waitForURL((url) => url.pathname === "/me/team", { timeout: 30_000 });
        await page.goBack();
        await expect(team).toBeVisible();
        await page.waitForTimeout(1_000); // the page change fades
      }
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
  // With everyone in, every team card is rightly a line on All clear: say so rather than fail on the day.
  if (fullCards === 0) test.info().annotations.push({ type: "not covered", description: "nobody is away today, so no full team card was shown" });
  expect(others, "someone without reports was checked").toBeGreaterThan(0);
});
