import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { Meta, Report } from "@commitscape/data";
import { NEWER_SITE, SharedBundle } from "./SharedBundle";

const drawn = (report: Report) => <p>the report of {report.meta.name}</p>;

test("a kind this Site does not know says the link needs a newer Site", () => {
  const html = renderToStaticMarkup(<SharedBundle shared={{ kind: "unknown", named: "timeline" }} report={drawn} />);
  expect(html).toContain(NEWER_SITE);
  expect(html).toContain("timeline");
});

test("a Report is drawn as a Report, and a compare bundle names its repositories", () => {
  const report = { meta: { name: "acme/rockets" } as Meta, data: {} };
  expect(renderToStaticMarkup(<SharedBundle shared={{ kind: "report", report }} report={drawn} />)).toBe("<p>the report of acme/rockets</p>");
  const compared = renderToStaticMarkup(<SharedBundle shared={{ kind: "compare", reports: [report, { ...report, meta: { name: "acme/fuel" } as Meta }] }} report={drawn} />);
  expect(compared).toContain("acme/rockets · acme/fuel");
  expect(compared).not.toContain(NEWER_SITE);
});
