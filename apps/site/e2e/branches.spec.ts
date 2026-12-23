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

test("a branch opens on a page of ours that says it can go, and the way back works", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/gh/acme/fuel?screen=branches");
  await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible({
    timeout: 120_000,
  });
  await page.getByRole("link", { name: "side", exact: true }).click();
  await expect(page).toHaveURL(/branch=side/);
  await expect(page.getByRole("heading", { level: 2, name: "side" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "It can go" })).toBeVisible();
  await expect(page.getByText("git push origin --delete side")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/acme/fuel/tree/side",
  );
  await page.goBack();
  await expect(page).not.toHaveURL(/branch=/);
  await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible();
});

test("an address that names no branch says so, whatever characters the name has", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/gh/acme/fuel?screen=branches&branch=no%2Fsuch%20%23branch%2050%25");
  await expect(
    page.getByRole("heading", { name: "No branch named no/such #branch 50%" }),
  ).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Every branch" }).click();
  await expect(page).not.toHaveURL(/branch=/);
  await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible();
});

test("a branch's page fits a phone", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/gh/acme/fuel?screen=branches&branch=side");
  await expect(page.getByRole("heading", { name: "It can go" })).toBeVisible({ timeout: 120_000 });
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
