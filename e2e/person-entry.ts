import type { Page } from "playwright/test";

/** Fill in "Add a person" step by step, up to the Review step. */
export async function fillPersonEntry(page: Page, person: { first: string; last: string; email?: string; start: string }) {
  const form = page.getByTestId("employee-form");
  const next = () => form.getByRole("button", { name: "Next", exact: true }).click();
  await next();
  await form.locator('input[name="firstName"]').fill(person.first);
  await form.locator('input[name="lastName"]').fill(person.last);
  if (person.email) await form.locator('input[name="personalEmail"]').fill(person.email);
  await next();
  return { form, next, finish: async () => {
    await form.locator('input[name="nisNumber"]').waitFor();
    await next();
    await form.locator('input[name="hireDate"]').fill(person.start);
    await next();
    // Board members have no set-up step.
    if (await form.locator('[data-stage="setup"]').isVisible()) await next();
    await form.getByRole("button", { name: "Submit for review" }).click();
  } };
}
