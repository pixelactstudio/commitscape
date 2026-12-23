import { expect, test } from "@playwright/test";
import { signInAs } from "./accounts";

test("Repositories lists what you can open, narrows by name in its address, and looks up one to add", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/repositories");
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
