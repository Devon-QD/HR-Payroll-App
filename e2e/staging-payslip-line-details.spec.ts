import { writeFileSync } from "node:fs";

import { expect, test, type Page } from "playwright/test";

/**
 * Payslip small print on STAGING: each Payslip appearance switch hides only
 * the text it names on real (anonymised) payslips. Lines, amounts and net pay
 * never change. Switches are put back on at the end.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTINGS = "/payroll/settings/payslip-appearance";
const KEYS = ["nis", "healthSurcharge", "bankTransferAccount", "outsideAch", "otherDeductions", "netPayAccount"] as const;
type Key = (typeof KEYS)[number];

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000, navigationTimeout: 30_000 });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Turns on every switch except `off`, saves, and checks it was kept. */
async function save(page: Page, off: readonly Key[]) {
  await page.goto(SETTINGS);
  for (const key of KEYS) {
    await page.locator(`input[name="lineDetails.${key}"]`).setChecked(!off.includes(key));
  }
  await page.getByRole("button", { name: "Save display preferences" }).click();
  await expect(page.getByText("Payslip display preferences saved.").first()).toBeVisible();
  await page.reload();
  for (const key of KEYS) {
    await expect(page.locator(`input[name="lineDetails.${key}"]`)).toBeChecked({ checked: !off.includes(key) });
  }
}

type Row = { label: string; amount: string; detail: string; key: Key | null };
type Slips = { rows: Row[]; nets: string[]; masks: string[] };

async function read(page: Page, path: string): Promise<Slips> {
  await page.goto(path);
  await page.locator("[data-payslip-document]").first().waitFor({ timeout: 20_000 });
  return page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    return {
      rows: all("[data-payslip-deductions] [data-payslip-line]").map((row) => {
        const label = row.dataset.payslipLine ?? "";
        const detail = row.querySelectorAll("p")[1]?.textContent?.trim() ?? "";
        const name = label.toLowerCase();
        const key = name.startsWith("paye") || !detail ? null
          : name === "nis (employee)" ? "nis"
          : name === "health surcharge" ? "healthSurcharge"
          : /^••••\d{4}$/.test(detail) ? "bankTransferAccount"
          : detail === "Paid outside ACH" ? "outsideAch"
          : "otherDeductions";
        return { label, amount: row.dataset.payslipLineAmount ?? "", detail, key };
      }),
      nets: all("[data-payslip-net]").map((row) => row.dataset.payslipNet ?? ""),
      masks: all("[data-payslip-account-mask]").map((row) => row.textContent?.trim() ?? ""),
    } as Slips;
  });
}

function without(slips: Slips, off: readonly Key[]): Slips {
  return {
    ...slips,
    rows: slips.rows.map((row) => (row.key && off.includes(row.key) ? { ...row, detail: "", key: null } : row)),
    masks: off.includes("netPayAccount") ? [] : slips.masks,
  };
}

test("each payslip small print switch hides only its own text", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  await save(page, []);

  await page.goto("/payroll/runs");
  const hrefs = await page.locator('a[href^="/payroll/runs/c"]').evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")!.split(/[?#]/)[0]!.split("/").slice(0, 4).join("/")));
  // The newest run may be Board pay (no NIS), so keep adding runs until every
  // kind of small print is covered.
  const runs: Array<{ path: string; all: Slips }> = [];
  const seen = new Set<Key>();
  for (const href of new Set(hrefs)) {
    const path = `${href}/print`;
    await page.goto(path);
    if (!(await page.locator("[data-payslip-document]").count())) continue;
    const all = await read(page, path);
    const found = KEYS.filter((key) => (key === "netPayAccount" ? all.masks.length > 0 : all.rows.some((row) => row.key === key)));
    if (found.every((key) => seen.has(key))) continue;
    found.forEach((key) => seen.add(key));
    runs.push({ path, all });
    if (seen.size === KEYS.length) break;
  }
  console.log(`pay runs ${runs.length}; payslips ${runs.reduce((sum, run) => sum + run.all.nets.length, 0)}; small print covered: ${[...seen].join(", ")}`);
  // The staging copy follows real data, which may have no other deductions.
  const needed = KEYS.filter((key) => key !== "otherDeductions" || seen.has(key));
  expect([...seen].sort(), "every kind of small print is covered").toEqual([...needed].sort());

  const expectAll = async (off: readonly Key[], note: string) => {
    for (const run of runs) expect(await read(page, run.path), `${note} ${run.path}`).toEqual(without(run.all, off));
  };
  // A payslip that shows both payment notes, for the before and after pictures.
  const sample = runs.find((run) => run.all.rows.some((row) => row.key === "outsideAch")) ?? runs[0]!;
  const shoot = async (name: string) => {
    if (!SHOTS) return;
    await page.goto(sample.path);
    await page.locator("[data-payslip-document]").filter({ hasText: sample.all.rows.find((row) => row.key === "outsideAch")!.label }).first()
      .screenshot({ path: `${SHOTS}/${name}.png` });
  };
  await shoot("payslip-all-on");

  await page.goto("/payroll/board");
  const singlePath = (await page.locator('a[href*="/payslips/"]').first().getAttribute("href"))!;
  const singleOn = await read(page, singlePath);
  expect(singleOn.masks.length).toBeGreaterThan(0);

  try {
    for (const key of KEYS) {
      await save(page, [key]);
      await expectAll([key], `${key} off`);
    }
    await save(page, KEYS);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payslip-settings-off.png`, fullPage: true });
    await expectAll(KEYS, "all off");
    await shoot("payslip-all-off");
    // The single payslip page loads its settings separately from batch print.
    const single = await read(page, singlePath);
    expect(single).toEqual(without(singleOn, KEYS));
    const download = await page.request.get(`${singlePath}/pdf`);
    expect(download.ok()).toBe(true);
    console.log(`single payslip download: ${download.headers()["content-type"]}`);
    if (SHOTS) writeFileSync(`${SHOTS}/single-payslip-all-off.pdf`, await download.body());
    if (SHOTS) await page.pdf({ path: `${SHOTS}/payslips-all-off.pdf`, preferCSSPageSize: true });
  } finally {
    await save(page, []);
  }
  await expectAll([], "back on");
});
