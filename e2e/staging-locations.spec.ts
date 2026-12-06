import { expect, test, type Page } from "playwright/test";

/**
 * Asset platform slice 1c on STAGING — the location tree:
 *  - add a building and a room inside it (pickers show the full path)
 *  - a second record for the same room is flagged as a likely duplicate,
 *    and only saves on "Add it anyway"
 *  - rename keeps the old name searchable; another name can be added
 *  - merging the duplicate moves it onto the kept record, and the old
 *    link (and so its QR label) opens the kept record
 *  - the location label prints with a QR code
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase();
const BUILDING = `Loccheck Tower ${RUN}`;
const ROOM = `Room 4${RUN.slice(-2)}`.replace(/[^A-Za-z0-9 ]/g, "");
const RENAMED = `Finance Suite ${RUN}`;
const ALIAS = `Counting House ${RUN}`;

let roomUrl = "";
let duplicateUrl = "";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Choose the option whose text contains `text`. */
async function selectByText(page: Page, selector: string, text: string) {
  const value = await page
    .locator(selector)
    .first()
    .evaluate((el, wanted) => {
      const option = [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted));
      return option?.value ?? null;
    }, text);
  expect(value, `option containing "${text}" in ${selector}`).not.toBeNull();
  await page.locator(selector).first().selectOption(value!);
}

async function addLocation(page: Page, code: string, name: string, kind: string, inside?: string) {
  await page.goto("/assets/locations");
  const form = page.getByTestId("new-location-form");
  await form.locator('input[name="code"]').fill(code);
  await form.locator('input[name="name"]').fill(name);
  await form.locator('select[name="kind"]').selectOption(kind);
  if (inside) await selectByText(page, '[data-testid="new-location-form"] select[name="parentId"]', inside);
  await form.getByRole("button", { name: "Add location" }).click();
}

test("add a building and a room inside it", async ({ page }) => {
  await signIn(page);
  await addLocation(page, `LC-${RUN}`, BUILDING, "BUILDING");
  await page.waitForURL(/\/assets\/locations\/[^/]+$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: BUILDING })).toBeVisible();

  await addLocation(page, `LC-${RUN}-R1`, ROOM, "ROOM", BUILDING);
  await page.waitForURL(/\/assets\/locations\/[^/]+$/, { timeout: 15_000 });
  roomUrl = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: ROOM })).toBeVisible();
  await expect(page.getByText(`${BUILDING} › ${ROOM}`).first()).toBeVisible();
});

test("a second record for the same room is flagged before it saves", async ({ page }) => {
  await signIn(page);
  // Same room, spelled differently ("Rm." for "Room").
  await addLocation(page, `LC-${RUN}-R1B`, ROOM.replace("Room", "Rm."), "ROOM", BUILDING);
  const form = page.getByTestId("new-location-form");
  const notice = form.getByRole("alert");
  await expect(notice).toContainText("may already be recorded");
  await expect(notice).toContainText(`${BUILDING} › ${ROOM}`);
  await expect(page).toHaveURL(/\/assets\/locations$/);

  await form.getByRole("button", { name: "Add it anyway" }).click();
  await page.waitForURL(/\/assets\/locations\/[^/]+$/, { timeout: 15_000 });
  duplicateUrl = new URL(page.url()).pathname;
  expect(duplicateUrl).not.toBe(roomUrl);
});

test("rename keeps the old name searchable; another name can be added", async ({ page }) => {
  await signIn(page);
  await page.goto(roomUrl);
  await page.locator("summary", { hasText: /^Rename$/ }).click();
  const rename = page.getByTestId("rename-location-form");
  await rename.locator('input[name="name"]').fill(RENAMED);
  await rename.locator('input[name="reason"]').fill("Renumbered in the move");
  await rename.locator('input[name="samePlace"]').check();
  await rename.getByRole("button", { name: /^Rename/ }).click();
  await expect(page.getByRole("heading", { name: RENAMED })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(ROOM).first()).toBeVisible(); // in "Names over time"

  await page.locator('input[name="alias"]').fill(ALIAS);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(ALIAS).first()).toBeVisible({ timeout: 15_000 });

  // Search by the former name and by the other name both find it.
  for (const query of [ROOM, ALIAS]) {
    await page.goto(`/assets/locations?q=${encodeURIComponent(query)}`);
    const tree = page.getByTestId("location-tree");
    await expect(tree.getByRole("link", { name: RENAMED })).toBeVisible();
  }
});

test("merging the duplicate keeps old links working", async ({ page }) => {
  await signIn(page);
  await page.goto(duplicateUrl);
  await page.locator("summary", { hasText: "Merge a duplicate" }).click();
  const merge = page.getByTestId("merge-location-form");
  await selectByText(page, '[data-testid="merge-location-form"] select[name="targetId"]', RENAMED);
  await merge.locator('input[name="reason"]').fill("Same room entered twice");
  await merge.locator('input[name="confirmSamePlace"]').check();
  await merge.getByRole("button", { name: "Merge into the record to keep" }).click();
  await expect(page.getByText(/^Merged:/).first()).toBeVisible({ timeout: 15_000 });

  // The old link now opens the kept record and says why.
  await page.goto(duplicateUrl);
  await expect(page.getByRole("heading", { name: RENAMED })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("was merged into this location")).toBeVisible();

  // The merged record's spelling is now another name of the kept one.
  await page.goto(roomUrl);
  await expect(page.getByText(ROOM.replace("Room", "Rm.")).first()).toBeVisible();
});

test("the location label prints with a QR code", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto(`${roomUrl}/label/print`);
  // While the page streams in, a hidden copy exists for a moment.
  const label = page.getByTestId("location-label").filter({ visible: true });
  await expect(label).toBeVisible({ timeout: 15_000 });
  await expect(label).toContainText(RENAMED);
  await expect(label.locator("svg")).toHaveCount(1);
  await expect(label).toContainText(roomUrl);
});
