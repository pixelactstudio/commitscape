import { expect, test } from "@playwright/test";

test("the Branches screen says when there is only the default branch", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=branches");
  await expect(page.getByRole("heading", { name: "No branch besides main" })).toBeVisible();
  await expect(page.getByText("Nothing can go: main holds no merged branch.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/acme/ownership/branches",
  );
  await expect(page.getByRole("searchbox")).toHaveCount(0);
});

test("a merged branch can go, with the command that deletes it", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/gh/acme/fuel?screen=branches");
  await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByText("git push origin --delete side")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy the whole command" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("button", { name: "Copy the command" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy the whole command" })).toBeHidden();
});
