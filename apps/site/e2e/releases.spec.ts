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

function sha(rev: string): string {
  const done = spawnSync("git", ["-C", join(root, "fixtures/tags"), "rev-parse", rev], { encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim();
}

async function seesCharts(page: Page) {
  const rhythm = page.getByRole("region", { name: "Release rhythm" });
  await expect(rhythm.locator('[data-stat="events-year"] [data-value]')).toHaveText(/^\d+$/);
  await expect(rhythm.locator('[data-stat="gap"]')).toContainText("typical gap between stable releases");
  await expect(rhythm.locator('[data-stat="quick"]')).toContainText("quick patches");
  await expect(page.getByRole("region", { name: "Release events per year" }).getByRole("figure", { name: "Release events per year" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Size per release" })).toContainText("v1.0.0");
  await expect(page.getByRole("region", { name: "Size per release" }).getByRole("figure", { name: "Commits per release" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Wait from commit to release" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Commit Kinds per release" }).getByRole("figure", { name: "Commit Kinds per release" })).toBeVisible();
}

async function looksUp(page: Page, rev: string, tag: string, subject: string) {
  const lookup = page.getByRole("region", { name: "Which release holds it" });
  await lookup.getByRole("textbox", { name: "Commit sha or pull request" }).fill(sha(rev).slice(0, 9));
  await lookup.getByRole("button", { name: "Look up" }).click();
  await expect(page).toHaveURL(new RegExp(`held=${sha(rev).slice(0, 9)}`));
  const found = lookup.getByRole("group", { name: "Release found" });
  await expect(found).toContainText(subject);
  await expect(found.getByRole("button", { name: tag }).first()).toBeVisible();
}

async function seesRelease(page: Page, thanks: string) {
  await expect(page.getByRole("heading", { level: 1, name: "Releases" })).toBeVisible();
  const tags = page.getByRole("list", { name: "Tags" });
  await expect(tags.getByRole("button")).toHaveText([/^Unreleased.*since v1\.1\.0/, /^v1\.1\.0/, /^v1\.0\.0/]);
  await expect(tags.getByRole("button", { name: /^v1\.1\.0/ })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { level: 2, name: "v1.1.0" })).toBeVisible();
  await expect(page.getByText("Since v1.0.0,")).toBeVisible();
  const people = page.getByRole("list", { name: "Contributors" }).getByRole("listitem");
  await expect(people).toHaveCount(2);
  await expect(people.filter({ hasText: "Bob Example" })).toContainText("first time");
  await expect(people.filter({ hasText: "Alice Example" })).not.toContainText("first time");
  await expect(page.getByRole("region", { name: "Areas changed" }).getByRole("row")).not.toHaveCount(0);
  await expect(page.getByRole("region", { name: "Commit Kinds", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Thank-you list" })).toContainText(thanks);
  await expect(page.getByRole("region", { name: "Release notes (Markdown)" })).toContainText("### Documentation");
}

test("the Releases screen in a hosted Report lists the tags and compares the first one with the start of the history", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/gh/acme/tags");
  await expect.poll(async () => (await sql("SELECT report_at FROM repositories WHERE id = 'acme/tags'"))[0]?.report_at ?? null, { timeout: 60_000 }).not.toBeNull();
  await page.goto("/gh/acme/tags?screen=releases");
  await seesRelease(page, "Thanks to @bob and @alice for this release, and welcome to @bob, contributing for the first time!");
  await seesCharts(page);
  await expect(page.getByText("This Report holds only each tag’s default comparison")).toHaveCount(0);
  await page.getByRole("region", { name: "Size per release" }).getByRole("radio", { name: "Lines Changed" }).click({ force: true });
  await expect(page).toHaveURL(/by=lines/);
  await expect(page.getByRole("region", { name: "Size per release" }).getByRole("figure", { name: "Lines Changed per release" })).toBeVisible();
  await looksUp(page, "v1.0.0~1", "v1.0.0", "main 1");
  await page.reload();
  await expect(page.getByRole("region", { name: "Which release holds it" }).getByRole("group", { name: "Release found" })).toContainText("main 1");
  await expect(page.getByRole("region", { name: "Size per release" }).getByRole("figure", { name: "Lines Changed per release" })).toBeVisible();
  await page.getByRole("list", { name: "Tags" }).getByRole("button", { name: /^v1\.0\.0/ }).click();
  await expect(page).toHaveURL(/tag=v1\.0\.0/);
  await expect(page.getByText("From the start of the history to")).toBeVisible();
  await expect(page.locator('[data-stat="commits"] [data-value]')).toHaveText("3");
  await page.goto("/gh/acme/tags?screen=releases&family=all");
  await expect(page.getByRole("list", { name: "Tags" }).getByRole("button")).toHaveText([/^Unreleased/, /^v1\.1\.0/, /^tools-0\.1\.0/, /^v1\.0\.0/]);
  await page.goto("/gh/acme/tags?screen=releases&rline=1.1");
  await expect(page.getByRole("list", { name: "Tags" }).getByRole("button")).toHaveText([/^v1\.1\.0/]);
});

test("the Releases screen in a Shared Report offers only each tag's default comparison, and copies its blocks", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const link = share(join(root, "fixtures/tags"));
  const [base, key] = link.split("#");
  await page.goto(`${base}?screen=releases#${key}`);
  await seesRelease(page, THANKS);
  await seesCharts(page);
  await expect(page.getByText("This Report holds only each tag’s default comparison; on the Site any earlier tag can be chosen.")).toBeVisible();
  await looksUp(page, "v1.1.0^1", "v1.1.0", "main 5");
  await page.getByRole("region", { name: "Thank-you list" }).getByRole("button", { name: "Copy the thank-you list" }).click();
  await expect(page.getByRole("region", { name: "Thank-you list" }).getByRole("button", { name: "Copy the thank-you list" })).toHaveText(/Copied/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(THANKS);
  await page.getByRole("region", { name: "Release notes (Markdown)" }).getByRole("button", { name: "Copy the release notes" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("- side 3 (");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `releases-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "releases-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("list", { name: "Tags" }).getByRole("button", { name: /^v1\.0\.0/ }).click();
  await expect(page.getByText(/has no earlier version tag to compare with/)).toBeVisible();
});

test("the Releases screen says when a Report has no version tags", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=releases");
  await expect(page.getByText("No version tags yet")).toBeVisible();
});
