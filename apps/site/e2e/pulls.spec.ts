import { expect, test } from "@playwright/test";

test("a pull request shows what it changes: its files, a lockfile folded with a word, and the note of a review at its line", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership?screen=pulls&pr=4&tab=changes");
  await expect(page.getByRole("link", { name: /^Changes/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const file = page.getByRole("region", { name: "alpha/f.txt" });
  await expect(file).toBeVisible({ timeout: 20_000 });
  await expect(file.getByText("four")).toBeVisible();
  await expect(file.getByText("Why three and not two?")).toBeVisible();
  await expect(page.getByRole("region", { name: "pnpm-lock.yaml" })).toBeVisible();
  await expect(page.getByText("A lockfile, folded.")).toBeVisible();
  await page.getByRole("link", { name: "Conversation" }).click();
  await expect(page).toHaveURL(/pr=4(&|$)/);
  await expect(page).not.toHaveURL(/tab=changes/);
});

test("a pull request that was never read is asked from GitHub, and a number that is none says so", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership?screen=pulls&pr=77");
  await expect(page.getByRole("heading", { name: "Change 77" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: /alpha\/\s*f\.txt/ }).first()).toHaveAttribute(
    "href",
    /tab=changes.*#change-0$/,
    { timeout: 20_000 },
  );
  await page.goto("/gh/acme/ownership?screen=pulls&pr=9999");
  await expect(page.getByRole("heading", { name: "No pull request #9999" })).toBeVisible({
    timeout: 20_000,
  });
});

test("a pull request opens after the People page was read, which reads reviewers under the same ask", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/gh/acme/ownership?screen=people&window=1y");
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("link", { name: "Pull requests" }).first().click();
  await page.getByRole("link", { name: "See the merged ones" }).click();
  await page.locator('main a[href*="pr="]').first().click();
  await page.getByRole("link", { name: "Open the page" }).click();
  await expect(page.getByRole("link", { name: /^Changes/ })).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});
