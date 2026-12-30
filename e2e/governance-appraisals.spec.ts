import { expect, test, type Browser, type Page } from "playwright/test";

import { signIn } from "./governance-helpers";

/**
 * Appraisals on Workflow Studio, and the exception queue, on the fictional
 * organisation from scripts/governance/demo.ts --live (a fresh database; can
 * run beside governance.spec.ts). Set GOVERNANCE_DEMO_PASSWORD.
 */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1440, height: 1000 } });

const problems: string[] = [];
const pages: Record<string, Page> = {};
const as = async (browser: Browser, who: string) => (pages[who] ??= await signIn(browser, who, PASSWORD, problems));
// Seven people take part: only those in the current test keep a page open.
test.afterEach(async () => { for (const who of Object.keys(pages)) { await pages[who]!.context().close(); delete pages[who]; } });
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/apr-${name}.png`, fullPage: true }) : Promise.resolve());
const main = (page: Page) => page.locator("main");
let url = "";
const open = async (browser: Browser, who: string) => { const page = await as(browser, who); await page.goto(url); await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible(); return page; };

async function rate(page: Page, value: number) {
  const form = page.getByTestId("appraisal-rating-form");
  await expect(form).toBeVisible();
  for (const group of await form.getByRole("radiogroup").all()) await group.locator("label").filter({ has: page.locator(`input[value="${value}"]`) }).click();
  for (const box of await form.locator("textarea").all()) await box.fill("What I saw this year.");
  await form.getByTestId("appraisal-submit-ratings").click();
  await expect(form).toBeHidden({ timeout: 30_000 });
}
async function signOff(page: Page, side: "employee" | "supervisor", name: string) {
  const form = page.getByTestId(`appraisal-sign-${side}`);
  await form.getByTestId("appraisal-sign-agree").check();
  await form.getByTestId("appraisal-sign-name").fill(name);
  await form.getByTestId("appraisal-sign-submit").click();
  await expect(form).toBeHidden({ timeout: 30_000 });
}

test("HR starts a round, and one nobody can evaluate waits in the queue", async ({ browser }) => {
  const hr = await as(browser, "alicia");
  await hr.goto("/appraisals/rounds/new");
  await hr.getByTestId("round-title").fill("2026 appraisals");
  await hr.getByTestId("round-template").selectOption({ label: "Officer appraisal" });
  await hr.getByTestId("round-kind").selectOption("ANNUAL");
  for (const [name, value] of [["periodStart", "2026-01-01"], ["periodEnd", "2026-12-31"], ["selfDueDate", "2027-02-10"], ["supervisorDueDate", "2027-02-20"]] as const) await hr.getByTestId(`round-${name}`).fill(value);
  await hr.getByTestId("round-audience-SELECTED").check();
  for (const name of ["Maya James", "Gita Moore"]) await hr.getByTestId("round-people").getByLabel(name).check();
  await hr.getByTestId("round-create").click();
  await hr.waitForURL(/\/appraisals\/rounds\/(?!new)/, { timeout: 120_000 });

  await hr.goto("/governance/exceptions");
  const held = hr.getByTestId("exceptions-held");
  await expect(held).toContainText("Gita Moore");
  await expect(held).not.toContainText("Maya James");
  await shot(hr, "queue");
  await held.getByRole("button", { name: "Choose officer" }).first().click();
  const box = hr.getByRole("dialog");
  await box.locator("select").selectOption({ label: "Omar Pierre" });
  await box.locator("textarea").fill("Agreed with the Chairman.");
  await shot(hr, "queue-assign");
  await box.getByRole("button", { name: "Send to officer" }).click();
  await expect(held).toBeHidden({ timeout: 30_000 });

  // Someone without the permission gets no queue.
  const maya = await as(browser, "maya");
  await maya.goto("/governance/exceptions");
  await expect(main(maya)).not.toContainText("Gita Moore");
});

test("both rate on their own, then a second reviewer the employee is not told about", async ({ browser }) => {
  const maya = await as(browser, "maya");
  await maya.goto("/appraisals");
  await main(maya).getByRole("link", { name: /2026 appraisals|maya james/i }).first().click();
  await maya.waitForURL(/\/appraisals\/[a-z0-9]{10,}/);
  url = new URL(maya.url()).pathname;
  await expect(maya.getByTestId("appraisal-rating-form")).toBeVisible();
  await shot(maya, "self");
  await rate(maya, 4);
  await expect(maya.getByTestId("appraisal-ratings")).toHaveCount(0);

  const sam = await open(browser, "sam");
  await expect(main(sam)).not.toContainText("What I saw this year.");
  await rate(sam, 2);

  const omar = await open(browser, "omar");
  await expect(omar.getByTestId("appraisal-ratings")).toHaveCount(0);
  await expect(main(omar)).not.toContainText("What I saw this year.");
  await omar.getByTestId("appraisal-rating-form").locator('textarea[name="comment"]').waitFor();
  await shot(omar, "reviewer");
  await rate(omar, 3);

  await maya.goto(url);
  await expect(maya.getByTestId("appraisal-reviews")).toHaveCount(0);
  await expect(main(maya)).not.toContainText("Omar");
  await shot(maya, "waiting");
});

test("the employee disagrees, the earlier ratings are kept, and signing is not agreeing", async ({ browser }) => {
  const sam = await open(browser, "sam");
  await expect(sam.getByTestId("appraisal-reviews")).toContainText("Omar Pierre");
  const finals = sam.getByTestId("appraisal-finalise-form");
  await finals.locator('textarea[name="supervisorComments"]').fill("A steady year.");
  await shot(sam, "finals");
  await finals.getByTestId("appraisal-finalise-submit").click();
  await expect(finals).toBeHidden({ timeout: 30_000 });

  const maya = await open(browser, "maya");
  await maya.getByTestId("appraisal-open-query").click();
  await maya.getByTestId("appraisal-query-reason").fill("I met every target this year.");
  await shot(maya, "respond");
  await maya.getByTestId("appraisal-query-submit").click();
  await expect(maya.getByTestId("appraisal-review-forms")).toBeHidden({ timeout: 30_000 });

  await sam.goto(url);
  const answer = sam.getByTestId("appraisal-answer-form");
  await expect(answer).toBeVisible();
  await answer.locator('input[value="ADJUSTED"]').check();
  await answer.locator('input[type="number"]').first().fill("4");
  await answer.getByTestId("appraisal-query-response").fill("Fair point on accuracy.");
  await shot(sam, "answer");
  await answer.getByTestId("appraisal-answer-submit").click();
  await expect(answer).toBeHidden({ timeout: 30_000 });
  await expect(sam.getByTestId("appraisal-revisions")).toContainText("Version 1");

  await maya.goto(url);
  await signOff(maya, "employee", "Maya James");
  await expect(main(maya)).toContainText("I met every target this year.");
  await sam.goto(url);
  await signOff(sam, "supervisor", "Sam Uddin");

  // Then HR, and the next level up.
  for (const who of ["alicia", "femi", "gita"]) {
    const page = await open(browser, who).catch(() => null);
    const form = page?.getByTestId("appraisal-stage-form");
    if (!page || !form || !(await form.isVisible().catch(() => false))) continue;
    await shot(page, `stage-${who}`);
    await form.getByTestId("appraisal-stage-submit").click();
    await expect(form).toBeHidden({ timeout: 30_000 });
  }
  await maya.goto(url);
  await expect(maya.getByTestId("appraisal-appeal")).toContainText("You can appeal until");
  await maya.goto(`${url}/print`);
  await expect(maya.locator("body")).toContainText("The employee disagreed");
  await expect(maya.locator("body")).not.toContainText("Omar");
  await shot(maya, "print");
});

test("an appeal is decided by someone with no part in it", async ({ browser }) => {
  const maya = await open(browser, "maya");
  await maya.getByTestId("appraisal-appeal-open").click();
  await maya.getByTestId("appraisal-appeal-reason").fill("Teamwork was not looked at again.");
  await maya.getByTestId("appraisal-appeal-submit").click();
  await expect(maya.getByTestId("appraisal-appeal")).toContainText("Teamwork was not looked at again.", { timeout: 30_000 });

  const sam = await open(browser, "sam");
  await expect(sam.getByTestId("appraisal-appeal-decision")).toHaveCount(0);

  const hema = await open(browser, "hema");
  const decision = hema.getByTestId("appraisal-appeal-decision");
  await expect(decision.getByTestId("appraisal-appeal-uphold")).toBeDisabled();
  await decision.locator('input[type="number"]').last().fill("5");
  await decision.getByTestId("appraisal-appeal-note").fill("The evidence supports a higher rating.");
  await shot(hema, "appeal");
  await decision.getByTestId("appraisal-appeal-uphold").click();
  await expect(decision).toBeHidden({ timeout: 30_000 });

  await maya.goto(url);
  await expect(maya.getByTestId("appraisal-appeal")).toContainText("The evidence supports a higher rating.");
  await expect(maya.getByTestId("appraisal-revisions")).toContainText("Version 2");
  await maya.setViewportSize({ width: 390, height: 844 });
  await maya.goto(url);
  await expect(maya.getByTestId("appraisal-appeal")).toBeVisible();
  expect(await maya.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await shot(maya, "phone");
});

test("settings offer the way back, and the queue fits a phone", async ({ browser }) => {
  const hr = await as(browser, "alicia");
  await hr.goto("/settings/approvals?tab=advanced");
  await expect(hr.getByTestId("activation-appraisals")).toContainText("New rounds then use the earlier process");
  await shot(hr, "settings");
  await hr.setViewportSize({ width: 390, height: 844 });
  await hr.goto("/governance/exceptions");
  await expect(main(hr)).toBeVisible();
  expect(await hr.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test("no page reported an error", () => {
  expect(problems).toEqual([]);
});
