import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { signInAs } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;

test("a Shared org bundle made by commitscape org shows each repository it read", async ({
  page,
}) => {
  const dir = join(root, "target/site-e2e-org/fixtures");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const name of ["ownership", "tags"]) {
    const done = spawnSync("git", ["clone", "-q", join(root, "fixtures", name), join(dir, name)], {
      encoding: "utf8",
    });
    if (done.status !== 0) throw new Error(done.stderr);
  }
  const done = spawnSync(
    join(root, "target/release/commitscape"),
    [
      "org",
      "--share",
      "--yes",
      "--offline",
      "--anchor",
      "1706745600",
      "--cache-dir",
      join(root, "target/site-e2e-share-cache"),
      dir,
    ],
    {
      encoding: "utf8",
      env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
    },
  );
  if (done.status !== 0) throw new Error(done.stderr);
  const link =
    done.stdout
      .trim()
      .split("\n")
      .find((l) => l.startsWith("http")) ?? "";
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1, name: "fixtures" })).toBeVisible();
  for (const name of ["ownership", "tags"]) await expect(page.locator("body")).toContainText(name);
});

test("an organisation's page says who looks after what from GitHub alone, and its list is searched, narrowed and sorted", async ({
  page,
  context,
}) => {
  await signInAs(context, "dana");
  await page.goto("/org/acme");
  await expect(page.getByRole("heading", { level: 2 }).first()).toContainText("looks after");
  const list = page.getByRole("region", { name: "Who looks after what" });
  for (const name of ["ownership", "rockets", "fuel", "engines", "boosters", "vault"])
    await expect(list.getByText(name, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: /looks after \d+ projects?, more than anyone/ }),
  ).toBeVisible();

  const search = list.getByRole("searchbox", { name: "Search projects" });
  await search.fill("fuel");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await search.fill("alice");
  await expect(list.getByText("vault", { exact: true })).toBeVisible();
  await expect(list.getByText("fuel", { exact: true })).toHaveCount(0);
  await search.fill("");

  await list.getByText(/^Nobody \d+$/).click();
  await expect(list.getByText("boosters", { exact: true })).toBeVisible();
  await expect(list.getByText("vault", { exact: true })).toHaveCount(0);

  await list.getByText(/^Private \d+$/).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByText("Not readable here")).toHaveCount(1);
  await expect(page.getByText(/this server has no GitHub App set up/).first()).toBeVisible();

  await list.getByText(/^All \d+$/).click();
  await list.getByRole("button", { name: "Sort by project" }).click();
  await expect(list.getByRole("listitem").first()).toContainText("attic");
});

test("a person who may not see the private repositories sees only the public ones, and no offer to read a private one", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/org/acme");
  const list = page.getByRole("region", { name: "Who looks after what" });
  await expect(list.getByText("ownership", { exact: true })).toBeVisible();
  await expect(list.getByText("vault", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/private project/)).toHaveCount(0);
});
