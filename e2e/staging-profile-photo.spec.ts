import { expect, test, type Page } from "playwright/test";

/**
 * Employee photos on STAGING: HR uploads a photo through the existing
 * cropper, the record and directory show it, clicking it opens the shared
 * viewer (zoom, Esc, click outside, no navigation), and the photo route
 * refuses people who may not see it. Staging test data only; the photo is
 * removed again at the end when the person had none before.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const TARGET = process.env.E2E_PAID_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !TARGET || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

let hadPhoto = false;
let photoPath = "";
let targetName = "";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** A 900×1200 JPEG drawn in the page (no fixture file). */
async function samplePhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#3f8f5a";
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "#c68c6e";
    ctx.beginPath();
    ctx.ellipse(450, 520, 200, 260, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(250, 800, 400, 400);
    return canvas.toDataURL("image/jpeg", 0.92);
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test("HR uploads a photo with the existing cropper", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${TARGET}`);
  const frame = page.locator('[data-slot="record-photo"]');
  await expect(frame).toBeVisible();
  hadPhoto = (await frame.locator("img").count()) > 0;
  targetName = (await page.locator("h1").first().innerText()).trim();

  await frame.getByRole("button", { name: /Add photo|Change photo/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("best at 1024 × 1024");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "photo.jpg",
    mimeType: "image/jpeg",
    buffer: await samplePhoto(page),
  });
  // The 900-px-wide source crops to 900 × 900 at zoom 1 (not enlarged).
  await expect(dialog.getByTestId("photo-output-size")).toHaveText("900 × 900");
  await dialog.getByText("Light grey").click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/photo-cropper.png` });
  await dialog.getByRole("button", { name: "Save photo" }).click();
  await expect(page.getByText("Photo saved.")).toBeVisible({ timeout: 30_000 });

  const img = frame.locator("img");
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  photoPath = (await img.getAttribute("src")) ?? "";
  expect(photoPath).toContain("&s=512");
});

test("clicking the record photo opens the viewer; zoom, Esc and outside click work", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${TARGET}`);
  const url = page.url();
  await page.getByRole("button", { name: `View larger photo of ${targetName}` }).click();

  const viewer = page.getByTestId("photo-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("heading", { name: targetName })).toBeVisible();
  const big = viewer.getByRole("img", { name: `Photo of ${targetName}` });
  await expect.poll(() => big.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(900);
  expect(await big.getAttribute("src")).toContain("&s=1024");

  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer).toContainText("125%");
  await page.keyboard.press("+");
  await expect(viewer).toContainText("156%");
  await page.keyboard.press("0");
  await expect(viewer).toContainText("100%");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/photo-viewer.png` });

  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  // Focus goes back to the photo.
  await expect(page.getByRole("button", { name: `View larger photo of ${targetName}` })).toBeFocused();

  await page.getByRole("button", { name: `View larger photo of ${targetName}` }).click();
  await expect(viewer).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(viewer).toBeHidden();
  expect(page.url()).toBe(url);
});

test("directory avatar opens the viewer without opening the row", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people?query=${encodeURIComponent(targetName.split(" ").pop() ?? "")}`);
  const trigger = page.getByRole("button", { name: `View larger photo of ${targetName}` }).first();
  await expect(trigger).toBeVisible();
  expect(await trigger.locator("img").getAttribute("src")).toContain("&s=128");
  const url = page.url();
  await trigger.click();
  await expect(page.getByTestId("photo-viewer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("photo-viewer")).toBeHidden();
  expect(page.url()).toBe(url);
});

test("the photo route refuses people who may not see it", async ({ page, browser }) => {
  // Signed out.
  const anon = await browser.newContext({ ignoreHTTPSErrors: true });
  const anonResponse = await anon.request.get(photoPath, { maxRedirects: 0 });
  expect([307, 308, 302, 401, 404]).toContain(anonResponse.status());
  expect(anonResponse.headers()["content-type"] ?? "").not.toContain("image");
  await anon.close();

  // An employee-only login can't fetch someone else's photo by URL.
  await signIn(page, EMPLOYEE);
  const response = await page.request.get(photoPath);
  expect(response.status()).toBe(404);

  // Signed-in admin: private, short cache; re-encoded WebP.
  await page.context().clearCookies();
  await signIn(page, ADMIN);
  const ok = await page.request.get(photoPath);
  expect(ok.status()).toBe(200);
  expect(ok.headers()["content-type"]).toBe("image/webp");
  expect(ok.headers()["cache-control"]).toContain("private");
  expect((await page.request.get(photoPath.replace(/s=\d+/, "s=9999"))).status()).toBe(400);
});

test("clean up: remove the test photo when the person had none", async ({ page }) => {
  test.skip(hadPhoto, "the person already had a photo; leave the new one");
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${TARGET}`);
  const frame = page.locator('[data-slot="record-photo"]');
  await frame.getByRole("button", { name: "Change photo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Photo removed.")).toBeVisible({ timeout: 30_000 });
  await expect(frame.locator("img")).toHaveCount(0);
  // Initials only: nothing to click open.
  await expect(page.getByRole("button", { name: /View larger photo/ })).toHaveCount(0);
});
