import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const cache = join(root, "target/site-e2e-share-cache");

function commitscape(args: string[]): string {
  const done = spawnSync(join(root, "target/release/commitscape"), args, {
    encoding: "utf8",
    env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout;
}

function shop(): string {
  const dir = join(root, "target/site-e2e-deps/shop");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "web"), { recursive: true });
  writeFileSync(
    join(dir, "web/package.json"),
    JSON.stringify({ dependencies: { react: "^19.0.0" }, devDependencies: { vitest: "^3.2.0" } }),
  );
  writeFileSync(
    join(dir, "Cargo.toml"),
    '[package]\nname = "shop"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1.0"\n',
  );
  writeFileSync(
    join(dir, "Cargo.lock"),
    'version = 4\n\n[[package]]\nname = "serde"\nversion = "1.0.228"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n',
  );
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Ann",
    GIT_AUTHOR_EMAIL: "ann@example.com",
    GIT_COMMITTER_NAME: "Ann",
    GIT_COMMITTER_EMAIL: "ann@example.com",
  };
  for (const args of [
    ["init", "-q", "-b", "main"],
    ["add", "."],
    ["commit", "-q", "-m", "shop"],
  ]) {
    const done = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env });
    if (done.status !== 0) throw new Error(done.stderr);
  }
  return dir;
}

test("the Dependencies screen of a Shared Report lists the dependencies commitscape deps reads", async ({
  page,
}) => {
  const repo = shop();
  const deps = JSON.parse(
    commitscape(["deps", repo, "--offline", "--format", "json", "--cache-dir", cache]),
  ) as { packages: { ecosystem: string; name: string }[] };
  const ids = deps.packages.map((d) => `${d.ecosystem}:${d.name}`).sort();
  expect(ids).toEqual(["cargo:serde", "npm:react", "npm:vitest"]);
  const link =
    commitscape(["share", "--yes", "--offline", "--cache-dir", cache, repo])
      .trim()
      .split("\n")
      .find((l) => l.startsWith("http")) ?? "";
  const [base, key] = link.split("#");
  const failed: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /hydrat/i.test(m.text())) failed.push(m.text());
  });
  await page.goto(`${base}?screen=deps#${key}`);
  await expect(page.locator("[data-dep]")).toHaveCount(ids.length, { timeout: 30_000 });
  expect(failed).toEqual([]);
  for (const id of ids) await expect(page.locator(`[data-dep="${id}"]`)).toBeVisible();
  await expect(page.locator('[data-dep="cargo:serde"]')).toContainText("1.0.228");
});
