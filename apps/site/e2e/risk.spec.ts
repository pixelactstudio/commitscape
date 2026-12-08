import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const shots = resolve(root, "target/shots");
mkdirSync(shots, { recursive: true });

function share(path: string): string {
  const done = spawnSync(join(root, "target/release/commitscape"), ["share", "--yes", "--cache-dir", join(root, "target/site-e2e-share-cache"), path], {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim().split("\n").find((l) => l.startsWith("http")) ?? done.stdout.trim();
}

async function seesRisk(page: Page, window = /1y/) {
  await expect(page.getByRole("heading", { level: 1, name: "Risk" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hotspots" })).toBeVisible();
  for (const panel of ["Change Coupling", "Code whose owners left", "Knowledge islands", "Who knows this path"]) await expect(page.getByRole("heading", { name: panel })).toBeVisible();
  await expect(page.getByRole("radio", { name: window })).toBeChecked();
}

test("the Risk screen opens on a year in a hosted Report, answers who knows a folder, and offers CODEOWNERS", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=risk");
  await seesRisk(page);
  const panel = page.getByRole("region", { name: "Who knows this path" });
  await panel.getByRole("textbox", { name: "A folder or a file" }).fill("/");
  await expect(panel.getByText("Who knows this folder")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Download CODEOWNERS" })).toBeEnabled();
  const saved = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Download CODEOWNERS" }).click();
  const download = await saved;
  expect(download.suggestedFilename()).toBe("CODEOWNERS");
  expect(readFileSync(await download.path(), "utf8")).toMatch(/^# Written by commitscape codeowners from the commits of the whole history\.\n# The last year had 0 commits/);
  await page.getByRole("radio", { name: /All time/ }).check({ force: true });
  await expect(page).toHaveURL(/window=all/);
  await expect(page.getByRole("heading", { name: "Hotspots" })).toBeVisible();
  await panel.getByRole("textbox", { name: "A folder or a file" }).fill("alpha");
  await expect(panel.getByText(/^10 commits, bus factor/)).toBeVisible();
  await panel.getByRole("textbox", { name: "A folder or a file" }).fill("alpha/f.txt");
  await expect(panel.getByText("Who changes it")).toBeVisible();
  await expect(panel.getByText("Not known for this file here: see its folder below.")).toBeHidden();
  await expect(panel.getByText("Nearest folder listed: alpha/")).toBeVisible();
});

test("the Risk screen draws its charts and keeps where it is in the address", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=risk&window=all");
  await seesRisk(page, /All time/);
  for (const panel of ["Who knows the code", "Where the changes go", "Hotspot map", "Folders", "Risk over time", "If this person left", "Every file"]) await expect(page.getByRole("heading", { name: panel, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Hotspot map" }).getByRole("group", { name: /The repository at HEAD/ }).first()).toBeAttached();
  await page.getByRole("radio", { name: "Owner state", exact: true }).check({ force: true });
  await expect(page).toHaveURL(/lens=owner/);
  await page.getByRole("radio", { name: "Changes × complexity" }).click({ force: true });
  await expect(page).toHaveURL(/rank=complexity/);
  await expect(page.getByRole("heading", { name: "Hotspots" })).toBeVisible();
  const files = page.getByRole("region", { name: "Every file" });
  await expect(files.getByRole("row")).not.toHaveCount(0);
  await files.getByRole("button", { name: "Lines" }).click();
  await expect(page).toHaveURL(/by=-lines/);
  const saved = page.waitForEvent("download");
  await files.getByRole("button", { name: "Download CSV" }).click();
  const csv = await saved;
  expect(csv.suggestedFilename()).toMatch(/^files-all/);
  expect(readFileSync(await csv.path(), "utf8")).toMatch(/^path,role,class,lines,complexity/);
  const left = page.getByRole("region", { name: "If this person left" });
  await left.getByRole("list", { name: "Top contributors" }).getByRole("button").first().click();
  await expect(page).toHaveURL(/id=\d+/);
  await expect(left.getByText("of code lines they own")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Changes × complexity" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Owner state", exact: true })).toBeChecked();
  await expect(left.getByText("of code lines they own")).toBeVisible();
});

test("the Risk screen opens in a Shared Report with its panels", async ({ page }) => {
  const link = share(join(root, "fixtures/ownership"));
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=risk#${key}`);
  await seesRisk(page);
  for (const panel of ["Hotspot map", "Risk over time", "Every file"]) await expect(page.getByRole("heading", { name: panel, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Every file" }).getByRole("row")).not.toHaveCount(0);
  await expect(page.getByRole("region", { name: "Risk over time" }).getByText("People and Bus Factor")).toBeVisible();
  await page.getByRole("button", { name: "Help" }).click();
  await expect(page.getByText(/changed at least 3 times in the Window/)).toBeVisible();
});

test("the Risk screen in light and dark, on a phone too", async ({ page }) => {
  const link = share(join(root, "fixtures/crafted"));
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=risk&window=all#${key}`);
  await seesRisk(page, /All time/);
  await expect(page.getByRole("region", { name: "Hotspots" }).getByRole("row")).not.toHaveCount(0);
  await page.getByRole("region", { name: "Who knows this path" }).getByRole("textbox").fill("src/app.ts");
  await expect(page.getByRole("region", { name: "Who knows this path" }).getByText("Who changes it")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your CODEOWNERS against the history" })).toBeVisible();
  await expect(page.getByText(/has no CODEOWNERS file|names an owner for|name an owner for/)).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `risk-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "risk-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the Vitals screen draws a Shared Report's months, Maintainers and who knows the code", async ({ page }) => {
  const link = share(join(root, "fixtures/crafted"));
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=vitals#${key}`);
  await expect(page.getByRole("heading", { level: 1, name: "Vitals" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Vitals in numbers" })).toBeVisible();
  for (const panel of ["Commits each month", "People each month", "Who knows the code", "Where the changes go", "Maintainers"]) await expect(page.getByRole("heading", { name: panel })).toBeVisible();
});
