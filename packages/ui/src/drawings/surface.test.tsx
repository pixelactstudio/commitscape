import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vite-plus/test";
import { DataTable } from "./surface";

const drawn = (count: number) =>
  renderToStaticMarkup(
    <DataTable
      caption="Days"
      columns={["Day", "Commits"]}
      rows={Array.from({ length: count }, (_, i) => [`day ${i}`, i])}
    />,
  );

describe("DataTable", () => {
  test("draws a short table whole", () => {
    const html = drawn(24);
    expect(html.match(/scope="row"/g)).toHaveLength(24);
    expect(html).not.toContain("<button");
  });

  test("draws the first rows of a long one, says how many there are and offers the rest", () => {
    const html = drawn(365);
    expect(html.match(/scope="row"/g)).toHaveLength(24);
    expect(html).toContain('aria-rowcount="366"');
    expect(html).toMatch(/<button[^>]*>Read all (<!-- -->)?365(<!-- -->)? rows/);
  });
});
