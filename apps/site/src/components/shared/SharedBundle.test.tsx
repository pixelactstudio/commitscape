import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { readShared, type Meta, type Report } from "@commitscape/data";
import { NEWER_SITE, SharedBundle } from "./SharedBundle";

const drawn = (report: Report) => <p>the report of {report.meta.name}</p>;

const fixture = readFileSync(
  new URL("../../../../../packages/ui/src/compare/fixtures/compare.json", import.meta.url),
);

const orgFixture = readFileSync(
  new URL("../../../../../packages/ui/src/org/fixtures/org.json", import.meta.url),
);

test("a kind this Site does not know says the link needs a newer Site", () => {
  const html = renderToStaticMarkup(
    <SharedBundle shared={{ kind: "unknown", named: "timeline" }} report={drawn} />,
  );
  expect(html).toContain(NEWER_SITE);
  expect(html).toContain("timeline");
});

test("a Report is drawn as a Report", () => {
  const report = { meta: { name: "acme/rockets" } as Meta, data: {} };
  expect(
    renderToStaticMarkup(
      <SharedBundle shared={{ kind: "report", report }} report={drawn} />,
    ),
  ).toBe("<p>the report of acme/rockets</p>");
});

test("a compare bundle draws its repositories side by side with what the bundle holds", async () => {
  const shared = await readShared(new Uint8Array(fixture));
  if (shared.kind !== "compare") throw new Error("not a compare bundle");
  const html = renderToStaticMarkup(<SharedBundle shared={shared} report={drawn} />);
  expect(html).not.toContain(NEWER_SITE);
  expect(html).toContain("acme/rockets · acme/fuel");
  for (const words of [
    "Every number",
    "Active",
    "Quiet",
    "Company-led, acme.example",
    "Community",
    "GitHub was not asked",
    "Bus Factor",
    "Releases",
    'href="/gh/acme/fuel"',
    'href="/gh/acme/rockets"',
  ])
    expect(html).toContain(words);
});

test("an org bundle draws its projects and whether somebody looks after each", async () => {
  const shared = await readShared(new Uint8Array(orgFixture));
  if (shared.kind !== "org") throw new Error("not an org bundle");
  const html = renderToStaticMarkup(<SharedBundle shared={shared} report={drawn} />);
  expect(html).not.toContain(NEWER_SITE);
  expect(html).toContain("Nobody looks after 1 of acme’s 3 projects");
  for (const name of ["rockets", "fuel", "engines", "boosters", "vault"])
    expect(html).toContain(`>${name}<`);
  expect(html).toContain("Not built");
  expect(html).toContain("archived");
  expect(html).not.toContain('href="/gh/');
});

test("an org bundle without an organisation says so", () => {
  expect(
    renderToStaticMarkup(
      <SharedBundle shared={{ kind: "org", org: null }} report={drawn} />,
    ),
  ).toContain("This link holds no repositories");
});
