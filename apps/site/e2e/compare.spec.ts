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
        .first(),
    ).toBeVisible();
});
