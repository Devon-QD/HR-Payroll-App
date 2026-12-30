import { expect, type Page } from "playwright/test";

/** Settings → Approvals: requisitions go to the HR officer, so the admin who raises one is not the only person who could decide it. */
export async function sendRequisitionsToHr(page: Page, why: string, picture: () => Promise<unknown> = async () => {}) {
  await page.goto("/settings/approvals/registry.requisition");
  const editor = page.getByTestId("policy-editor");
  await expect(editor).toBeVisible({ timeout: 30_000 });
  const who = editor.locator("ol > li select").first();
  const officer = (await who.locator("option").filter({ hasText: /^Senior Human Resource Officer/ }).first().getAttribute("value"))!;
  if ((await who.inputValue()) === officer && (await page.getByText("In use", { exact: true }).count())) return;
  await who.selectOption(officer);
  await page.getByLabel("Why it is changing (optional)").fill(why);
  await picture();
  await page.getByRole("button", { name: "Save and use now" }).click();
  await expect(page.getByText(/^Saved\. New requests follow it now/).first()).toBeVisible({ timeout: 30_000 });
}
