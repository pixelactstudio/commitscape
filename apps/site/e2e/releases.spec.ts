import { expect, test } from "@playwright/test";

test("the Releases screen says when a Report has no version tags", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=releases");
  await expect(page.getByText("No releases yet")).toBeVisible();
});
