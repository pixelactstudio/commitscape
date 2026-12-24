import { expect, test } from "vite-plus/test";
import { GitHubError, graphql, limited, rest, waitOf } from "./github";

const answering = (answer: () => Response) =>
  ({
    api: "http://github.test",
    token: "t",
    fetcher: (async () => answer()) as unknown as typeof fetch,
  }) as const;

const refusal = async (make: () => Response, how: "rest" | "graphql" = "rest") => {
  const gh = answering(make);
  return (
    how === "rest" ? rest(gh, "/repos/acme/rocket/pulls/comments") : graphql(gh, "query { x }")
  )
    .then(() => null)
    .catch((e: unknown) => e);
};

test("a 403 with no word of a limit is final: it is no limit and has nothing to wait for", async () => {
  const e = await refusal(() =>
    Response.json({ message: "Resource not accessible by integration" }, { status: 403 }),
  );
  expect(e).toBeInstanceOf(GitHubError);
  expect(limited(e)).toBe(false);
  expect((e as GitHubError).status).toBe(403);
  expect((e as GitHubError).wait).toBeNull();
  expect(limited(await refusal(() => new Response("{}", { status: 403 }), "graphql"))).toBe(false);
  expect(limited(await refusal(() => new Response("not found", { status: 404 })))).toBe(false);
});

test("a 403 is a limit when it has retry-after, when nothing is left of the allowance, or when its words say so", async () => {
  const told = await refusal(
    () => new Response("{}", { status: 403, headers: { "retry-after": "45" } }),
  );
  expect(limited(told)).toBe(true);
  expect((told as GitHubError).wait).toBe(45);

  const reset = Math.floor(Date.now() / 1000) + 90;
  const spent = await refusal(
    () =>
      new Response("{}", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
      }),
  );
  expect(limited(spent)).toBe(true);
  expect((spent as GitHubError).wait).toBeGreaterThanOrEqual(89);

  const secondary = await refusal(() =>
    Response.json(
      { message: "You have exceeded a secondary rate limit. Please wait a few minutes." },
      { status: 403 },
    ),
  );
  expect(limited(secondary)).toBe(true);
  expect((secondary as GitHubError).wait).toBeNull();

  expect(
    limited(
      await refusal(() =>
        Response.json(
          { message: "You have triggered an abuse detection mechanism." },
          { status: 403 },
        ),
      ),
    ),
  ).toBe(true);
  expect(
    limited(
      await refusal(
        () =>
          Response.json({ message: "API rate limit exceeded for installation." }, { status: 403 }),
        "graphql",
      ),
    ),
  ).toBe(true);
});

test("a 429 is always a limit, with or without a time", async () => {
  expect(limited(await refusal(() => new Response("{}", { status: 429 })))).toBe(true);
  const e = await refusal(
    () => new Response("{}", { status: 429, headers: { "retry-after": "7" } }),
    "graphql",
  );
  expect(limited(e)).toBe(true);
  expect((e as GitHubError).wait).toBe(7);
});

test("the wait GitHub asks for is its retry-after, else the time to its reset, and never more than an hour", () => {
  expect(waitOf(new Headers({ "retry-after": "120" }))).toBe(120);
  expect(waitOf(new Headers({ "retry-after": "999999" }))).toBe(3600);
  expect(waitOf(new Headers())).toBeNull();
});
