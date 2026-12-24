import { expect, test } from "@playwright/test";
import { signInAs } from "./accounts";

test("a Proof of Work for a period: merged pull requests and commits by repository, public work only, as a link, Markdown and PDF", async ({
  page,
  context,
}) => {
  await signInAs(context, "bob");
  const request = context.request;
  await page.goto("/u/alice/work?from=2026-08-01&to=2026-08-31");
  await expect(
    page.getByRole("heading", { level: 2, name: /pieces? of work in 31 days/ }),
  ).toBeVisible();
  await expect(page.getByText("Alice Example", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Change 3" })).toHaveAttribute(
    "href",
    "https://github.com/acme/ownership/pull/3",
  );
  await expect(page.locator("body")).not.toContainText("private-thing");
  await expect(page.locator("body")).not.toContainText("Quiet fix");
  const md = await request.get("/api/work/u/alice/proof.md?from=2026-08-01&to=2026-08-31");
  expect(md.headers()["content-type"]).toBe("text/markdown; charset=utf-8");
  const text = await md.text();
  expect(text).toContain("## Kind of work");
  expect(text).toContain("## Appendix: everything, by month");
  expect(text).toContain("### August 2026");
  expect(text).toContain(
    "- [#3 Change 3](https://github.com/acme/ownership/pull/3), merged 2026-08-01, +120 −20",
  );
  expect(text).not.toContain("private-thing");
  const pdf = await request.get("/api/work/u/alice/proof.pdf?from=2026-08-01&to=2026-08-31");
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  expect(
    (await request.get("/api/work/u/alice/proof.md?from=2026-08-31&to=2026-08-01")).status(),
  ).toBe(400);
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Markdown" })).toHaveAttribute(
    "href",
    "/api/work/u/alice/proof.md?from=2026-08-01&to=2026-08-31",
  );
});

test("the period and the repositories chosen narrow the Proof of Work, in its address", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/u/alice/work?from=2026-08-01&to=2026-08-31");
  await expect(page.getByRole("link", { name: "Change 3" })).toBeVisible();
  await page.getByRole("checkbox", { name: "acme/ownership" }).click();
  await expect(page).toHaveURL(/off=acme%2Fownership/);
  await expect(page.getByRole("link", { name: "Change 3" })).toHaveCount(0);
  await page
    .getByRole("radiogroup", { name: "Period" })
    .getByRole("radio", { name: "Year" })
    .click();
  await expect(page).toHaveURL(new RegExp(`from=${new Date().getUTCFullYear() - 1}-01-01`));
});

test("a period that ends before it starts keeps the controls and says why, and a wrong file name is refused", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/u/alice/work?from=2026-08-31&to=2026-08-01");
  await expect(page.getByText("The period ends before it starts.")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Period" })).toBeVisible();
  expect((await context.request.get("/api/work/u/alice/proofs.md")).status()).toBe(404);
});

test("all of an owner's repositories are left out by owner/*, on the page and in what it is taken out as", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/u/alice/work?from=2026-08-01&to=2026-08-31");
  await expect(page.getByRole("link", { name: "Change 3" })).toBeVisible();
  await page.goto("/u/alice/work?from=2026-08-01&to=2026-08-31&off=acme%2F*");
  await expect(
    page.getByRole("heading", { level: 2, name: "Nothing merged or committed in this period" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Change 3" })).toHaveCount(0);
  const md = await context.request.get(
    "/api/work/u/alice/proof.md?from=2026-08-01&to=2026-08-31&off=acme%2F*",
  );
  expect(await md.text()).not.toContain("Change 3");
});
