import { expect, test } from "@playwright/test";
import { signInAs } from "./accounts";

test("Repositories lists what you can open, narrows by name in its address, and looks up one to add", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/repositories");
  await page.waitForLoadState("networkidle");
  const list = page.getByRole("list", { name: "Repositories" });
  await expect(list.getByText("private-thing").first()).toBeVisible();

  await page.getByRole("searchbox", { name: "Find by name" }).first().fill("zzzz");
  await expect(page.getByText("No repository is called “zzzz”")).toBeVisible();
  await expect(page).toHaveURL(/q=zzzz/);
  await page.getByRole("searchbox", { name: "Find by name" }).first().fill("");

  await page.getByRole("button", { name: "Add a repository" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add a repository" });
  await expect(page).toHaveURL(/add=true/);
  await dialog.getByLabel("Address").fill("https://github.com/acme/ownership");
  await expect(dialog.getByRole("button", { name: "Read it" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).not.toHaveURL(/add=/);
});

test("the keys are the same everywhere: ? lists them and / opens Search", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/repositories");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("?");
  const keys = page.getByRole("dialog", { name: "The keys" });
  await expect(keys).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(keys).toHaveCount(0);
  await page.keyboard.press("/");
  await expect(page.getByRole("dialog", { name: "Search" })).toBeVisible();
});

test("Settings saves a choice at once and keeps it", async ({ page, context }) => {
  await signInAs(context, "alice");
  await page.goto("/me#reading");
  await page.waitForLoadState("networkidle");
  const opens = page.getByRole("region", { name: "How it opens" });
  await opens.getByRole("radio", { name: "Last visit" }).click();
  await expect(opens.getByText("Saved")).toBeVisible();
  await page.reload();
  await expect(opens.getByRole("radio", { name: "Last visit" })).toBeChecked();
  await opens.getByRole("radio", { name: "Home" }).click();
  await expect(opens.getByText("Saved")).toBeVisible();
});
