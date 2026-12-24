import { expect, test } from "@playwright/test";

test("Terrain is walked into and out of with the keyboard, the path and the back button", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/gh/acme/ownership?screen=universe");
  const way = page.getByRole("navigation", { name: "Where you are" });
  await expect(way.getByRole("button")).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByText("Click an island to go into it")).toBeVisible();
  await expect(page.getByRole("region", { name: "How to read it" })).toContainText(
    "An island is a folder",
  );

  const land = page.getByRole("application");
  await expect(land).toHaveAttribute("aria-label", /ownership as land: \d+ files? in \d+ folder/);
  await land.focus();
  await land.press("ArrowRight");
  await land.press("Enter");
  await expect(page).toHaveURL(/[?&]folder=/);
  await expect(way.getByRole("button")).toHaveCount(2);
  await expect(page.getByText("Click an island to go into it")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Chosen" })).toBeVisible();
  const inside = page.url();

  await page.goBack();
  await expect(page).not.toHaveURL(/[?&]folder=/);
  await expect(way.getByRole("button")).toHaveCount(1);
  await page.goForward();
  await expect(way.getByRole("button")).toHaveCount(2);

  await land.focus();
  await land.press("ArrowRight");
  await land.press("Enter");
  await expect(page).toHaveURL(/[?&]path=/);
  await expect(page.getByRole("button", { name: "Open the file" })).toBeVisible();
  await land.focus();
  await land.press("Escape");
  await expect(page).not.toHaveURL(/[?&]path=/);
  expect(page.url()).toBe(inside);
  await land.press("Escape");
  await expect(page).not.toHaveURL(/[?&]folder=/);

  await page.goto(inside);
  await expect(way.getByRole("button")).toHaveCount(2, { timeout: 60_000 });
  await way.getByRole("button").first().click();
  await expect(page).not.toHaveURL(/[?&]folder=/);
  expect(errors).toEqual([]);
});

test("Terrain says who owns what and lights up what is one person's", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=universe&lens=owner");
  const key = page.getByRole("list", { name: "Main owner" });
  const first = key.getByRole("button").first();
  await expect(first).toBeVisible({ timeout: 60_000 });
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("application").focus();
  await page.keyboard.press("Escape");
  await expect(first).toHaveAttribute("aria-pressed", "false");
});
