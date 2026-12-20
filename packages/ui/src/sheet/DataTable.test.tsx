import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { DataTable, type DataColumn } from "./DataTable";

type Row = { name: string; n: number };

const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({ name: `row ${i + 1}`, n: i + 1 }));

const columns: DataColumn<Row>[] = [
  { key: "name", header: "Name", cell: (r) => r.name },
  { key: "n", header: "N", sort: (a, b) => a.n - b.n, cell: (r) => String(r.n) },
];

const cells = (html: string) => [...html.matchAll(/<td[^>]*>(row \d+)<\/td>/g)].map((m) => m[1]);

test("shows one page of the rows it sorts itself, with the count and the page", () => {
  const html = renderToStaticMarkup(
    <DataTable
      label="Rows"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.name}
      sort={{ key: "n", dir: "desc" }}
      page={2}
      pageSize={5}
    />,
  );
  expect(cells(html)).toEqual(["row 7", "row 6", "row 5", "row 4", "row 3"]);
  expect(html).toContain("6–10 of 12 rows");
  expect(html).toContain("Page 2 of 3");
  expect(html).toContain('aria-sort="descending"');
});

test("shows the rows as given when the caller pages them", () => {
  const html = renderToStaticMarkup(
    <DataTable
      label="Rows"
      columns={columns}
      rows={rows.slice(0, 3)}
      rowKey={(r) => r.name}
      total={40}
      page={4}
      pageSize={3}
    />,
  );
  expect(cells(html)).toEqual(["row 1", "row 2", "row 3"]);
  expect(html).toContain("10–12 of 40 rows");
  expect(html).toContain("Page 4 of 14");
});
