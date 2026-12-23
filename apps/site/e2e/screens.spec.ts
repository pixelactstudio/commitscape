import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signInAs, sql } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const shots = resolve(import.meta.dirname, "../screens");

type Repo = { id: string; name: string; file: string; folder: string };

const REPOS: Repo[] = (process.env.SCREENS_REPOS ?? "acme/ownership|alpha/f.txt|alpha/")
  .split(",")
  .map((entry) => {
    const [id = "", file = "README.md", folder = ""] = entry.split("|");
    return { id: id.toLowerCase(), name: id.split("/")[1] ?? id, file, folder };
  });

const ACCOUNTS = process.env.SCREENS_ACCOUNTS !== "0";
const SHARE = process.env.SCREENS_SHARE;

type Variant = { suffix: string; width: number; height: number; scheme: "light" | "dark" };

const WIDE: Variant = { suffix: "", width: 1440, height: 900, scheme: "light" };
const PHONE: Variant = { suffix: "-390", width: 390, height: 844, scheme: "light" };
const ALL: Variant[] = [
  WIDE,
  { suffix: "-dark", width: 1440, height: 900, scheme: "dark" },
  { suffix: "-820", width: 820, height: 1180, scheme: "light" },
  PHONE,
];

const SCREENS: [name: string, query: string, variants: Variant[]][] = [
  ["overview", "", ALL],
  ["terrain", "screen=universe", ALL],
  ["people", "screen=people", ALL],
  ["people-all", "screen=people&view=all", [WIDE, PHONE]],
  ["activity", "screen=activity", ALL],
  ["pulls", "screen=pulls", ALL],
  ["pulls-merged", "screen=pulls&state=merged", [WIDE, PHONE]],
  ["pulls-closed", "screen=pulls&state=closed", [WIDE]],
  ["pulls-time", "screen=pulls&tab=time", ALL],
  ["commits", "screen=commits", ALL],
  ["branches", "screen=branches", ALL],
  ["releases", "screen=releases", ALL],
  ["files", "screen=code", ALL],
  ["risk", "screen=risk", ALL],
  ["risk-all-time", "screen=risk&window=all", [WIDE]],
  ["deps", "screen=deps", ALL],
  ["vitals", "screen=vitals", ALL],
  ["overview-year", "window=1y", [WIDE, PHONE]],
  ["overview-month", "window=30d", [WIDE]],
  ["digest", "screen=digest", [WIDE, PHONE]],
  ["issues", "screen=issues&window=all", [WIDE, PHONE]],
];

const ONES: [name: string, list: string, pattern: string][] = [
  ["person", "screen=people", "id="],
  ["pull", "screen=pulls&state=merged", "pr="],
  ["commit", "screen=commits", "sha="],
  ["release", "screen=releases", "tag="],
];

const PAGES: [name: string, path: string][] = [
  ["home", "/dashboard"],
  ["repositories", "/repositories"],
  ["settings", "/me"],
  ["profile", "/u/alice"],
  ["profile-in-repository", "/u/alice/acme/ownership"],
  ["versus", "/vs/alice/bob"],
  ["versus-start", "/vs"],
  ["proof-of-work", "/u/alice/work?from=2026-08-01&to=2026-08-31"],
  ["cards", "/u/alice/cards"],
  ["cards-versus", "/u/alice/cards?card=versus&vs=bob"],
  ["cards-place", "/u/alice/cards?repo=acme%2Fownership&card=place"],
  ["org-acme", "/org/acme"],
  ["welcome", "/welcome"],
  ["monday", "/monday"],
  ["privacy", "/privacy"],
  ["no-repository", "/gh/nobody/nothing"],
  ["no-page", "/nothing/at/this/address"],
];

const VISITS: [name: string, path: string][] = [
  ["sign-in", "/sign-in"],
  ["sign-in-repository", "/sign-in?next=%2Fgh%2Facme%2Fownership"],
  ["link-closed", "/s/nothing-here#key"],
  ["visitor-profile", "/u/alice"],
  ["visitor-versus", "/vs/alice/bob"],
];

const LOADING = '[class*="-skeleton"], [aria-busy="true"]';

async function settled(page: Page, name: string): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  const done = await expect
    .poll(() => page.locator(LOADING).count(), { timeout: 45_000, intervals: [1_000] })
    .toBe(0)
    .then(
      () => true,
      () => false,
    );
  await page.waitForTimeout(1_500);
  if (!done) console.log(`${name}: STILL LOADING`);
}

