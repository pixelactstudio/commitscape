import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { graphql, limited, rest } from "./github";
import { paced } from "./pace";

type Open = { url: string; end: (answer?: Response) => void };

function github() {
  const open: Open[] = [];
  const fetcher = ((url: string) =>
    new Promise<Response>((resolve) => {
      open.push({ url, end: (answer) => resolve(answer ?? Response.json({ data: {} })) });
    })) as unknown as typeof fetch;
  const { first, later } = paced({ api: "http://github.test", token: "t", fetcher });
  return { open, gh: first, later };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("sixteen requests run at once, and the next one starts when one ends", async () => {
  const { open, gh } = github();
  const all = Array.from({ length: 18 }, () => graphql(gh, "query { a }"));
  await settle();
  expect(open).toHaveLength(16);
  open[3]?.end();
  await settle();
  expect(open).toHaveLength(17);
  for (let i = 0; i < 18; i++) {
    open[i]?.end();
    await settle();
  }
  await Promise.all(all);
});

test("queries stop before GitHub has spent a minute on them in a minute, and REST requests go on", async () => {
  const { open, gh } = github();
  const first = [graphql(gh, "query { a }"), graphql(gh, "query { b }")];
  await vi.advanceTimersByTimeAsync(28_000);
  for (const o of open.splice(0)) o.end();
  await Promise.all(first);
  const later = graphql(gh, "query { c }");
  const page = rest(gh, "/repos/acme/rocket");
  await settle();
  expect(open.map((o) => o.url)).toEqual(["http://github.test/repos/acme/rocket"]);
  open[0]?.end();
  await page;
  await vi.advanceTimersByTimeAsync(59_000);
  expect(open).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(open).toHaveLength(2);
  open[1]?.end();
  await later;
});

test("a request GitHub has not answered yet counts for as long as it runs", async () => {
  const { open, gh } = github();
  const slow = graphql(gh, "query { a }");
  await vi.advanceTimersByTimeAsync(56_000);
  const next = graphql(gh, "query { b }");
  await settle();
  expect(open).toHaveLength(1);
  open[0]?.end();
  await slow;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(open).toHaveLength(2);
  open[1]?.end();
  await next;
});

test("what can wait goes out only when nothing else waits its turn", async () => {
  const { open, gh, later } = github();
  const slow = graphql(gh, "query { a }");
  await vi.advanceTimersByTimeAsync(56_000);
  open[0]?.end();
  await slow;
  const order: string[] = [];
  const issues = graphql(later, "query { issues }").then(() => order.push("issues"));
  const pulls = graphql(gh, "query { pulls }").then(() => order.push("pulls"));
  await vi.advanceTimersByTimeAsync(59_000);
  expect(open).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  open[1]?.end();
  await pulls;
  await vi.advanceTimersByTimeAsync(0);
  open[2]?.end();
  await issues;
  expect(order).toEqual(["pulls", "issues"]);
  expect(open).toHaveLength(3);
});

test("no request goes out before the time GitHub told us to wait is over", async () => {
  const { open, gh } = github();
  const refused = graphql(gh, "query { a }").catch((e: unknown) => e);
  await settle();
  open[0]?.end(new Response("{}", { status: 403, headers: { "retry-after": "30" } }));
  expect(limited(await refused)).toBe(true);
  const next = graphql(gh, "query { b }");
  await vi.advanceTimersByTimeAsync(29_000);
  expect(open).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(open).toHaveLength(2);
  open[1]?.end();
  await next;
});
