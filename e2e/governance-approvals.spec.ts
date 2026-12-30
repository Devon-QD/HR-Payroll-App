import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave, signIn } from "./governance-helpers";

/** Settings → Approvals on the fictional organisation (scripts/governance/demo.ts --live). Needs a fresh demo database. */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1440, height: 1000 } });

const problems: string[] = [];
const as = (browser: Browser, who: string): Promise<Page> => signIn(browser, who, PASSWORD, problems);
const main = (page: Page) => page.locator("main");
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/approvals-${name}.png`, fullPage: true }); };

/** Writes the sentence step by step and saves it. */
async function policy(page: Page, kind: string, steps: [who: string | RegExp, does: string][]) {
  await page.goto(`/settings/approvals/${kind}`);
  const editor = page.getByTestId("policy-editor"), rows = editor.locator("ol > li");
  await expect(editor).toBeVisible();
  while ((await rows.count()) > steps.length) await editor.getByRole("button", { name: /^Remove step/ }).last().click();
  while ((await rows.count()) < steps.length) await editor.getByRole("button", { name: "Add a step" }).click();
  for (const [i, [who, does]] of steps.entries()) {
    const select = rows.nth(i).locator("select").first();
    await select.selectOption((await select.locator("option").filter({ hasText: who }).first().getAttribute("value"))!);
    await rows.nth(i).locator("select").nth(1).selectOption({ label: does });
  }
}
const save = async (page: Page) => {
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(/^Saved\. New requests follow it now/).first()).toBeVisible();
};

test("one vacation policy reaches each person's own supervisor, then the General Manager", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/settings/approvals?tab=away");
  await page.getByLabel("Who decides for the person at the top").selectOption({ label: "Alicia Thompson" });
  await page.getByRole("button", { name: "Save policy" }).click();
  await expect(page.getByText("Saved.", { exact: true }).first()).toBeVisible();
  await policy(page, "leave.vacation", [["Their direct supervisor", "Acknowledges"], [/^General Manager/, "Approves"]]);
  await expect(page.getByTestId("policy-sentence")).toContainText("General Manager");
  // Before anything is saved, each person's own route is shown.
  await expect(main(page)).toContainText("Sam Uddin acknowledges. Gita Moore approves.");
  await expect(main(page)).toContainText("Rita Alleyne acknowledges. Gita Moore approves.");
  await shot(page, "vacation");
  await save(page);
  await page.goto("/settings/approvals");
  await expect(page.getByTestId("policy-leave.vacation")).toContainText("General Manager");
  // Ben keeps the shorter route set for his position, and the page says so.
  await expect(page.getByTestId("policy-leave.vacation")).toContainText("1 person has an exception");
  await shot(page, "policies");
});

test("vacation is acknowledged, then approved, and the employee and HR are told", async ({ browser }) => {
  const maya = await as(browser, "maya");
  const id = await applyForLeave(maya);
  for (const [who, does] of [["sam", /^acknowledge/i], ["gita", /^approve/i]] as const) {
    const officer = await as(browser, who);
    await officer.goto(`/people/leave/${id}`);
    const button = officer.getByTestId("governed-decision").getByRole("button", { name: does });
    // Sam can acknowledge and nothing more.
    if (who === "sam") await expect(officer.getByTestId("governed-decision").getByRole("button", { name: /^approve/i })).toHaveCount(0);
    await button.click();
    await expect(button).toBeHidden({ timeout: 30_000 });
  }
  await maya.goto(`/people/leave/${id}`);
  await expect(main(maya)).toContainText("Approved");
  const hr = await as(browser, "hema");
  await hr.goto("/notifications?view=notifications");
  await expect(main(hr).getByText(/Approved: .*[Ll]eave/).first()).toBeAttached();
});

test("a requisition or claim takes the policy too", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await policy(page, "expense.claim", [["Their direct supervisor", "Acknowledges"]]);
  await expect(page.getByRole("alert").filter({ hasText: "The last step must approve" })).toBeVisible();
  await policy(page, "expense.claim", [["Their direct supervisor", "Approves"]]);
  await save(page);
  await shot(page, "expense");
  await page.goto("/payroll/settings/expense-categories");
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByLabel("Name").fill("Travel");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("expense-categories")).toContainText("Travel");

  const maya = await as(browser, "maya");
  await maya.goto("/me/expenses");
  await maya.getByTestId("new-expense-claim").click();
  await maya.getByLabel("Category").selectOption({ index: 1 });
  await maya.getByLabel("Amount").fill("80");
  await maya.getByLabel("What was it for?").fill("Taxi to the bank");
  await maya.locator('input[name="receipt"]').setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
  await maya.getByRole("button", { name: "Send for approval" }).click();
  await expect(maya.getByTestId("expenses-mine")).toContainText("Taxi to the bank");

  const sam = await as(browser, "sam");
  await sam.goto("/expenses");
  await main(sam).getByRole("link").filter({ hasText: "Taxi to the bank" }).first().click();
  await sam.waitForURL(/\/expenses\/[a-z0-9]{10,}/);
  const form = sam.getByTestId("governed-decision");
  await expect(form).toBeVisible();
  await shot(sam, "claim");
  await form.getByRole("button", { name: /^approve/i }).click();
  await expect(form).toBeHidden({ timeout: 30_000 });
  await maya.goto(new URL(sam.url()).pathname);
  await expect(main(maya)).toContainText("Approved");
});

test("the tabs, and the old addresses", async ({ browser }) => {
  const page = await as(browser, "alicia");
  for (const tab of ["people", "exceptions", "away", "advanced"]) {
    await page.goto(`/settings/approvals?tab=${tab}`);
    await expect(main(page).locator("h1")).toHaveText("Approvals");
    await shot(page, tab);
  }
  for (const [from, to] of [["/governance/relationships", /\?tab=exceptions$/], ["/governance/settings", /\?tab=away$/], ["/people/leave/workflow", /\/settings\/approvals$/], ["/people/structure?tab=route", /\?tab=people/]] as const) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to);
  }
});

test("no page reported an error", () => expect(problems).toEqual([]));
