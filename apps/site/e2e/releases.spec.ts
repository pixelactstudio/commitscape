import { expect, test } from "@playwright/test";

test("the Releases screen says when a Report has no version tags", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=releases");
  await expect(page.getByText("No releases yet")).toBeVisible();
});

test("a release opens from the list, and another tag family can be chosen", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("pageerror", (e) => console.log("pageerror:", e.stack ?? e.message));
  page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
  await page.goto("/gh/acme/engines?screen=releases");
  await expect(
    page.getByRole("heading", { name: /^v1\.1\.0 came out .*nothing waits$/ }),
  ).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("link", { name: "Follow by RSS" })).toHaveAttribute(
    "href",
    "https://github.com/acme/engines/releases.atom",
  );

  await page.waitForLoadState("networkidle");
  await page.keyboard.press("j");
  await expect(page.getByRole("link", { name: "v1.1.0" }).first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/tag=v1\.1\.0/);
  await page.waitForTimeout(4_000);
  console.log("at:", page.url(), await page.locator("body").innerText());
  await expect(page.getByRole("heading", { level: 1, name: "v1.1.0" })).toBeAttached();
  await expect(page.getByRole("button", { name: "Copy the notes" }).first()).toBeVisible();

  await page.getByRole("link", { name: "Releases" }).first().click();
  await page.getByRole("combobox", { name: "Package" }).selectOption("tools");
  await expect(page).toHaveURL(/family=tools/);
  await expect(page.getByRole("link", { name: "0.1.0" }).first()).toBeVisible();
});
