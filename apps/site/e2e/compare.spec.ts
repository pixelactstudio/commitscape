import { expect, test } from "@playwright/test";
import { sql } from "./accounts";

async function built(ids: string[]) {
  for (const id of ids)
    await expect
      .poll(
        async () =>
          (await sql("SELECT report_at FROM repositories WHERE id = $1", [id]))[0]?.report_at ??
          null,
        { timeout: 90_000 },
      )
      .not.toBeNull();
}

test("/compare starts a Build for each repository without a Report, and shows them once built", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const four = ["acme/ownership", "acme/rockets", "acme/fuel", "acme/engines"];
  await page.goto(`/compare?repos=${four.join(",")}`);
  await built(four);
  await page.goto(`/compare?repos=${four.join(",")}`);
  for (const id of four)
    await expect(
      page
        .getByRole("main")
        .getByText(id.split("/")[1] ?? "", { exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();

  const apart = page.getByRole("img", { name: "How far the others are from ownership" });
  await apart.focus();
  await apart.press("ArrowDown");
  await expect(apart.locator("xpath=following-sibling::span[1]")).not.toBeEmpty();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/compare?repos=${four.join(",")}`);
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