async function faults(page: Page, name: string): Promise<void> {
  const found = await page.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const cut = (e: Element) => {
      const { right } = e.getBoundingClientRect();
      for (let p = e as Element | null; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === "auto" || s.overflowX === "scroll") return false;
        if (s.textOverflow === "ellipsis" || p.clientWidth === 1) return false;
        if (s.overflowX !== "visible" && right > p.getBoundingClientRect().right + 1) return true;
      }
      return right > wide + 1;
    };
    return [...document.querySelectorAll("body *")]
      .filter(
        (e) =>
          [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) &&
          e.checkVisibility() &&
          cut(e),
      )
      .slice(0, 6)
      .map((e) => `${e.tagName} "${(e.textContent ?? "").trim().slice(0, 80)}"`);
  });
  if (found.length) console.log(`${name}: CUT ${found.join(" | ")}`);
}

async function shoot(
  page: Page,
  name: string,
  path: string,
  variants: Variant[] = ALL,
): Promise<void> {
  for (const v of variants) {
    await page.setViewportSize({ width: v.width, height: v.height });
    await page.emulateMedia({ colorScheme: v.scheme });
    await page.goto(path);
    await settled(page, `${name}${v.suffix}`);
    await faults(page, `${name}${v.suffix}`);
    await page.screenshot({ path: join(shots, `${name}${v.suffix}.png`), fullPage: true });
  }
}

async function linkOn(page: Page, list: string, pattern: string): Promise<string | null> {
  await page.goto(list);
  await settled(page, list);
  const href = await page
    .locator(`main a[href*="${pattern}"]`)
    .first()
    .getAttribute("href", { timeout: 5_000 })
    .catch(() => null);
  if (!href) console.log(`${list}: NO LINK with ${pattern}`);
  return href;
}

const QUEUES = [
  "builds",
  "builds-large",
  "surviving-by-people",
  "pulls-by-repo",
  "atlases",
  "gather-by-repo",
];

async function idle(): Promise<void> {
  const busy = async () =>
    Number(
      (
        await sql(
          "SELECT count(*)::int AS n FROM pgboss.job WHERE state IN ('created', 'retry', 'active') AND start_after <= now() AND name = ANY($1)",
          [QUEUES],
        ).catch(() => [{ n: 0 }])
      )[0]?.n ?? 0,
    );
  await expect
    .poll(busy, { timeout: 8 * 60_000, intervals: [10_000] })
    .toBe(0)
    .catch(() => console.log("the Builder still had work queued after 8 minutes"));
}

