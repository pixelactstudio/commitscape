import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test } from "vite-plus/test";
import { NOT_IN_REPORT, reportSource, type DataSource, type Meta } from "@commitscape/data";
import { dataQuery, sectionOf, SourceContext, useSection } from "./data";

const meta = { name: "rocket" } as Meta;

function siteLike(answers: Record<string, unknown>): DataSource {
  return {
    id: "site",
    meta,
    async get<T>(path: string) {
      if (!(path in answers)) throw new Error(NOT_IN_REPORT);
      return answers[path] as T;
    },
    async commits() {
      throw new Error(NOT_IN_REPORT);
    },
  };
}

function Shown({ path }: { path: string }) {
  const s = useSection<{ stars: number }>(path, {});
  return (
    <p>
      {JSON.stringify({
        stars: s.data?.stars ?? null,
        gathering: s.gathering,
        missing: s.missing,
        error: s.error,
      })}
    </p>
  );
}

async function shown(source: DataSource, path: string) {
  const client = new QueryClient();
  await client.prefetchQuery(dataQuery(source, path, {}));
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SourceContext value={source}>
        <Shown path={path} />
      </SourceContext>
    </QueryClientProvider>,
  );
  return JSON.parse(html.replace(/^<p>|<\/p>$/g, "").replaceAll("&quot;", '"')) as unknown;
}

test("a Section reads as its data, as being gathered, as missing from the Report, or as an error", () => {
  expect(sectionOf({ data: { stars: 3 }, error: null })).toEqual({
    data: { stars: 3 },
    error: null,
    gathering: false,
    missing: false,
  });
  expect(sectionOf({ data: { gathering: true }, error: null })).toEqual({
    data: null,
    error: null,
    gathering: true,
    missing: false,
  });
  expect(sectionOf({ data: { gathering: true, stars: 3 }, error: null })).toMatchObject({
    data: { gathering: true, stars: 3 },
    gathering: false,
  });
  expect(sectionOf({ data: null, error: NOT_IN_REPORT })).toEqual({
    data: null,
    error: null,
    gathering: false,
    missing: true,
  });
  expect(sectionOf({ data: null, error: "GitHub could not be asked" })).toEqual({
    data: null,
    error: "GitHub could not be asked",
    gathering: false,
    missing: false,
  });
  expect(sectionOf({ data: null, error: null } as never)).toEqual({
    data: null,
    error: null,
    gathering: false,
    missing: false,
  });
});

test("useSection shows the Site's 202 as gathering, a Shared Report without the key as missing, and an answer as data, without throwing", async () => {
  expect(
    await shown(siteLike({ "/api/responses": { gathering: true } }), "/api/responses"),
  ).toEqual({ stars: null, gathering: true, missing: false, error: null });
  expect(await shown(siteLike({ "/api/responses": { stars: 3 } }), "/api/responses")).toEqual({
    stars: 3,
    gathering: false,
    missing: false,
    error: null,
  });
  const shared = reportSource({ meta, data: { "/api/vitals?": {} } }, "shared");
  expect(await shown(shared, "/api/responses")).toEqual({
    stars: null,
    gathering: false,
    missing: true,
    error: null,
  });
});
