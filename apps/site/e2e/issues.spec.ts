import { expect, test } from "@playwright/test";
import { sql } from "./accounts";

const issuesRead = async () =>
  Number(
    (await sql("SELECT count(*)::int AS n FROM issues WHERE repo_id = 'acme/ownership'"))[0]?.n ??
      0,
  );

test("the Issues screen lists the issues read from GitHub and an issue leads to the pull request that closed it", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/gh/acme/ownership");
  await expect.poll(issuesRead, { timeout: 150_000, intervals: [2_000] }).toBe(3);
  await page.goto("/gh/acme/ownership?screen=issues&window=all");
  await expect(page.getByRole("link", { name: /The fins rattle/ })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Opened and closed").first()).toBeVisible();
  await page.goto("/gh/acme/ownership?screen=issues&issue=2");
  await expect(page.getByRole("link", { name: /Change 4/ })).toBeVisible({ timeout: 20_000 });
  await page.goto("/gh/acme/ownership?screen=pulls&pr=4");
  await expect(page.getByRole("link", { name: "#2" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Checks passed")).toBeVisible();
});

test("the review comments of the last year are read with the pull requests", async () => {
  test.setTimeout(180_000);
  const read = async () =>
    Number(
      (
        await sql(
          "SELECT count(*)::int AS n FROM review_comments WHERE repo_id = 'acme/ownership' AND path = 'alpha/f.txt'",
        )
      )[0]?.n ?? 0,
    );
  await expect.poll(read, { timeout: 150_000, intervals: [2_000] }).toBe(3);
});
