import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave, signIn } from "./governance-helpers";

/** Notices, progress and Needs you, with the phone, keyboard and reduced-motion checks. Needs a fresh demo database, as governance.spec.ts does. */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.describe.configure({ mode: "serial", timeout: 180_000 });
test.use({ viewport: { width: 1440, height: 1000 } });

const problems: string[] = [];
const as = (browser: Browser, who: string): Promise<Page> => signIn(browser, who, PASSWORD, problems);
// A picture hides the text cursor by editing the page, so the page must have started first.
const shot = async (page: Page, name: string) => { if (SHOTS) { await page.waitForLoadState("networkidle"); await page.screenshot({ path: `${SHOTS}/notices-${name}.png`, fullPage: true }); } };
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
let leaveId = "";

test("the notices are chosen in Approvals, and wrong figures are refused", async ({ browser }) => {
  const alicia = await as(browser, "alicia");
  await alicia.goto("/settings/approvals?tab=away");
  const form = alicia.getByTestId("notice-settings");
  await expect(form.getByText("Always").first()).toBeVisible();
  await form.getByLabel("Warn before a deadline (hours)").fill("900");
  await alicia.getByTestId("notice-save").click();
  await expect(form.getByRole("alert")).toContainText("between 1 and 240");
  await form.getByLabel("Warn before a deadline (hours)").fill("36");
  await form.getByLabel("Most reminders for one piece of work").fill("4");
  await alicia.getByTestId("notice-save").click();
  await expect(alicia.getByText("Saved.").first()).toBeVisible();
  await alicia.reload();
  await expect(form.getByLabel("Warn before a deadline (hours)")).toHaveValue("36");
  await expect(form.getByLabel("Most reminders for one piece of work")).toHaveValue("4");
  await shot(alicia, "settings");
  await alicia.setViewportSize({ width: 390, height: 844 });
  await fits(alicia);
  await shot(alicia, "settings-phone");
});

test("the employee sees where the request is, and that it came back to them", async ({ browser }) => {
  const maya = await as(browser, "maya");
  leaveId = await applyForLeave(maya);
  await maya.goto(`/people/leave/${leaveId}`);
  const progress = maya.getByTestId("request-progress");
  await expect(progress).toContainText("With Sam Uddin");
  await expect(progress.locator('[aria-current="step"]')).toHaveCount(1);
  await shot(maya, "progress");

  // Only the employee has it: an officer sees the workflow itself.
  const sam = await as(browser, "sam");
  await sam.goto(`/people/leave/${leaveId}`);
  const decision = sam.getByTestId("governed-decision");
  await expect(decision).toBeVisible();
  await expect(sam.getByTestId("request-progress")).toHaveCount(0);
  await decision.locator("textarea").first().fill("Please move it a week later.");
  await decision.getByRole("button", { name: /return|send back/i }).first().click();
  await expect(decision).toBeHidden({ timeout: 30_000 });

  await maya.reload();
  await expect(progress).toContainText("Please move it a week later.");
  await expect(maya.getByTestId("progress-todo")).toContainText("Correct it");
  await maya.goto("/");
  await expect(maya.locator("main")).toContainText("Correct your");
  await shot(maya, "home");
  await maya.goto("/inbox");
  await expect(maya.locator(`main a[href*="${leaveId}"]`).first()).toBeVisible();
});

test("on a phone, by keyboard, and with reduced motion", async ({ browser }) => {
  const maya = await as(browser, "maya");
  await maya.setViewportSize({ width: 390, height: 844 });
  await maya.goto(`/people/leave/${leaveId}`);
  await expect(maya.getByTestId("request-progress")).toBeVisible();
  await fits(maya);
  await shot(maya, "progress-phone");

  const alicia = await as(browser, "alicia");
  await alicia.emulateMedia({ reducedMotion: "reduce" });
  await alicia.goto("/settings/approvals?tab=away");
  const email = alicia.getByTestId("notice-settings").getByRole("checkbox").first();
  await email.focus();
  const before = await email.isChecked();
  await alicia.keyboard.press("Space");
  expect(await email.isChecked()).toBe(!before);
  await alicia.keyboard.press("Tab");
  await expect(email).not.toBeFocused();

  for (const path of ["/settings/approvals?tab=away", "/people/structure", "/governance/studio"]) {
    await alicia.goto(path);
    await expect(alicia.locator("main h1").first()).toBeVisible();
    // Nothing keeps moving for someone who asked for less motion.
    const moving = await alicia.evaluate(() => document.getAnimations().filter((a) => {
      const t = a.effect?.getComputedTiming();
      return a.playState === "running" && t != null && (t.iterations === Infinity || Number(t.duration) > 200);
    }).map((a) => (a as CSSAnimation).animationName ?? "transition"));
    expect(moving, path).toEqual([]);
  }
});

test("a stage is changed in the Studio without a mouse", async ({ browser }) => {
  const alicia = await as(browser, "alicia");
  await alicia.goto("/governance/studio");
  await alicia.getByRole("link", { name: /^Vacation/ }).first().focus();
  await alicia.keyboard.press("Enter");
  const drawing = alicia.locator("button[aria-pressed]").filter({ hasText: "HR record" }).first();
  await expect(drawing).toBeVisible();
  await drawing.focus();
  await alicia.keyboard.press("Enter");
  await expect(drawing).toHaveAttribute("aria-pressed", "true");
  const name = alicia.getByTestId("stage-panel").getByLabel("Name", { exact: true });
  await name.focus();
  await alicia.keyboard.press("End");
  await alicia.keyboard.type(" check");
  await alicia.getByRole("button", { name: "Save draft" }).focus();
  await alicia.keyboard.press("Enter");
  await expect(alicia.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(alicia.locator("button[aria-pressed]").filter({ hasText: "HR record check" }).first()).toBeVisible();
});

test("no page reported an error", () => expect(problems).toEqual([]));
