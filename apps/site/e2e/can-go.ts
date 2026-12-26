import { expect, type Page } from "@playwright/test";

export async function canGo(page: Page) {
  await expect(async () => {
    await page.goto("/gh/acme/fuel?screen=branches");
    await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible({
      timeout: 10_000,
    });
  }).toPass({ timeout: 150_000 });
}
