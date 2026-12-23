import { expect, test } from "@playwright/test";
import { signInAs, sql } from "./accounts";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  await signInAs(context, "alice");
  const page = await context.newPage();
  await page.goto("/gh/acme/ownership");
  await expect
    .poll(
      async () =>
        (await sql("SELECT report_at FROM repositories WHERE id = 'acme/ownership'"))[0]
          ?.report_at ?? null,
      { timeout: 30_000 },
    )
    .not.toBeNull();
  await page.goto("/u/alice");
  await expect(page.getByRole("heading", { level: 2, name: "Alice Example" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await context.close();
  const other = await browser.newContext();
  await signInAs(other, "bob");
  const seen = await other.newPage();
  await seen.goto("/u/alice");
  await expect(seen.getByRole("heading", { level: 2, name: "Alice Example" })).toBeVisible();
  await seen.waitForLoadState("networkidle");
  await other.close();
});

test("a person's Cards are served as animated SVG and still PNG, light and dark, from a stored copy", async ({
  request,
}) => {
  await expect
    .poll(
      async () => (await request.get("/api/cards/u/alice/totals.svg")).headers()["cache-control"],
      { timeout: 30_000 },
    )
    .toBe("public, max-age=21600");
  const svg = await request.get("/api/cards/u/alice/totals.svg");
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toBe("image/svg+xml");
  expect(svg.headers()["cache-control"]).toBe("public, max-age=21600");
  const body = await svg.text();
  expect(body).toContain("@keyframes");
  expect(body).not.toContain("<script");
  const again = await request.get("/api/cards/u/alice/totals.svg");
  expect(again.headers()["x-render-ms"]).toBeUndefined();
  const png = await request.get("/api/cards/u/alice/survival.png?theme=dark");
  expect(png.headers()["content-type"]).toBe("image/png");
  expect([...(await png.body()).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect((await request.get("/api/cards/u/alice/nothing.svg")).status()).toBe(404);
  expect((await request.get("/api/cards/u/alice/acme/ownership/standing.png")).status()).toBe(200);
  expect((await request.get("/api/cards/gh/acme/ownership/hall-of-fame.svg")).status()).toBe(200);
  expect((await request.get("/api/cards/site/preview.png")).headers()["content-type"]).toBe(
    "image/png",
  );
});

test("a repository's badges are small SVGs saying its Vitals once built, and grey before", async ({
  request,
}) => {
  const built = await request.get("/api/cards/gh/acme/ownership/badge-status.svg");
  expect(built.status()).toBe(200);
  expect(built.headers()["content-type"]).toBe("image/svg+xml");
  expect(await built.text()).toMatch(/aria-label="status: (active|quiet|abandoned|archived)"/);
  const unbuilt = await request.get("/api/cards/gh/acme/nothing-here/badge-bus-factor.svg");
  expect(await unbuilt.text()).toContain("bus factor: not built");
  expect(unbuilt.headers()["cache-control"]).toBe("public, max-age=60");
  expect((await request.get("/api/cards/gh/acme/ownership/badge-status.png")).status()).toBe(404);
  expect((await request.get("/api/cards/gh/acme/ownership/repo-activity.svg")).status()).toBe(200);
});

test("the Card studio picks a Card, dresses it, and gives its README Markdown with the style in every address", async ({
  page,
  request,
}) => {
  await page.goto("/u/alice/cards");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cards");
  await page.getByRole("button", { name: "Grape", exact: true }).click();
  await expect(page).toHaveURL(/preset=grape/);
  await page
    .getByRole("button", { name: /^Calendar/ })
    .first()
    .click();
  await expect(page).toHaveURL(/card=calendar/);
  await expect(
    page.getByText(/\/api\/cards\/u\/alice\/calendar\.svg\?[^)\s]*preset=grape/).first(),
  ).toBeVisible();
  const styled = await request.get("/api/cards/u/alice/totals.svg?preset=grape");
  expect(styled.status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: "Grape", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Share opens what the link shows, with the ways to take it out", async ({ page }) => {
  await page.goto("/gh/acme/ownership");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Share", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Share this page" });
  await expect(
    dialog.getByRole("img", { name: /acme\/ownership: hall of fame Card/ }),
  ).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Image" })).toHaveAttribute(
    "href",
    /\/api\/cards\/gh\/acme\/ownership\/hall-of-fame\.png/,
  );
  await dialog.getByRole("button", { name: "For a README" }).click();
  await expect(
    dialog.getByText(/\/api\/cards\/gh\/acme\/ownership\/hall-of-fame\.svg/).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("every page carries a preview image", async ({ request }) => {
  const bot = { "user-agent": "Twitterbot/1.0" };
  const image = async (path: string) =>
    /<meta property="og:image" content="([^"]+)"/.exec(
      await (await request.get(path, { headers: bot })).text(),
    )?.[1];
  expect(await image("/dashboard")).toMatch(/\/api\/cards\/site\/preview\.png$/);
  expect(await image("/u/alice")).toMatch(/\/api\/cards\/u\/alice\/preview\.png$/);
  expect(await image("/u/alice/acme/ownership")).toMatch(
    /\/api\/cards\/u\/alice\/acme\/ownership\/standing\.png$/,
  );
  expect(await image("/gh/acme/ownership")).toMatch(
    /\/api\/cards\/gh\/acme\/ownership\/hall-of-fame\.png$/,
  );
  expect(await image("/privacy")).toMatch(/\/api\/cards\/site\/preview\.png$/);
});
