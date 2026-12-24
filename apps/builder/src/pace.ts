import type { GitHubApi } from "./github";

const AT_ONCE = 16;
const WINDOW_MS = 60_000;
const GRAPHQL_BUSY_MS = 55_000;
const ALL_BUSY_MS = 80_000;
const EXPECTED_MS = 2000;
const ASK_TIMEOUT_MS = 90_000;

type Asked = { graphql: boolean; began: number; ended: number | null };

/** The same GitHub, asked no faster than the limits it publishes for one token: at most sixteen requests at once, under a minute of its answering time a minute for GraphQL and under eighty seconds in all, and none at all until the time it told us to wait is over. Every reader given the same one shares them. */
export function paced(gh: GitHubApi): GitHubApi {
  const fetcher = gh.fetcher ?? fetch;
  let book: Asked[] = [];
  let until = 0;
  const waking = new Set<() => void>();
  const gates = { graphql: Promise.resolve(), rest: Promise.resolve() };

  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        waking.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waking.add(done);
    });
  const wake = () => {
    for (const w of [...waking]) w();
  };

  const waitFor = (graphql: boolean, at: number): number => {
    if (until > at) return until - at;
    book = book.filter((a) => a.ended === null || at - a.ended < WINDOW_MS);
    if (book.filter((a) => a.ended === null).length >= AT_ONCE) return WINDOW_MS;
    const busy = (list: Asked[]) =>
      list.reduce(
        (sum, a) =>
          sum + (a.ended === null ? Math.max(EXPECTED_MS, at - a.began) : a.ended - a.began),
        0,
      );
    if (
      busy(book) < ALL_BUSY_MS &&
      (!graphql || busy(book.filter((a) => a.graphql)) < GRAPHQL_BUSY_MS)
    )
      return 0;
    const free = book.flatMap((a) => (a.ended === null ? [] : [a.ended + WINDOW_MS - at]));
    return Math.max(1, Math.min(WINDOW_MS, ...free));
  };

  const enter = (graphql: boolean): Promise<Asked> => {
    const kind = graphql ? "graphql" : "rest";
    const mine = gates[kind].then(async () => {
      for (;;) {
        const at = Date.now();
        const wait = waitFor(graphql, at);
        if (wait === 0) {
          const asked: Asked = { graphql, began: at, ended: null };
          book.push(asked);
          return asked;
        }
        await pause(wait);
      }
    });
    gates[kind] = mine.then(() => undefined);
    return mine;
  };

  const ask = async (url: string, init: RequestInit): Promise<Response> => {
    const asked = await enter(url.endsWith("/graphql"));
    try {
      const answer = await fetcher(url, { ...init, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
      const told = Number(answer.headers.get("retry-after"));
      if ((answer.status === 403 || answer.status === 429) && told > 0)
        until = Math.max(until, Date.now() + told * 1000);
      return answer;
    } finally {
      asked.ended = Date.now();
      wake();
    }
  };
  return { ...gh, fetcher: ask as unknown as typeof fetch };
}
