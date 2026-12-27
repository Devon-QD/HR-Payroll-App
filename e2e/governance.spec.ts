import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave, week } from "./governance-helpers";

/**
 * Governance engine in the browser, on the fictional organisation made by
 * scripts/governance/demo.ts (run with --live). Needs a fresh demo database:
 *   GOVERNANCE_DEMO_PASSWORD=… PLAYWRIGHT_BASE_URL=http://127.0.0.1:3177 npx playwright test e2e/governance.spec.ts
 */
const PASSWORD = process.env.GOVERNANCE_DEMO_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
test.skip(!PASSWORD, "needs the governance demo database");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1440, height: 1000 } });

const problems: string[] = [];
async function as(browser: Browser, who: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => problems.push(`${who} ${page.url()}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${who} ${page.url()}: ${m.text().slice(0, 300)}`); });
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(`${who}@example.test`);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/gov-${name}.png` }) : Promise.resolve());
const main = (page: Page) => page.locator("main");

const apply = (page: Page, offsetWeeks?: number) => applyForLeave(page, offsetWeeks, (name) => shot(page, name));

async function sign(page: Page, id: string, button: RegExp, comment?: string) {
  await page.goto(`/people/leave/${id}`);
  const form = page.getByTestId("governed-decision");
  await expect(form).toBeVisible();
  if (comment) await form.locator("textarea").fill(comment);
  const action = form.getByRole("button", { name: button });
  await action.click();
  // The same person may also be in the pool for the next stage, so look for this action only.
  await expect(action).toBeHidden({ timeout: 30_000 });
}

let leaveId = "";

test("an employee applies and each officer signs in their own capacity", async ({ browser }) => {
  const maya = await as(browser, "maya");
  leaveId = await apply(maya);
  await shot(maya, "submitted");

  const sam = await as(browser, "sam");
  await sam.goto("/people/leave/approvals");
  await expect(main(sam)).toContainText("Maya James");
  await shot(sam, "approvals");
  await sign(sam, leaveId, /^recommend/i);

  // The Finance Manager is away: the Administration Manager signs for them.
  const alicia = await as(browser, "alicia");
  await alicia.goto(`/people/leave/${leaveId}`);
  await expect(alicia.getByTestId("governed-decision")).toContainText("signing for Femi Noel");
  await shot(alicia, "on-behalf");
  await sign(alicia, leaveId, /^approve/i);

  const hema = await as(browser, "hema");
  await sign(hema, leaveId, /^acknowledge/i);
  await expect(main(hema)).toContainText(/on behalf of the Finance Manager under temporary signing authority TAC-\d{4}-0001/);
  await shot(hema, "finished");

  await maya.goto("/notifications");
  await main(maya).getByText(/^Notifications\s*1$/).filter({ visible: true }).first().click();
  await expect(main(maya)).toContainText(/approved/i);
  // The employee opens the same record from the notice.
  await maya.goto(`/people/leave/${leaveId}`);
  await expect(main(maya)).toContainText(/approved/i);
  await shot(maya, "employee-result");
});

test("the same title with a shorter route is approved by one officer", async ({ browser }) => {
  const ben = await as(browser, "ben");
  const id = await apply(ben);
  const alicia = await as(browser, "alicia");
  await sign(alicia, id, /^approve/i);
  await expect(main(alicia)).toContainText(/approved/i);
});

test("new dates on approved leave wait for agreement, then apply", async ({ browser }) => {
  const ben = await as(browser, "ben");
  const id = await apply(ben, 14);
  const alicia = await as(browser, "alicia");
  await sign(alicia, id, /^approve/i);
  const { from, to } = week(14);
  const shorter = new Date(`${to}T00:00:00Z`);
  shorter.setUTCDate(shorter.getUTCDate() - 1);
  await ben.goto(`/people/leave/${id}`);
  const form = ben.getByTestId("change-dates");
  // Typing before the page is interactive is not seen by the form, so retry.
  await expect(async () => {
    await form.getByLabel("Last day").fill("");
    await form.getByLabel("Last day").fill(shorter.toISOString().slice(0, 10));
    await form.getByLabel("Reason").fill("");
    await form.getByLabel("Reason").fill("Back a day early");
    await expect(form.getByRole("button", { name: "Ask for these dates" })).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await form.getByRole("button", { name: "Ask for these dates" }).click();
  await expect(ben.getByTestId("pending-change")).toContainText("4 days");
  await expect(form).toBeHidden();
  await ben.evaluate(() => window.scrollTo(0, 0));
  await shot(ben, "change-pending");
  // It reaches the same officer's list, named as a change.
  await alicia.goto("/people/leave/approvals");
  await expect(main(alicia)).toContainText("Change of leave dates");
  await sign(alicia, id, /^approve/i);
  await ben.goto(`/people/leave/${id}`);
  await expect(main(ben)).toContainText("Earlier changes");
  await expect(main(ben)).toContainText("Agreed");
  await expect(ben.getByTestId("change-dates").getByLabel("Last day")).toHaveValue(shorter.toISOString().slice(0, 10));
  await expect(ben.getByTestId("change-dates").getByLabel("First day")).toHaveValue(from);
  await ben.getByTestId("change-dates").scrollIntoViewIfNeeded();
  await shot(ben, "change-done");
});

let noticeId = "";
test("an absence is reported, acknowledged and turned into a leave application", async ({ browser }) => {
  const maya = await as(browser, "maya");
  await maya.goto("/me/leave");
  await maya.getByRole("button", { name: "Report an absence" }).click();
  const form = maya.getByTestId("absence-form");
  await expect(async () => {
    await form.getByLabel("Reason").selectOption("");
    await form.getByLabel("Reason").selectOption("SICK");
    await expect(form.getByRole("button", { name: "Send notice" })).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const from = await form.getByLabel("First day absent").inputValue();
  await form.getByLabel("Last day, if known").fill(from);
  await shot(maya, "absence-form");
  await form.getByRole("button", { name: "Send notice" }).click();
  await maya.waitForURL(/\/people\/leave\/absences\/(?!new)[a-z0-9]{10,}/);
  noticeId = new URL(maya.url()).pathname.split("/").pop()!;
  await expect(maya.getByTestId("absence-notice")).toContainText("Sick");
  await expect(maya.getByTestId("governed-decision")).toHaveCount(0);

  const sam = await as(browser, "sam");
  await sam.goto("/people/leave/approvals");
  await expect(main(sam)).toContainText("Absence notice");
  await shot(sam, "absence-approvals");
  // The To do list opens it too.
  await sam.goto("/notifications");
  await main(sam).getByText("Absence · Maya James").filter({ visible: true }).first().click();
  await expect(sam.getByTestId("absence-notice").filter({ visible: true }).first()).toContainText("Sick");
  await sam.goto("/");
  await expect(main(sam)).toContainText("Absent · Maya James");
  await sam.goto(`/people/leave/absences/${noticeId}`);
  const sign = sam.getByTestId("governed-decision").getByRole("button", { name: /^acknowledge/i });
  await sign.click();
  await expect(sign).toBeHidden({ timeout: 30_000 });
  await expect(sam.getByTestId("absence-notice")).toBeVisible();
  await expect(main(sam)).toContainText("Received");
  await shot(sam, "absence-received");

  await maya.goto("/me/leave");
  await expect(main(maya)).toContainText("Absence notices");
  await shot(maya, "absence-mine");
  await maya.goto(`/people/leave/absences/${noticeId}`);
  await maya.getByRole("button", { name: "Apply for leave" }).click();
  await maya.waitForURL(/\/me\/leave\/new\?from=/);
  await expect(main(maya)).not.toContainText("Page not found");
});

test("HR reports an absence for someone without an account, and others cannot see notices", async ({ browser }) => {
  const hema = await as(browser, "hema");
  await hema.goto("/people/leave/absences/new");
  const form = hema.getByTestId("absence-form");
  await expect(async () => {
    await form.getByLabel("Who is absent").selectOption({ label: "Dev Maharaj" });
    await form.getByLabel("Reason").selectOption("OTHER");
    await expect(form.getByRole("button", { name: "Send notice" })).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await form.getByRole("button", { name: "Send notice" }).click();
  await hema.waitForURL(/\/people\/leave\/absences\/(?!new)[a-z0-9]{10,}/);
  await expect(main(hema)).toContainText("return not known yet");
  await hema.goto("/people/leave/absences");
  await expect(main(hema)).toContainText("Maya James");
  await shot(hema, "absence-list");
  const kofi = await as(browser, "kofi");
  for (const path of [`/${noticeId}`, "", "/new"]) {
    await kofi.goto(`/people/leave/absences${path}`);
    await expect(main(kofi)).toContainText("Page not found");
  }
});

test("the chart opens at a size that can be read", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/people/structure");
  for (const view of ["people", "context:leave.sick"]) {
    await page.goto(`/people/structure?view=${view}`);
    await expect(async () => { expect(Number((await main(page).innerText()).match(/(\d+)%/)?.[1])).toBeGreaterThanOrEqual(80); }).toPass({ timeout: 15_000 });
  }
  // The person at the top is in sight, below the toolbar, on a computer and on a phone.
  for (const [name, width] of [["chart-open", 1440], ["chart-open-phone", 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/people/structure");
    const chart = page.getByTestId("organisation-chart");
    await expect(async () => {
      const card = (await chart.locator("svg").getByText("Gita Moore").first().boundingBox())!;
      const bar = (await chart.getByRole("button", { name: "Left to right" }).boundingBox())!;
      const canvas = (await chart.boundingBox())!;
      expect(card.y).toBeGreaterThan(bar.y + bar.height);
      expect(card.x).toBeGreaterThanOrEqual(canvas.x);
      expect(card.x + card.width).toBeLessThanOrEqual(canvas.x + canvas.width);
    }).toPass({ timeout: 15_000 });
    await shot(page, name);
  }
});

test("nobody else can open or sign the request", async ({ browser }) => {
  const kofi = await as(browser, "kofi");
  await kofi.goto(`/people/leave/${leaveId}`);
  await expect(main(kofi)).toContainText("Page not found");
  // The structure page needs the staff directory. Old links follow the same rule.
  for (const path of ["/people/structure", "/governance/chart", "/governance/structure"]) {
    await kofi.goto(path);
    await expect(kofi).toHaveURL(/\/me$/);
  }
  for (const path of ["people", "relationships", "studio", "settings"]) {
    await kofi.goto(`/governance/${path}`);
    await expect(main(kofi)).toContainText("Page not found");
  }
});

test("chart, matrix and Studio edits save and agree with each other", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/governance/studio");
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByLabel("Name").fill("Stores vacation");
  await page.getByText("One approval", { exact: true }).click();
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/studio\/[a-z0-9]{10,}/);
  // It opens on Quick; reminders and conditions are on Custom.
  await page.getByRole("group", { name: "Editing level" }).getByRole("button", { name: "custom" }).click();
  await page.getByRole("button", { name: "Add a stage here" }).last().click();
  const panel = page.getByTestId("stage-panel");
  await panel.getByLabel("Name").fill("HR record");
  await panel.getByLabel("Action").selectOption("ACKNOWLEDGE");
  await panel.getByLabel("Officer", { exact: true }).selectOption("CAPABILITY");
  await page.getByRole("button", { name: "Validate" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ready to publish" })).toBeVisible();
  await shot(page, "studio");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByLabel("What changed").fill("First version");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("button", { name: "Publish now" })).toBeHidden();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(main(page)).toContainText("Live");
  await page.getByRole("tab", { name: "Simulation" }).click();
  await page.getByLabel("Employee", { exact: true }).selectOption({ label: "Kofi George · Stores Clerk · SC-001" });
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(main(page)).toContainText("This request would end as approved.");
  await expect(main(page)).toContainText("Rita Alleyne");
  await shot(page, "simulation");
});

test("a workflow can be renamed and deleted, but not while people need it", async ({ browser }) => {
  const page = await as(browser, "alicia");
  const make = async (name: string) => {
    await page.goto("/governance/studio");
    await page.getByRole("button", { name: "New workflow" }).first().click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Create draft" }).click();
    await page.waitForURL(/studio\/[a-z0-9]{10,}/);
  };
  const choose = async (name: string, item: string) => {
    await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await make("Made by mistake");
  // From the designer: a new name, then delete, which returns to the list.
  await choose("Made by mistake", "Edit details");
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill("Second thoughts");
  await page.getByLabel("Description (optional)").fill("To be removed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Actions for Second thoughts" })).toBeVisible();
  await choose("Second thoughts", "Delete");
  await page.getByRole("button", { name: "Delete workflow" }).click();
  await page.waitForURL(/\/governance\/studio$/);
  await expect(main(page)).not.toContainText("Second thoughts");
  // Its name can be used again, and the list has the same menu.
  await make("Second thoughts");
  await page.goto("/governance/studio");
  await page.getByRole("button", { name: "Actions for Second thoughts" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Edit stages", "Edit details", "Make a copy", "Archive", "Delete"]);
  await shot(page, "studio-menu");
  await page.keyboard.press("Escape");
  await choose("Second thoughts", "Delete");
  await shot(page, "studio-delete");
  await page.getByRole("button", { name: "Delete workflow" }).click();
  await expect(main(page)).not.toContainText("Second thoughts");
  // Leave runs on this one, and nothing else would cover these people.
  await choose("Vacation leave", "Delete");
  await expect(page.getByRole("dialog")).toContainText("All leave");
  await page.getByRole("button", { name: "Delete workflow" }).click();
  await expect(main(page).getByRole("alert")).toContainText("would have no workflow");
  await shot(page, "studio-delete-refused");
});

test("a chart move is reviewed first, and a circle is refused", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/people/structure?view=positions");
  const card = (name: RegExp) => page.getByRole("button", { name }).first();
  const moveUnder = async (title: string, manager: string) => {
    const line = page.getByLabel(`${title} reports to`, { exact: true });
    await line.selectOption((await line.locator("option").filter({ hasText: manager }).first().getAttribute("value"))!);
    await page.getByRole("button", { name: "Review", exact: true }).click();
  };
  await card(/^Clerk.*CL-001/).click();
  await moveUnder("Clerk", "Administration Manager");
  const review = page.getByTestId("impact-review");
  await expect(review).toContainText("Carla Baptiste");
  await shot(page, "chart-review");
  await page.getByRole("button", { name: /^(Save change|Change it now)$/ }).click();
  await expect(review).toBeHidden();
  // The table shows what the chart saved.
  await page.goto("/governance/relationships");
  await expect(page.getByRole("row").filter({ hasText: "Carla Baptiste" })).toContainText("Alicia Thompson");

  // The position panel does not offer anyone below. The person's card does, and the review refuses it.
  await page.goto("/people/structure");
  await card(/^Femi Noel/).click();
  const under = await page.getByLabel("New officer").locator("option").filter({ hasText: "Accounts Supervisor" }).first().getAttribute("value");
  await page.getByLabel("New officer").selectOption(under!);
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(review.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Save change|Change it now)$/ })).toBeDisabled();
  await shot(page, "chart-circle");
});

test("one Organisation page: chart, positions, what needs attention, and printing", async ({ browser }) => {
  const page = await as(browser, "alicia");
  // Old addresses lead here and keep what they asked for.
  await page.goto("/governance/structure");
  await expect(page).toHaveURL(/\/people\/structure\?tab=structure$/);
  await page.goto("/governance/chart?view=positions");
  await expect(page).toHaveURL(/\/people\/structure\?view=positions$/);
  await expect(page.getByLabel("Chart view")).toHaveValue("positions");
  await expect(page.getByRole("button", { name: /^Clerk.*CL-001/ }).first()).toBeVisible();
  await shot(page, "organisation-chart");

  // A new position, then its panel, where everything about it is.
  await page.getByTestId("org-tab-structure").click();
  await expect(main(page)).toContainText("Maya James");
  await page.getByRole("button", { name: "Actions for Stores" }).click();
  await page.getByRole("menuitem", { name: "New position" }).click();
  const form = page.getByRole("dialog");
  await form.locator('input[name="role"]').fill("Stores Assistant");
  await form.locator('input[name="code"]').fill("SA-001");
  await form.getByRole("button", { name: "Create position" }).click();
  const panel = page.getByTestId("org-position-details");
  await expect(panel).toContainText("SA-001");
  await expect(panel.getByRole("button", { name: "Assign employee" })).toBeVisible();
  await panel.getByLabel("Classification").selectOption({ label: "Officer" });
  await expect(page.getByText(/saved|updated/i).first()).toBeVisible();
  await panel.getByLabel("Stores Assistant reports to").selectOption((await panel.locator("option").filter({ hasText: "Stores Supervisor" }).first().getAttribute("value"))!);
  await panel.getByRole("button", { name: "Review", exact: true }).click();
  await page.getByRole("button", { name: /^(Save change|Change it now)$/ }).click();
  await expect(panel).toBeVisible();
  await shot(page, "organisation-position");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  const row = main(page).getByRole("button", { name: /Stores Assistant/ });
  await expect(row).toContainText("Reports to Stores Supervisor");
  await expect(row).toContainText("Officer");
  await shot(page, "organisation-structure");

  await page.getByTestId("org-tab-attention").click();
  await expect(main(page)).toContainText("Vacant positions");
  await expect(main(page)).toContainText("Stores Assistant");
  await shot(page, "organisation-attention");

  // The chart has it too. A person's card leads to their approval path.
  await page.goto("/people/structure");
  await page.getByRole("button", { name: /^Maya James/ }).click();
  await page.getByRole("button", { name: "Approval path", exact: true }).click();
  await expect(page.getByTestId("approval-path")).toContainText("Maya applies for leave");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Printing shows the whole chart by itself, then tidies up.
  await page.evaluate(() => { window.print = () => { document.body.dataset.printed = String(document.querySelectorAll(".org-chart-print [data-node]").length); }; });
  await page.getByRole("button", { name: "Print or download" }).click();
  await page.getByRole("menuitem", { name: "Print" }).click();
  expect(Number(await page.evaluate(() => document.body.dataset.printed))).toBeGreaterThanOrEqual(12);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".org-chart-print")).toBeVisible();
  await expect(page.getByTestId("organisation-chart")).toBeHidden();
  // Names keep their weight and size, so they fit the cards.
  expect(await page.locator(".org-chart-print text").first().evaluate((t) => [getComputedStyle(t).fontWeight, getComputedStyle(t).fontSize])).toEqual(["600", "13px"]);
  await shot(page, "organisation-print");
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".org-chart-print")).toHaveCount(0);
});

test("the staff directory alone shows the structure and nothing about signing", async ({ browser }) => {
  const page = await as(browser, "omar");
  const answer = await page.goto("/people/structure");
  await expect(page.getByLabel("Chart view").locator("option")).toHaveText(["People", "Positions", "Departments"]);
  await expect(page.getByLabel("Show the chart as on this date")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New department" })).toHaveCount(0);
  // Not in the page's data either.
  const sent = await answer!.text();
  for (const word of ["leave.vacation", "TAC-"]) expect(sent).not.toContain(word);
  await page.getByRole("button", { name: /^Maya James/ }).click();
  const card = page.getByRole("dialog");
  await expect(card).toContainText("Accounts Officer");
  for (const word of ["Sign-in", "Approval routes", "Relationships", "New officer"]) await expect(card).not.toContainText(word);
  await shot(page, "organisation-directory");
});

test("a matrix exception is saved, shown and reset", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/governance/relationships");
  const cell = page.getByRole("row").filter({ hasText: "Kofi George" }).getByRole("cell").nth(3);
  await expect(cell).toContainText("Rita Alleyne");
  await cell.getByRole("button").click();
  await shot(page, "matrix-cell");
  await page.getByRole("button", { name: "Set an exception" }).click();
  const officer = page.getByLabel("Officer", { exact: true });
  await officer.selectOption((await officer.locator("option").filter({ hasText: "Operations Manager" }).first().getAttribute("value"))!);
  await page.getByRole("button", { name: /review/i }).click();
  await expect(page.getByTestId("impact-review")).toContainText("Kofi George");
  await page.getByRole("button", { name: "Save change" }).click();
  // The person's panel stays open on the saved exception.
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Omar Pierre");
  await panel.getByRole("button", { name: "Reset to inherited" }).click();
  await expect(panel).toContainText("Rita Alleyne");
  await page.keyboard.press("Escape");
  await expect(cell).toContainText("Rita Alleyne");
});

test("an officer's leave asks for signing cover, and nothing is granted until it is arranged", async ({ browser }) => {
  const sam = await as(browser, "sam");
  const id = await apply(sam, 10);
  const alicia = await as(browser, "alicia");
  await alicia.goto("/governance/authority");
  const need = alicia.getByTestId("cover-needs").locator("article").filter({ hasText: "Sam Uddin" });
  await expect(need).toBeVisible();
  await shot(alicia, "cover-need");
  await expect(alicia.getByRole("row").filter({ hasText: "TAC-" })).toHaveCount(1);
  await need.getByRole("button", { name: "Arrange cover" }).click();
  // The form starts with exactly what the officer signs.
  await expect(alicia.getByTestId("cover-form").getByLabel("Recommend", { exact: true })).toBeChecked();
  await expect(alicia.getByTestId("cover-form").getByLabel("Approve", { exact: true })).not.toBeChecked();
  const signer = alicia.getByLabel("Signs for them");
  await signer.selectOption((await signer.locator("option").filter({ hasText: "Ben Charles" }).first().getAttribute("value"))!);
  await shot(alicia, "cover-form");
  await alicia.getByRole("button", { name: "Give signing authority" }).click();
  await expect(alicia.getByTestId("cover-form")).toBeHidden();
  await expect(alicia.getByTestId("cover-needs")).toBeHidden();
  const row = alicia.getByRole("row").filter({ hasText: "Ben Charles" });
  await expect(row).toContainText("Sam Uddin");
  await expect(row).toContainText("Upcoming");
  // Cover changes nothing about the person covering.
  await alicia.goto("/governance/people");
  await expect(alicia.getByRole("row").filter({ hasText: "Ben Charles" })).toContainText("Accounts Officer (AO-002)");
  await sam.goto(`/people/leave/${id}`);
  await shot(sam, "officer-leave");
});

test("the library files, copies, archives and brings back a workflow", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.goto("/governance/studio");
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByLabel("Name").fill("Annual appraisal");
  await page.getByLabel("Category").selectOption("appraisal");
  await expect(page.getByRole("radio", { name: /Full appraisal/ })).toBeChecked();
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/studio\/[a-z0-9]{10,}/);
  const library = page.getByTestId("library-panel");
  const link = (name: string) => library.getByRole("region", { name: "Appraisals" }).getByRole("link", { name: new RegExp(`^${name}`) });
  await expect(link("Annual appraisal")).toHaveAttribute("aria-current", "page");
  const choose = async (name: string, item: string) => {
    await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await choose("Annual appraisal", "Make a copy");
  await expect(link("Copy of Annual appraisal")).toHaveAttribute("aria-current", "page");
  await choose("Copy of Annual appraisal", "Archive");
  await page.getByRole("button", { name: "Archive workflow" }).click();
  await expect(page.getByTestId("workflow-archived")).toContainText("Archived by Alicia");
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  await page.goto("/governance/studio");
  await expect(main(page)).not.toContainText("Copy of Annual appraisal");
  await page.getByLabel("Show").selectOption("ARCHIVED");
  await page.getByRole("link", { name: /^Copy of Annual appraisal/ }).click();
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByTestId("workflow-archived")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
});

test("on a phone the route is a list, and a step is changed in place", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/governance/studio");
  await page.getByRole("link", { name: /^Copy of Annual appraisal/ }).click();
  const steps = page.getByTestId("step-sequence");
  await expect(steps).toBeVisible();
  await expect(page.getByTestId("stage-panel")).toHaveCount(0);
  await steps.getByRole("button", { name: /^\d+ ?Moderation/ }).click();
  await expect(steps.getByTestId("stage-panel")).toBeVisible();
  await steps.getByTestId("stage-panel").getByLabel("Name").fill("Moderation panel");
  await expect(steps.getByRole("button", { name: /^\d+ ?Moderation panel/ })).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await page.getByRole("button", { name: "Workflow library" }).click();
  await page.getByRole("dialog").getByRole("link", { name: /^Annual appraisal/ }).click();
  await expect(page.getByRole("heading", { name: "Annual appraisal", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("the pages fit a phone", async ({ browser }) => {
  const page = await as(browser, "alicia");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/people/structure", "/people/structure?tab=structure", "/people/structure?tab=attention", "/governance/people", "/governance/relationships", "/governance/authority", "/governance/settings", "/governance/studio"]) {
    await page.goto(path);
    await expect(main(page).locator("h1").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
    await shot(page, `phone${path.replace(/\W+/g, "-")}`);
  }
  await page.locator('a[href^="/governance/studio/c"]').first().click();
  await expect(page.getByTestId("workflow-studio")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, "phone-designer");
});

test("no page reported an error", () => {
  expect(problems).toEqual([]);
});