test.skip(process.env.SCREENS !== "1", "screens are shot only with SCREENS=1");
test.use({
  viewport: { width: 1440, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
});

test("every repository is built", async ({ page }) => {
  test.setTimeout(30 * 60_000);
  mkdirSync(shots, { recursive: true });
  await sql("DELETE FROM rate_limits WHERE key LIKE 'build:%' OR key LIKE 'org:%'");
  for (const repo of REPOS) await page.goto(`/gh/${repo.id}`);
  for (const repo of REPOS) {
    await expect
      .poll(
        async () =>
          (await sql("SELECT report_at FROM repositories WHERE id = $1", [repo.id]))[0]
            ?.report_at ?? null,
        { timeout: 25 * 60_000, intervals: [10_000] },
      )
      .not.toBeNull();
    console.log(`${repo.id}: built`);
  }
  await idle();
});

for (const repo of REPOS) {
  const at = `/gh/${repo.id}`;
  const named = (screen: string) => `${repo.name}-${screen}`;
  for (const [screen, query, variants] of SCREENS) {
    test(named(screen), async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, named(screen), query ? `${at}?${query}` : at, variants);
    });
  }
  for (const [one, list, pattern] of ONES) {
    test(named(one), async ({ page }) => {
      test.setTimeout(5 * 60_000);
      const href = await linkOn(page, `${at}?${list}`, pattern);
      if (href) await shoot(page, named(one), href);
    });
  }
  test(named("branch"), async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const href = await linkOn(page, `${at}?screen=branches`, "/tree/");
    const branch = href?.split("/tree/")[1];
    if (branch)
      await shoot(page, named("branch"), `${at}?screen=branches&branch=${branch}`, [WIDE, PHONE]);
  });
  test(named("file"), async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await shoot(page, named("file"), `${at}?code=${encodeURIComponent(repo.file)}`);
  });
  if (repo.folder)
    test(named("folder"), async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, named("folder"), `${at}?code=${encodeURIComponent(repo.folder)}`, [
        WIDE,
        PHONE,
      ]);
    });
  if (repo.folder)
    test(named("focus"), async ({ page }) => {
      test.setTimeout(5 * 60_000);
      const href = await linkOn(page, `${at}?screen=people`, "id=");
      const person = new URL(href ?? "", "http://site.invalid").searchParams.get("id");
      const narrowed = new URLSearchParams({
        folder: repo.folder ?? "",
        ...(person ? { person } : {}),
      });
      for (const screen of ["risk", "vitals"])
        await shoot(page, named(`focus-${screen}`), `${at}?screen=${screen}&${narrowed}`, [
          WIDE,
          PHONE,
        ]);
    });
  test(named("search"), async ({ page }) => {
    test.setTimeout(5 * 60_000);
    for (const v of [WIDE, PHONE]) {
      await page.setViewportSize({ width: v.width, height: v.height });
      await page.goto(at);
      await settled(page, named(`search${v.suffix}`));
      await page.keyboard.press("Control+k");
      const box = page.getByRole("dialog").getByRole("combobox");
      await box.waitFor();
      await page.screenshot({ path: join(shots, `${named("search")}${v.suffix}.png`) });
      await box.fill("re");
      await page.waitForTimeout(2_000);
      await page.screenshot({ path: join(shots, `${named("search-typed")}${v.suffix}.png`) });
    }
  });
  test(named("copy"), async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await page.goto(at);
    await settled(page, named("copy"));
    await page.getByRole("button", { name: "Share", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Share this page" });
    await dialog.getByRole("button", { name: "Copy link" }).first().waitFor();
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: join(shots, `${named("share-dialog")}.png`) });
    await dialog.getByRole("button", { name: "Copy link" }).first().click();
    await expect(
      page.getByRole("region", { name: "Notifications" }).getByText("Link copied"),
    ).toBeVisible({ timeout: 60_000 });
    const link = await page.evaluate(() => navigator.clipboard.readText());
    await shoot(page, named("copy"), link, [WIDE, PHONE]);
  });
  test(named("compare"), async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const repos = [...new Set(["acme/ownership", repo.id])].join(",");
    await shoot(page, named("compare"), `/compare?repos=${repos}`);
  });
  const owner = repo.id.split("/")[0] ?? "";
  if (owner !== "acme")
    test(named("org"), async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, `org-${owner}`, `/org/${owner}`);
    });
}

if (SHARE)
  test("a Shared Report", async ({ page, baseURL }) => {
    test.setTimeout(5 * 60_000);
    const done = spawnSync(
      join(root, "target/release/commitscape"),
      ["share", "--yes", "--cache-dir", join(root, "target/site-e2e-share-cache"), SHARE],
      {
        encoding: "utf8",
        env: { ...process.env, COMMITSCAPE_SITE: baseURL, COMMITSCAPE_TELEMETRY: "0" },
      },
    );
    const link = done.stdout.split("\n").find((l) => l.startsWith("http"));
    expect(link, done.stderr).toBeTruthy();
    await shoot(page, "shared-report", link ?? "", [WIDE, PHONE]);
  });

test.describe("alice", () => {
  test.skip(!ACCOUNTS, "the account pages are shot by one job");
  test.use({ storageState: { cookies: [], origins: [] } });
  test.beforeEach(async ({ context }) => {
    await signInAs(context, "alice");
  });
  for (const [name, path] of PAGES) {
    test(name, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, name, path);
    });
  }
  test("a part that failed", async ({ page }) => {
    test.setTimeout(5 * 60_000);
    await page.goto("/dashboard");
    await settled(page, "failed-part");
    let first: string | null = null;
    await page.route("**/_serverFn/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      first ??= path;
      return path === first ? route.continue() : route.abort();
    });
    await page.getByRole("link", { name: "Cards", exact: true }).first().click();
    await page
      .getByRole("alert")
      .first()
      .waitFor({ timeout: 60_000 })
      .catch(() => console.log("failed-part: NO NOTICE"));
    await page.screenshot({ path: join(shots, "failed-part.png"), fullPage: true });
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height });
    await page.screenshot({ path: join(shots, "failed-part-390.png"), fullPage: true });
  });
});

test.describe("signed out", () => {
  test.skip(!ACCOUNTS, "the account pages are shot by one job");
  test.use({ storageState: { cookies: [], origins: [] } });
  for (const [name, path] of VISITS) {
    test(name, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      await shoot(page, name, path, [WIDE, PHONE]);
    });
  }
});
