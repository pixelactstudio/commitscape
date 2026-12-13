import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test } from "vite-plus/test";
import { readShared, type Meta, type Report } from "@commitscape/data";
import { COMPARED, compareEntries, dataQuery, NOT_ASKED } from "@commitscape/ui";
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
    <SharedBundle id="x" shared={{ kind: "unknown", named: "timeline" }} report={drawn} />,
  );
  expect(html).toContain(NEWER_SITE);
  expect(html).toContain("timeline");
});

test("a Report is drawn as a Report", () => {
  const report = { meta: { name: "acme/rockets" } as Meta, data: {} };
  expect(
    renderToStaticMarkup(
      <SharedBundle id="x" shared={{ kind: "report", report }} report={drawn} />,
    ),
  ).toBe("<p>the report of acme/rockets</p>");
});

test("a compare bundle draws a column for each repository, its rows, and the strongest of each row", async () => {
  const shared = await readShared(new Uint8Array(fixture));
  if (shared.kind !== "compare") throw new Error("not a compare bundle");
  const client = new QueryClient();
  for (const { source } of compareEntries(shared.reports, "share:fixture"))
    for (const path of COMPARED)
      if (source) await client.prefetchQuery(dataQuery(source, path, {}));
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SharedBundle id="fixture" shared={shared} report={drawn} />
    </QueryClientProvider>,
  );
  expect(html).not.toContain(NEWER_SITE);
  expect(html).toContain("acme/rockets · acme/fuel");
  expect(html.match(/commits in the Window/g)).toHaveLength(2);
  for (const words of [
    "Active",
    "Quiet",
    "Company-led, acme.example",
    "Community",
    NOT_ASKED,
    "Bus Factor",
    "Release events in a year",
    'href="/gh/acme/fuel"',
    'href="/gh/acme/rockets"',
  ])
    expect(html).toContain(words);
});

test("an org bundle draws its repositories, their Status and who works where", async () => {
  const shared = await readShared(new Uint8Array(orgFixture));
  if (shared.kind !== "org") throw new Error("not an org bundle");
  const html = renderToStaticMarkup(<SharedBundle id="fixture" shared={shared} report={drawn} />);
  expect(html).not.toContain(NEWER_SITE);
  expect(html).toContain("acme");
  for (const name of ["rockets", "fuel", "engines", "boosters", "vault"])
    expect(html).toContain(`>${name}<`);
  for (const words of [
    "Active",
    "Quiet",
    "Archived",
    "Not built",
    "Who keeps acme going",
    "Worth a look",
  ])
    expect(html).toContain(words);
  expect(html).not.toContain('href="/gh/');
});

test("an org bundle without an organisation says so", () => {
  expect(
    renderToStaticMarkup(
      <SharedBundle id="x" shared={{ kind: "org", org: null }} report={drawn} />,
    ),
  ).toContain("This link holds no repositories");
});
