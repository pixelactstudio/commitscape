import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const shots = resolve(root, "target/shots");
mkdirSync(shots, { recursive: true });

async function built(ids: string[]) {
  for (const id of ids) await expect.poll(async () => (await sql("SELECT report_at FROM repositories WHERE id = $1", [id]))[0]?.report_at ?? null, { timeout: 90_000 }).not.toBeNull();
}

function table(page: Page) {
  return page.getByRole("region", { name: "Comparison" });
}

async function seesColumns(page: Page, names: string[]) {
  await expect(table(page).getByRole("columnheader")).toHaveText(names.map((n) => new RegExp(`^${n}`)));
  const status = table(page).getByRole("row", { name: /^Status/ }).getByRole("cell");
  await expect(status).toHaveCount(names.length);
  for (const cell of await status.all()) await expect(cell).toHaveText(/^(Active|Quiet|No commits in a year|Archived)/);
  await expect(table(page).getByRole("row", { name: /^Who does the work/ }).getByRole("cell").first()).toHaveText(/community|company-led/);
  await expect(table(page).getByRole("row", { name: /^Issues answered in/ }).getByRole("cell").first()).toHaveText(/Asking GitHub…|GitHub was not asked|—|\d/);
}

test("/compare with two built repositories shows a column for each, and the Report's header leads there", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/compare?repos=acme/ownership,acme/rockets");
  await built(["acme/ownership", "acme/rockets"]);
  await page.goto("/compare?repos=acme/ownership,acme/rockets");
  await seesColumns(page, ["acme/ownership", "acme/rockets"]);
  await expect(table(page).getByRole("link", { name: "Full Report" }).first()).toHaveAttribute("href", "/gh/acme/ownership");

  await page.goto("/gh/acme/ownership");
  await page.getByRole("link", { name: "Compare" }).first().click();
  await expect(page).toHaveURL(/\/compare\?repos=acme%2Fownership$|\/compare\?repos=acme\/ownership$/);
  await expect(page.getByRole("heading", { name: "Compare acme/ownership with…" })).toBeVisible();
  await page.getByRole("button", { name: "Add a repository" }).click();
  await page.getByRole("combobox").fill("acme/rockets");
  await page.getByRole("option", { name: /acme\/rockets/ }).first().click();
  await expect(page).toHaveURL(/repos=acme(%2F|\/)ownership(%2C|,)acme(%2F|\/)rockets/);
  await seesColumns(page, ["acme/ownership", "acme/rockets"]);
});

test("/compare starts a Build for a repository without a Report, keeps four columns readable on a phone, and drops a column", async ({ page }) => {
  test.setTimeout(240_000);
  const four = ["acme/ownership", "acme/rockets", "acme/fuel", "acme/engines"];
  await page.goto(`/compare?repos=${four.join(",")}`);
  await built(four);
  await page.goto(`/compare?repos=${four.join(",")}`);
  await seesColumns(page, four);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `compare-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "compare-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(await table(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Remove acme/engines" }).click();
  await expect(page).toHaveURL(/repos=acme(%2F|\/)ownership(%2C|,)acme(%2F|\/)rockets(%2C|,)acme(%2F|\/)fuel$/);
  await expect(table(page).getByRole("columnheader")).toHaveCount(3);
});
