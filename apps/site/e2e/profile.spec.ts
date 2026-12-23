import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signInAs, sql } from "./accounts";

const shots = resolve(import.meta.dirname, "../../../target/preview/site");

async function layoutShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((done) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          })[])
            if (!e.hadRecentInput) total += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => done(total), 500);
      }),
  );
}

async function built(page: Page, repo: string) {
  await page.goto(`/gh/${repo}`);
  await expect
    .poll(
      async () =>
        (await sql("SELECT report_at FROM repositories WHERE id = $1", [repo]))[0]?.report_at ??
        null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
}

test("a Profile draws GitHub's facts, streams its numbers in, and never names private work to someone else", async ({
  page,
  context,
}) => {
  await signInAs(context, "bob");
  await page.goto("/u/alice");
  await expect(page.getByRole("heading", { level: 2, name: "Alice Example" })).toBeVisible();
  const standing = page.locator("#standings").getByRole("link", { name: "acme / ownership" });
  await expect(standing).toHaveAttribute("href", "/u/alice/acme/ownership");
  await expect(page.getByRole("link", { name: "alice / dots" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("private-thing");
  await page.waitForLoadState("networkidle");
  const shift = await layoutShift(page);
  test.info().annotations.push({ type: "cls", description: `/u/alice ${shift.toFixed(4)}` });
  expect(shift).toBeLessThan(0.05);
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `profile-alice-${scheme}.png`), fullPage: true });
  }
});

test("what somebody merged last opens each pull request on the Site's own page when the repository is read, and leaves private ones out", async ({
  page,
  context,
}) => {
  await signInAs(context, "bob");
  await built(page, "acme/ownership");
  await page.goto("/u/alice");
  await expect(page.getByRole("heading", { level: 2, name: "Merged last" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Change 3" })).toHaveAttribute(
    "href",
    "/gh/acme/ownership?screen=pulls&pr=3",
  );
  await expect(page.getByRole("link", { name: "Change 1" })).toBeVisible();
  await expect(page.getByText("Their merged pull requests could not be read.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Change 2" })).toHaveCount(0);
});

test("your Profile fills the sheet on a wide screen instead of standing in a column", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.setViewportSize({ width: 1800, height: 1000 });
  await page.goto("/u/alice");
  const standings = page.locator("#standings");
  await expect(standings).toBeVisible();
  expect((await standings.boundingBox())!.width).toBeGreaterThan(1400);
});

test("a link preview gets the whole Profile in the page, with its title", async ({ request }) => {
  const html = await (
    await request.get("/u/alice", { headers: { "user-agent": "Twitterbot/1.0" } })
  ).text();
  expect(html).toContain(
    '<meta property="og:title" content="Alice Example (@alice) on commitscape"/>',
  );
  expect(html).toContain("On GitHub since May 2019");
});

test("an unknown name, an organization, and a name that cannot be a login each say so", async ({
  page,
}) => {
  await page.goto("/u/nobody-at-all");
  await expect(
    page.getByText("GitHub has no person by that name. Check its spelling, or search for them."),
  ).toBeVisible();
  await page.goto("/u/acme");
  await expect(page.getByText(/is an organisation$/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open the organisation" })).toHaveAttribute(
    "href",
    "/org/acme",
  );
  await page.goto("/u/-bad-");
  await expect(page.getByText("That is not a GitHub username", { exact: true })).toBeVisible();
});

test("the Site's front door opens the dashboard, whose search takes a person or a repository", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/dashboard$/);
  const search = async (text: string, option: RegExp) => {
    await page.getByRole("button", { name: /^Search( \/)?$/ }).click();
    const box = page.getByRole("dialog").getByRole("combobox");
    await box.fill(text);
    await expect(page.getByRole("option").first()).toHaveAccessibleName(option);
    await box.press("Enter");
  };
  await search("@alice", /@alice/);
  await expect(page).toHaveURL(/\/u\/alice$/);
  await page.goto("/dashboard");
  await search("https://github.com/acme/ownership", /acme.*ownership/);
  await expect(page).toHaveURL(/\/gh\/acme\/ownership$/);
});

test("the engine's numbers stream into the Profile once the repository is read, and Surviving Lines are counted", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await built(page, "acme/ownership");
  await page.goto("/u/alice");
  const standing = page.locator("#standings").getByRole("link", { name: "acme / ownership" });
  await expect(standing).toBeVisible();
  await expect(page.getByText(/\d lines? of yours still run/).first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a person in this repository, and a repository never read says so", async ({ page }) => {
  await page.goto("/u/alice/acme/ownership");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Alice Example");
  await expect(
    page.getByRole("heading", { level: 2, name: "Alice Example", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Profile", exact: true })).toHaveAttribute(
    "href",
    "/u/alice",
  );
  await page.goto("/u/alice/acme/never-read");
  await expect(page.getByText("GitHub shows no repository called acme/never-read")).toBeVisible();
  await expect(page.getByRole("link", { name: "Alice Example’s Profile" })).toHaveAttribute(
    "href",
    "/u/alice",
  );
});

test("a Profile's Archetype Card is served, and an Achievement not reached has none", async ({
  request,
}) => {
  const card = await request.get("/api/cards/u/alice/archetype.svg");
  expect(card.status()).toBe(200);
  expect((await request.get("/api/cards/u/alice/achievement-star-10k.svg")).status()).toBe(404);
});

test("on a phone your Profile is shown to somebody with a code, and Escape or Done takes it away", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/u/alice");
  const show = page.getByRole("button", { name: "Show it to somebody" });
  await expect(async () => {
    await show.click();
    await expect(page).toHaveURL(/show=1/, { timeout: 1000 });
  }).toPass();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("img", { name: /A code for a camera that opens .*\/u\/alice/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/show=1/);
  await show.click();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
});
