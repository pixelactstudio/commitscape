import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const shots = resolve(root, "target/shots");
mkdirSync(shots, { recursive: true });

const THANKS = "Thanks to Bob Example and Alice Example for this release, and welcome to Bob Example, contributing for the first time!";

function share(path: string): string {
  const done = spawnSync(join(root, "target/release/commitscape"), ["share", "--yes", "--cache-dir", join(root, "target/site-e2e-share-cache"), path], {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim().split("\n").find((l) => l.startsWith("http")) ?? done.stdout.trim();
}

async function seesList(page: Page) {
  const list = page.getByRole("region", { name: "Releases", exact: true });
  await expect(list.getByRole("button", { name: /^(Unreleased work|v\d)/ })).toHaveText([/^Unreleased work.*since v1\.1\.0/, /^v1\.1\.0/, /^v1\.0\.0/]);
  await expect(page.getByRole("img", { name: /Every release of the last 12 months|Release events a year/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "How long work waits" })).toBeVisible();
}

async function seesRelease(page: Page, thanks: string) {
  await page.getByRole("region", { name: "Releases", exact: true }).getByRole("button", { name: /^v1\.1\.0/ }).click();
  await expect(page).toHaveURL(/tag=v1\.1\.0/);
  await expect(page.getByRole("heading", { level: 2, name: "v1.1.0" })).toBeVisible();
  await expect(page.getByText(/after v1\.0\.0/)).toBeVisible();
  const people = page.getByRole("region", { name: "Notes, people and Areas" });
  await expect(people.getByRole("button", { name: /Bob Example/ })).toContainText("First time");
  await expect(people.getByRole("button", { name: /Alice Example/ })).not.toContainText("First time");
  await expect(people.getByRole("heading", { name: "Areas" })).toBeVisible();
  await expect(people).toContainText("Documentation");
  await expect(page.getByRole("img", { name: /The release building up/ })).toBeVisible();
  return thanks;
}

test("the Releases screen in a hosted Report lists the tags and opens one against its base", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/gh/acme/tags");
  await expect.poll(async () => (await sql("SELECT report_at FROM repositories WHERE id = 'acme/tags'"))[0]?.report_at ?? null, { timeout: 60_000 }).not.toBeNull();
  await page.goto("/gh/acme/tags?screen=releases");
  await seesList(page);
  await seesRelease(page, "Thanks to @bob and @alice for this release, and welcome to @bob, contributing for the first time!");
  await page.getByRole("button", { name: "Every release" }).click();
  await page.getByRole("region", { name: "Releases", exact: true }).getByRole("button", { name: /^v1\.0\.0/ }).click();
  await expect(page).toHaveURL(/tag=v1\.0\.0/);
  await expect(page.getByText(/from the first commit/).first()).toBeVisible();
});

test("the Releases screen in a Shared Report opens a release and copies its notes", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const link = share(join(root, "fixtures/tags"));
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=releases#${key}`);
  await seesList(page);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `releases-${scheme}.png`), fullPage: true });
  }
  await seesRelease(page, THANKS);
  await page.getByRole("button", { name: "Copy notes" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const notes = await page.evaluate(() => navigator.clipboard.readText());
  expect(notes).toContain("- side 3 (");
  expect(notes).toContain(THANKS);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "releases-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the Releases screen says when a Report has no version tags", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=releases");
  await expect(page.getByText("No releases yet")).toBeVisible();
});
