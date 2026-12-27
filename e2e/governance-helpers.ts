import { expect, type Browser, type Page } from "playwright/test";

/** A Monday to Friday about two months ahead, inside one leave year. */
export function week(offsetWeeks = 8) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetWeeks * 7 + ((8 - d.getUTCDay()) % 7));
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const end = new Date(d); end.setUTCDate(end.getUTCDate() + 4);
  return { from: iso(d), to: iso(end) };
}

/** Apply for a week of vacation, whatever order the form asks in. Returns the request id. */
export async function applyForLeave(page: Page, offsetWeeks?: number, shot: (name: string) => Promise<unknown> = async () => {}): Promise<string> {
  const { from, to } = week(offsetWeeks);
  await page.goto("/me/leave/new");
  // The form arrives after the page: looking for its fields too early skips them.
  await expect(page.locator('input[name="startDate"]:not([type=hidden])').first()).toBeVisible({ timeout: 30_000 });
  for (let step = 0; step < 8; step += 1) {
    const type = page.getByRole("button", { name: /vacation/i }).or(page.getByRole("radio", { name: /vacation/i })).filter({ visible: true }).first();
    if (await type.isVisible().catch(() => false)) await type.click();
    for (const [name, value] of [["startDate", from], ["endDate", to]] as const) { const el = page.locator(`input[name="${name}"]:not([type=hidden])`).first(); if (await el.isVisible().catch(() => false)) await el.fill(value); }
    const reason = page.locator('[name="reason"]:not([type=hidden])').first();
    if (await reason.isVisible().catch(() => false)) await reason.fill("Family trip");
    await shot(`apply-${step}`);
    const submit = page.getByRole("button", { name: /^(submit|send request)/i }).filter({ visible: true }).first();
    if (await submit.isVisible().catch(() => false)) { await expect(submit).toBeEnabled(); await submit.click(); break; }
    await page.getByRole("button", { name: /next|continue/i }).filter({ visible: true }).first().click();
    await page.waitForTimeout(800);
  }
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

/** Sign in as one of the demo people. Page errors are added to `problems`. */
export async function signIn(browser: Browser, who: string, password: string, problems: string[]): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(process.env.CI ? 60_000 : 30_000);
  page.on("pageerror", (e) => problems.push(`${who} ${page.url()}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${who} ${page.url()}: ${m.text().slice(0, 3000)}`); });
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(`${who}@example.test`);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}
