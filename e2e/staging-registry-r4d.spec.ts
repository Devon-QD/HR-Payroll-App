import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Records & Governance R4d on STAGING (staging data only; never production):
 *  - an integration key is created in Settings → Registry → Integrations and shown once
 *  - with it, another system lists types, generates a reference (idempotently) and looks it up
 *  - the key is revoked and calls are refused
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const TYPE = `E2E Api ${RUN}`;
const CODE = `A${RUN}`;

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r4d-${name}.png`, fullPage: true });
}

test("an integration key generates and looks up references until it is revoked", async ({ browser, playwright }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(TYPE);
  await page.locator('input[name="code"]').first().fill(CODE);
  await page.locator('input[name="startsWith"]').first().fill(CODE);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  await page.getByRole("button", { name: "Integrations", exact: true }).click();
  await page.waitForURL(/\/settings\/registry\/integrations$/, { timeout: SETTLE });
  await expect(page.getByTestId("api-docs")).toContainText("/api/integrations/v1/registry/references");
  const form = page.getByTestId("create-api-key");
  await form.locator('input[name="name"]').fill(`E2E projects ${RUN}`);
  await form.getByRole("checkbox", { name: /Generate new references/ }).check();
  await form.getByRole("button", { name: "Create key" }).click();
  const token = (await page.getByTestId("new-api-key-value").textContent({ timeout: SETTLE }))!.trim();
  expect(token).toMatch(/^rgk_[a-f0-9]{12}_/);
  await shot(page, "integrations");

  const base = new URL(page.url()).origin;
  const api = await playwright.request.newContext({ baseURL: base, ignoreHTTPSErrors: true, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const anonymous = await playwright.request.newContext({ baseURL: base, ignoreHTTPSErrors: true });
  expect((await anonymous.get("/api/integrations/v1/registry/types")).status()).toBe(401);

  const types = await api.get("/api/integrations/v1/registry/types");
  expect(types.status()).toBe(200);
  expect((await types.json()).types.map((row: { code: string }) => row.code)).toContain(CODE);

  const body = { type: CODE, subject: `Raised from projects ${RUN}`, description: `Staging check ${RUN}`, idempotencyKey: `e2e-integration-${RUN}` };
  const created = await api.post("/api/integrations/v1/registry/references", { data: body });
  expect(created.status(), await created.text()).toBe(201);
  expect((await api.post("/api/integrations/v1/registry/references", { data: { ...body, idempotencyKey: "short" } })).status()).toBe(422);
  const reference: string = (await created.json()).reference.reference;
  expect(reference.startsWith(CODE)).toBe(true);
  const repeated = await api.post("/api/integrations/v1/registry/references", { data: body });
  expect(repeated.status()).toBe(200);
  expect((await repeated.json()).reference.reference).toBe(reference);

  const found = await api.get(`/api/integrations/v1/registry/references/${reference.toLowerCase()}`);
  expect(found.status()).toBe(200);
  expect((await found.json()).reference.subject).toBe(`Raised from projects ${RUN}`);
  const listed = await api.get(`/api/integrations/v1/registry/references?q=${encodeURIComponent(`projects ${RUN}`)}`);
  expect((await listed.json()).references).toHaveLength(1);

  // It is in the register like any other reference.
  await page.goto(`/registry?q=${encodeURIComponent(reference)}`);
  await expect(page.getByText(reference).filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });

  await page.goto("/settings/registry/integrations");
  const row = page.getByTestId("api-key-list").locator("li").filter({ hasText: `E2E projects ${RUN}` });
  await expect(row).toContainText("last used");
  await row.getByRole("button", { name: "Revoke" }).click();
  await row.getByRole("button", { name: `Revoke the key E2E projects ${RUN}` }).click();
  await expect(page.getByText("Key revoked.").first()).toBeVisible({ timeout: SETTLE });
  await expect(row).toContainText("Revoked");
  expect((await api.get("/api/integrations/v1/registry/types")).status()).toBe(401);
  await api.dispose();
  await anonymous.dispose();
});
