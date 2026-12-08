import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { sql } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const shots = resolve(root, "target/shots");
mkdirSync(shots, { recursive: true });

async function built(ids: string[]) {
  for (const id of ids) await expect.poll(async () => (await sql("SELECT report_at FROM repositories WHERE id = $1", [id]))[0]?.report_at ?? null, { timeout: 120_000 }).not.toBeNull();
}

const repos = (page: Page) => page.getByRole("region", { name: "Repositories" }).locator("tr[data-repo]");

const row = (page: Page, id: string) => page.locator(`tr[data-repo="${id}"]`);

test("/org/acme lists every repository GitHub lists for the viewer, filters and sorts them, and Read all queues the unread ones", async ({ page }) => {
  test.setTimeout(240_000);
  await built(["acme/ownership"]);
  await sql("DELETE FROM rate_limits WHERE key LIKE 'build:%' OR key LIKE 'org:%'");
  await page.goto("/org/acme");
  await expect(page.getByRole("heading", { level: 1, name: "acme" })).toBeVisible();
  await expect(repos(page)).toHaveCount(7);
  await expect(row(page, "acme/ownership").getByRole("link", { name: "ownership" })).toHaveAttribute("href", "/gh/acme/ownership");
  await expect(row(page, "acme/ownership")).toContainText(/Active|Quiet|No commits in a year/);
  await expect(row(page, "acme/attic")).toContainText("Archived");
  await expect(row(page, "acme/vault")).toContainText("Private");
  await expect(row(page, "acme/vault")).toContainText("Not read");
  await expect(row(page, "acme/boosters").getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("note")).toContainText("Private repositories show where commitscape’s GitHub App is installed");

  await page.getByRole("radio", { name: /^Archived/ }).click();
  await expect(page).toHaveURL(/show=archived/);
  await expect(repos(page)).toHaveCount(1);
  await page.getByRole("radio", { name: /^All/ }).click();
  await page.getByRole("button", { name: "Repository" }).click();
  await expect(page).toHaveURL(/sort=name/);
  await expect(repos(page)).toHaveCount(7);
  await expect(repos(page).first()).toHaveAttribute("data-repo", "acme/attic");
  await expect(page.getByRole("columnheader", { name: "Repository" })).toHaveAttribute("aria-sort", "ascending");

  await page.getByRole("button", { name: "Read all" }).click();
  const answer = page.getByRole("status").filter({ hasText: /Queued \d+ Builds?/ });
  await expect(answer).toBeVisible();
  await expect(answer).toContainText("Connect acme/vault in the GitHub App");
  await built(["acme/boosters"]);
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(row(page, "acme/boosters").getByRole("link", { name: "boosters" })).toHaveAttribute("href", "/gh/acme/boosters");
  await expect(row(page, "acme/boosters")).not.toContainText("Not read");
  await expect(page.getByRole("region", { name: "Who works where" })).toBeVisible();

  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `org-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "org-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the dashboard lists the viewer's organisations and their own account", async ({ page }) => {
  await page.goto("/dashboard");
  const orgs = page.getByRole("list", { name: "Your organisations" });
  await expect(orgs.getByRole("link", { name: /^acme/ })).toHaveAttribute("href", "/org/acme");
  await orgs.getByRole("link", { name: /^dana/ }).click();
  await expect(page).toHaveURL(/\/org\/dana$/);
  await expect(page.getByText("Your repositories", { exact: true })).toBeVisible();
  await expect(page.getByText("No repositories", { exact: true })).toBeVisible();
});

test("a Shared org bundle made by commitscape org shows each repository it read", async ({ page }) => {
  const dir = join(root, "target/site-e2e-org/fixtures");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of ["ownership", "tags"]) {
    const done = spawnSync("git", ["clone", "-q", join(root, "fixtures", name), join(dir, name)], { encoding: "utf8" });
    if (done.status !== 0) throw new Error(done.stderr);
  }
  const done = spawnSync(join(root, "target/release/commitscape"), ["org", "--share", "--yes", "--offline", "--anchor", "1706745600", "--cache-dir", join(root, "target/site-e2e-share-cache"), dir], {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  const link = done.stdout.trim().split("\n").find((l) => l.startsWith("http")) ?? "";
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "fixtures" })).toBeVisible();
  await expect(repos(page)).toHaveCount(2);
  await expect(row(page, "ownership")).toContainText(/Active|Quiet|No commits in a year/);
  const matrix = page.getByRole("region", { name: "Who works where" });
  await expect(matrix.getByRole("rowheader")).not.toHaveCount(0);
  await expect(matrix.getByRole("columnheader", { name: "ownership" })).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `org-shared-${scheme}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: join(shots, "org-shared-phone.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
